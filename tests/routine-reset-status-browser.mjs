// Run after a local build with the same PROCESS_PROGRAM_COMMIT. All records and sessions are synthetic.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {createRootEntryFixture} from './root-entry-native-fixture.mjs';
import {seedRoutineCalendarFixture} from './routine-fqc-calendar-browser.mjs';
const require=createRequire(import.meta.url);
const {origin:site,project}=require('../scripts/routine-reset-authority-fixture.cjs');
const commit=process.env.PROCESS_PROGRAM_COMMIT;
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,headless:true,args:['--no-sandbox']});
try{
for(const mode of ['enabled','expired']){
 const secret=randomBytes(32).toString('hex'),target='a'.repeat(64),manifest='b'.repeat(64);
 const activation={version:2,authorization:'application-admin',testOnly:true,projectId:project,origin:site,ownerId:'frank',dbTarget:target,transferId:'synthetic-transfer',bootstrapAttemptId:'synthetic-bootstrap',programCommit:commit,expiresAt:new Date(Date.now()+(mode==='expired'?-3600000:3600000)).toISOString(),scopes:{fqc:true,iqc:true}};
 const f=await createRootEntryFixture({syntheticBindings:{PROCESS_SESSION_SECRET:secret,PROCESS_IMPORT_ENABLED:'0',PROCESS_ROUTINE_RESET_ACTIVATION:JSON.stringify(activation)}});
 try{
  const {cookie,today}=await seedRoutineCalendarFixture(f,secret);
  const db=f.db,bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');
  const load=require('../scripts/ipqc-ab-import-harness.cjs')({STATE_ARCHIVE:bucket});
  const {decodeRecordValues,encodeRecordValues}=load('lib/state-records.ts');
  const row=await db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
  const {values}=await decodeRecordValues(bucket,JSON.parse(row.values));
  const iqc=JSON.parse(values.iqcMasterControl),snap=iqc.versions[0].snapshot;
  const [part]=snap.parts,[error]=snap.errors,[item]=snap.items;
  snap.parts=[];snap.items=[];snap.errors=[];
  for(const number of [1,2]){
   const partCode='IP'+number,errorId='error-'+number;
   snap.parts.push({...part,id:'part-'+number,code:partCode});
   snap.errors.push({...error,id:errorId,partCode});
   for(const index of [1,2]){
    const id='item-'+number+'-'+index;
    snap.items.push({...item,id,partCode,errorId,checkNo:'CHECK-'+index,rules:['month','week','month'].map((kind,i)=>({id:id+'-rule-'+i,cadence:'time',kind,value:''}))});
   }
  }
  values.iqcMasterControl=JSON.stringify(iqc);
  const users=JSON.parse(values.platformUsers); users.find(u=>u.id==='routine-reader').accessOverrides['iqc.view']=true;
  values.platformUsers=JSON.stringify(users);
  await db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(await encodeRecordValues(bucket,values)).run();
  await db.batch([
   db.prepare('INSERT INTO process_snapshot_target(id,target,transfer_id) VALUES(1,?,?)').bind(target,activation.transferId),
   db.prepare('INSERT INTO process_snapshot_transfers(id,project_id,target,manifest_sha,manifest_key,owner_id,phase,version,verify_cursor,chunk_count,total_bytes,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(activation.transferId,project,target,manifest,'synthetic-manifest','frank','integrity-verified',1,1,1,1,1,2),
   db.prepare('INSERT INTO process_owner_bootstrap(id,project_id,target,manifest_sha,program_commit,owner_id,attempt_id,created_at,expires_at) VALUES(1,?,?,?,?,?,?,?,?)').bind(project,target,manifest,commit,'frank',activation.bootstrapAttemptId,1,2),
  ]);
  async function check(scope,actor){
   const isFqc=scope==='fqc',expected=isFqc?3:8,origin=f.url.origin;
   const ctx=await browser.newContext({serviceWorkers:'block',viewport:isFqc?{width:1280,height:800}:{width:390,height:844}});
   try{
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    await ctx.addCookies([{name:'process_demo',value:cookie(actor),url:origin,httpOnly:true,sameSite:'Lax'}]);
    await ctx.route('**/*',async route=>{
     const req=route.request(),url=new URL(req.url());
     if(url.origin!==origin)return route.abort();
     if(url.pathname!=='/api/routine-reset')return route.continue();
     // Native dispatch origin is modeled inside this disposable Worker. Never send the URL to the network.
     const result=await f.mf.dispatchFetch(site+url.pathname+url.search,{method:req.method(),headers:{...await req.allHeaders(),origin:site},...(req.method()==='POST'?{body:req.postData()}:{})});
     await route.fulfill({status:result.status,contentType:'application/json',body:await result.text()});
    });
    const root=page.locator(isFqc?'#routine-fqc-root:visible':'.ri-app:visible');
    const panel=root.locator('details.rf-fqc-administration'),openPanel=async()=>{
     await panel.waitFor();if(!await panel.evaluate(el=>el.open))await panel.locator('summary').click();
    };
    await page.goto(origin+'/process/?system=quality&view=quality-inspections'+(isFqc?'':'&rfModule=iqc'));
    const reset=panel.locator('[data-reset-panel] button').first();
    await openPanel();
    if(actor!=='frank'||mode==='expired'){
     await panel.getByText(actor==='frank'?/授權已到期|đã hết hạn/:/目前帳號無法|Tài khoản hiện tại/).waitFor();
     assert(await reset.isDisabled()); console.log(mode,actor,scope,'Reset disabled with verified reason');return;
    }
    const read=async()=>{
     const response=await ctx.request.get(origin+'/api/routine-'+scope);
     assert.equal(response.status(),200);const data=await response.json();return isFqc?data.control:data;
    };
    const setup=panel.locator(isFqc?'[data-action=settings]':'[data-ri-action=configure]');
    async function start(){
     await openPanel();await setup.click();const dialog=page.locator('dialog[open]');
     await dialog.locator('[name=start]').fill(today);
     await dialog.locator(isFqc?'[data-preview]':'[data-ri-preview]').click();
     const rows=dialog.locator(isFqc?'.rf-preview tr td:first-child':'[data-ri-preview-result] tbody tr');
     await rows.nth(expected-1).waitFor();assert.equal(await rows.count(),expected);
     if(!isFqc){
      await dialog.locator('[name=reason]').fill('Synthetic same-day restart');
      await dialog.locator('[name=ack]').check();await dialog.locator('[name=confirm]').fill('START IQC');
     }
     await dialog.locator(isFqc?'[type=submit]':'button[value=confirm]').click();
     await root.locator('.rf-period-group').first().waitFor();
     const data=await read();assert.equal(data.startDate,today);assert.equal(data.jobs.length,expected);
     await openPanel();assert(await setup.isDisabled());
     if(!isFqc)await panel.getByText(/排程已啟動。要|Lịch đã khởi động/).waitFor();
     const keys=data.jobs.map(j=>JSON.stringify([j.calendar.productCode,j.itemId,j.source.frequency,j.start,j.end])).sort();
     assert.equal(new Set(keys).size,expected);
     const duties=data.jobs.map(j=>[j.calendar.productCode,j.itemId,j.source.frequency]);
     const expectedDuties=isFqc
      ?['SYN-P1','SYN-P2','SYN-P3'].map(product=>[product,'time','monthly'])
      :snap.items.flatMap(item=>item.rules.slice(0,2).map(rule=>[
        item.partCode,JSON.stringify([item.id,rule.id]),rule.kind==='month'?'monthly':'weekly'
      ]));
     assert.deepEqual(duties.sort(),expectedDuties.sort());
     return keys;
    }
    const first=await start();
    await reset.click();
    const dlg=panel.locator('dialog[open]');await dlg.locator('textarea').fill('Synthetic reset verification');
    await dlg.locator('input:not([type=checkbox])').fill('RESET '+scope.toUpperCase());
    await dlg.locator('input[type=checkbox]').check();await dlg.locator('[type=submit]').click();
    await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
    await root.getByText(/尚未啟動|Chưa bắt đầu/).first().waitFor({state:'attached'});
    let empty=await read();assert.equal(empty.startDate,null);assert.equal(empty.jobs.length,0);
    assert.deepEqual(await start(),first);
    await page.reload();await root.locator('.rf-period-group').first().waitFor();
    assert.equal((await read()).jobs.length,expected);
    console.log(mode,actor,scope,'preview/start/reset/same date/preview/restart/reload',expected,'unique composite keys');
   }finally{await ctx.close();}
  }
  for(const scope of ['fqc','iqc'])for(const actor of (mode==='enabled'?['routine-reader','frank']:['frank']))await check(scope,actor);
 }finally{await f.close();}
}
}finally{await browser.close();}
