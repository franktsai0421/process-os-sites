// Compare identical synthetic snapshots in two local builds. No remote bindings or account data.
import {measureInspectionClick} from './benchmark/inspection-browser-click.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import {setup,endpoint,photoEndpoint,pixel} from '../tests/piece-calibration-native-fixture.mjs';
import {readLedger,transition} from '../lib/piece-calibration.mjs';

const load=createRequire(import.meta.url)('./ipqc-ab-import-harness.cjs');
const trials=Number(process.env.CAL_TRIALS||3);
const sizes=(process.env.CAL_SIZES||'2,65,120').split(',').map(Number);

async function populate(f,size){
 const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),codec=f.load('lib/state-records.ts');
 const upload=await f.request(photoEndpoint,'operator','PUT',pixel(),{'content-type':'image/png'});
 assert.equal(upload.status,200);const photo=(await upload.json()).id;
 const row=await f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
 const {values}=await codec.decodeRecordValues(bucket,JSON.parse(row.values));
 const control=JSON.parse(values.routineEquipmentControl),active=control.versions.find(v=>v.id===control.activeVersionId);
 const source=active.equipment.find(v=>v.id==='source');
 active.equipment=Array.from({length:size},(_,i)=>({...source,id:i?'piece-'+i:'source',assetCode:'SYN-'+i}));
 const history=size===2?0:20;
 for(let i=0;i<history;i++)control.versions.unshift({...active,id:'history-'+i,status:'superseded',
   equipment:active.equipment.map(r=>({...r,notes:'Synthetic '+i+' '+r.id+' '+('x'.repeat(1024))}))});
 let ledger=readLedger(),id=0;
 const run=(action,doc,rest={})=>{
   ledger=transition(ledger,active,{action,doc,...rest},{actor:{id:action==='approve'?'reviewer':'operator',name:'Synthetic',role:'staff'},now:'2026-01-01T10:00:00Z',today:'2026-01-01',uid:()=>String(++id)});
 };
 for(let i=0;i<size;i+=10){
  const ids=active.equipment.slice(i,i+10).map(r=>r.id);
  run('newPlan',null,{ids});const plan=ledger.docs.at(-1).id;
  run('save',plan,{start:'2026-01-01',end:'2026-01-01'});run('submit',plan);run('approve',plan);
  const doc=ledger.docs.at(-1).id;
  run('save',doc,{rows:ids.map(id=>({id,date:'2026-01-01',outcome:'pass',photos:[photo]}))});
  run('submit',doc);run('approve',doc);
 }
 // Keep real work in the stage queues as well as completed calibration rounds.
 const openPlan=id=>{run('newPlan',null,{ids:[id]});return ledger.docs.at(-1).id;};
 openPlan(active.equipment.at(-1).id);
 if(size>=3){
   for(const [index,failed] of [[2,false],[3,true]]){
     const id=active.equipment.at(-index).id,plan=openPlan(id);
     run('save',plan,{start:'2026-01-01',end:'2026-01-02'});run('submit',plan);run('approve',plan);
     if(failed){
       const report=ledger.docs.at(-1).id;
       run('save',report,{rows:[{id,date:'2026-01-01',outcome:'fail',photos:[photo]}]});
       run('submit',report);run('approve',report);
     }
   }
 }
 values.routineEquipmentControl=JSON.stringify(control);values.pieceCalibrationLedger=JSON.stringify(ledger);
 const raw=await codec.encodeRecordValues(bucket,values);
 assert.equal((await f.db.prepare('UPDATE shared_state SET revision=revision+1,"values"=? WHERE revision=?').bind(raw,row.revision).run()).meta.changes,1);
 return {bucket,history,docs:ledger.docs.length};
}
function profiledRoutes(f,bucket){
 let counts;
 const store={};
 for(const name of ['get','head','put'])store[name]=async(...args)=>{counts[name]++;await wait(8);return bucket[name](...args);};
 function stmt(s){return {
   bind:(...args)=>stmt(s.bind(...args)),
   first:async(...args)=>{counts.d1++;await wait(8);return s.first(...args);},
   run:async(...args)=>{counts.d1++;await wait(8);return s.run(...args);}
 };}
 const route=load({...f.settings.syntheticBindings,PROCESS_SESSION_REVOCATION_ENABLED:'1',DB:{prepare:sql=>stmt(f.db.prepare(sql))},STATE_ARCHIVE:store})('app/api/piece-calibration/route.ts');
 return async(actor,query,cmd,headers={})=>{
   counts={d1:0,get:0,head:0,put:0};
   const start=performance.now();let rss=process.memoryUsage.rss();
   const timer=setInterval(()=>{rss=Math.max(rss,process.memoryUsage.rss());},5);
   try{
     const method=cmd?'POST':'GET';
     const r=await route[method](new Request(f.url.origin+endpoint+query,{method,headers:{cookie:'process_demo='+f.cookie(actor),origin:f.url.origin,'content-type':'application/json',...headers},body:cmd?JSON.stringify(cmd):undefined}));
     const bytes=await r.text();assert.equal(r.status,200,bytes.slice(0,200));
     return {data:JSON.parse(bytes),measurement:{...counts,ms:Math.round(performance.now()-start),bytes:Buffer.byteLength(bytes),rssMiB:Math.round(Math.max(rss,process.memoryUsage.rss())/1048576)}};
   }finally{clearInterval(timer);}
 };
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
try{
 for(const size of sizes)for(let sample=0;sample<trials;sample++){
  const f=await setup('1','1',{transfer:false});
  const ctx=await browser.newContext({viewport:{width:size===65?390:1280,height:844},serviceWorkers:'block'});
  try{
   const {bucket,history,docs}=await populate(f,size);
   const route=profiledRoutes(f,bucket);
   const list=await route('operator','?view=list&stage=items');assert.equal(list.data.items.length,size);
   const row={size,sample,history,docs,route:list.measurement,browser:{},worker:{}};
   await ctx.addCookies([{name:'process_demo',value:f.cookie('operator'),url:f.url.origin}]);
   const page=await ctx.newPage(),home=f.url.origin+'/process/?system=quality&view=quality-inspections&rfModule=calibration';
   page.setDefaultTimeout(15000);
   await page.addInitScript(()=>{
    performance.setResourceTimingBufferSize(2000);
   });
   async function entry(url,selector){
    const apiPaths={};
    const track=request=>{const u=new URL(request.url());
     if(u.pathname.startsWith('/api/')){const path=u.pathname+(u.searchParams.has('pending-count')?' (badge)':'');apiPaths[path]=(apiPaths[path]||0)+1;}
    };
    page.on('request',track);
    await page.goto(url,{waitUntil:'commit'});
    await page.waitForFunction(sel=>{const el=document.querySelector(sel);return el&&!el.disabled&&el.getBoundingClientRect().width>0;},selector,{polling:'raf'});
    page.off('request',track);
    return page.evaluate(apiPaths=>{
      const data=performance.getEntriesByType('resource'),cal=data.filter(r=>new URL(r.name).pathname==='/api/piece-calibration'&&!r.name.includes('pending-count')).at(-1);
      const assets=data.filter(r=>!new URL(r.name).pathname.startsWith('/api/'));
      const now=performance.now();
      return {ms:Math.round(now),apiPaths,api:Object.values(apiPaths).reduce((n,count)=>n+count,0),
       assets:assets.length,assetBytes:assets.reduce((n,r)=>n+r.transferSize,0),cachedAssets:assets.filter(r=>!r.transferSize).length,
       lastAssetEndMs:Math.round(Math.max(0,...assets.map(r=>r.responseEnd))),startMs:Math.round(cal.startTime),
       getMs:Math.round(cal.duration),postResponseMs:Math.round(now-cal.responseEnd),listBytes:cal.decodedBodySize,
       cards:document.querySelectorAll('.cal-item').length,domNodes:document.querySelectorAll('*').length,heapMiB:Math.round(performance.memory.usedJSHeapSize/1048576)};
    },apiPaths);
   }
   for(const cold of ['cold','warm']){
    if(cold==='warm')await page.goto('about:blank');
    row.browser[cold]=await entry(home,'[data-id="source"]');
   }
   const time=async(name,fn)=>{const start=performance.now();let count=0;
    const track=r=>{if(new URL(r.url()).pathname.startsWith('/api/'))count++;};
    page.on('request',track);try{await fn();row.browser[name]={ms:Math.round(performance.now()-start),api:count};}finally{page.off('request',track);}};
   await time('stages',async()=>{
    for(const key of ['plan','initial','failure','items']){
     await time('stage-'+key,async()=>{
       await page.locator('[data-stage="'+key+'"]').click();
       await page.locator('[data-stage="'+key+'"][aria-current="page"]').waitFor();
       const selector=key==='items'?'[data-id="source"]':key==='plan'||key==='initial'&&size>=3?'[data-docs] [data-open]':
         key==='failure'&&size>=3?'[data-branch]':'[data-docs] .rf-empty';
       await page.locator(selector).first().waitFor();
     });
    }
   });
   await page.locator('[data-id="source"]').check();
   if(size>3)await page.locator('[data-id="piece-1"]').check();
   await page.locator('[data-create]').click();
   await page.locator('[name=start]').fill('2026-02-01');await page.locator('[name=end]').fill('2026-02-02');
   row.browser.save=await measureInspectionClick(page,page.locator('[data-act=save]'),'[data-act=submit]:not([disabled])',endpoint);
   const doc=await page.locator('[data-doc]').getAttribute('data-doc');
   row.browser.submit=await measureInspectionClick(page,page.locator('[data-act=submit]'),'[data-act=withdraw]',endpoint);
   await ctx.clearCookies();await ctx.addCookies([{name:'process_demo',value:f.cookie('reviewer'),url:f.url.origin}]);
   row.browser.review=await entry(f.url.origin+'/process/?system=quality&view=approval&approvalTab=routine&rfModule=calibration','[data-open="'+doc+'"]');
   row.browser.reviewDetail=await measureInspectionClick(page,page.locator('[data-open="'+doc+'"]'),'[data-act=approve]:not([disabled])',endpoint);
   const queue=await route('reviewer','?view=review&planCatalog=1');row.worker.review=queue.measurement;
   assert(queue.data.docs.some(d=>d.id===doc&&d.status==='pending'));
   const detail=await route('reviewer','?view=review&document='+doc,null,queue.data.planCatalog?{'X-Calibration-Catalog':queue.data.planCatalog.tag}:{});row.worker.detail=detail.measurement;
   assert.equal(detail.data.docs.find(d=>d.id===doc).start,'2026-02-01');
   let revision=queue.data.revision;
   for(const action of ['withdraw','save','submit']){
     const dates=action==='save'?{start:'2026-02-02',end:'2026-02-03'}:{};
     const result=await route('operator','?view=edit&readback=plan',{action,doc,revision,...dates});revision=result.data.revision;
     const read=result.data.readback?{data:result.data.readback,measurement:null}:await route('operator','?view=list&stage=plan&document='+doc);
     const persisted=read.data.docs.find(d=>d.id===doc);assert.equal(read.data.revision,revision);
     assert.equal(persisted.status,action==='submit'?'pending':'draft');
     if(action==='save')assert.equal(persisted.end,dates.end);
     row.worker[action]={post:result.measurement,read:read.measurement};
   }
   // Worker probes advanced the revision. Reload before confirming the current document.
   await page.goto(f.url.origin+'/process/?system=quality&view=approval&approvalTab=routine&rfModule=calibration');
   await page.locator('[data-open="'+doc+'"]').click();await page.locator('[data-act=approve]').click();
   row.browser.confirm=await measureInspectionClick(page,page.locator('[data-confirm-approve]'),'[data-review-feedback][data-tone="success"]',endpoint);
   assert.equal(await page.locator('[data-open="'+doc+'"]').count(),0);
   assert.equal((await f.state()).docs.find(d=>d.id===doc).status,'approved');
   console.log('CAL_ENTRY '+JSON.stringify(row));
  }finally{await ctx.close();await f.close();}
 }
}finally{await browser.close();}
