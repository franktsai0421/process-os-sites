// Run after a local build with PROCESS_PROGRAM_COMMIT. Only synthetic Miniflare bindings are used.
import assert from 'node:assert/strict';
import {crc32,deflateSync} from 'node:zlib';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
import {setup, endpoint, photoEndpoint, pixel} from '../tests/piece-calibration-native-fixture.mjs';

const load = createRequire(import.meta.url)('./ipqc-ab-import-harness.cjs');
const delay = 8, results = [];
const fourDocuments=process.argv.includes('--four-documents');
const historicalMaster=process.argv.includes('--historical-master');
// Deterministic 600 x 600 true-color PNG, about 1 MiB of distinct evidence per photo.
function largePhoto(seed) {
  const size=600, stride=1+3*size, pixels=Buffer.alloc(stride*size);
  let x=seed+1;
  for(let row=0;row<size;row++)for(let col=1;col<stride;col++){
    x^=x<<13;x^=x>>>17;x^=x<<5;pixels[row*stride+col]=x&255;
  }
  const word=n=>{const bytes=Buffer.alloc(4);bytes.writeUInt32BE(n);return bytes;};
  const chunk=(tag,bytes)=>{const body=Buffer.concat([Buffer.from(tag),bytes]);return Buffer.concat([word(bytes.length),body,word(crc32(body))]);};
  return Buffer.concat([pixel().subarray(0,8),chunk('IHDR',Buffer.concat([word(size),word(size),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
for (let sample = 0; sample < 3; sample++) {
  const f = await setup('1','1',{transfer:false});
  try {
    const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
    if(historicalMaster){
      const codec=f.load('lib/state-records.ts');
      const row=await f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
      const {values}=await codec.decodeRecordValues(bucket,JSON.parse(row.values));
      const master=JSON.parse(values.routineEquipmentControl);
      const active=master.versions.find(v=>v.id===master.activeVersionId);
      for(let i=0;i<20;i++){
        const equipment=Array.from({length:120},(_,j)=>({...active.equipment[0],id:'archive-'+j,
          assetCode:'SYN-'+j,notes:'Synthetic version '+i+' / '+j+' '+('x'.repeat(1024))}));
        master.versions.unshift({...active,id:'synthetic-history-'+i,status:'superseded',equipment});
      }
      values.routineEquipmentControl=JSON.stringify(master);
      const raw=await codec.encodeRecordValues(bucket,values);
      const result=await f.db.prepare('UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?').bind(raw,row.revision).run();
      assert.equal(result.meta.changes,1);
    }
    let stats;
    const io = async (key,fn) => {
      stats[key]++;
      await wait(delay);
      return fn();
    };
    const store = Object.fromEntries(['get','head','put'].map(method =>
      [method,(...args) => io(method,() => bucket[method](...args))]));
    function statement(stmt) {
      return {
        bind: (...args) => statement(stmt.bind(...args)),
        first: (...args) => io('d1',() => stmt.first(...args)),
        run: (...args) => io('d1',() => stmt.run(...args))
      };
    }
    const route = load({...f.settings.syntheticBindings,PROCESS_SESSION_REVOCATION_ENABLED:'1',
      DB:{prepare:sql => statement(f.db.prepare(sql))},STATE_ARCHIVE:store})('app/api/piece-calibration/route.ts');
    const images = [];
    for (let i=0;i<4;i++) {
      const r = await f.request(photoEndpoint,'operator','PUT',fourDocuments?largePhoto(i):pixel(i),{'content-type':'image/png'});
      assert.equal(r.status,200);
      images.push((await r.json()).id);
    }
    let state;
    async function request(actor,cmd,suffix='') {
      stats.requests++;
      const method = cmd?'POST':'GET';
      const r = await route[method](new Request(f.url.origin+endpoint+suffix,{
        method, headers:{cookie:'process_demo='+f.cookie(actor),origin:f.url.origin,'content-type':'application/json'},
        ...(cmd?{body:JSON.stringify({revision:state.revision,...cmd})}:{})
      }));
      const data = await r.json();
      assert.equal(r.status,200,JSON.stringify(data));
      return data;
    }
    async function measure(step,fn) {
      stats={step,sample,requests:0,d1:0,get:0,head:0,put:0};
      const start=performance.now();
      const startRss=process.memoryUsage.rss();let peakRss=startRss;
      const sampleMemory=setInterval(()=>{peakRss=Math.max(peakRss,process.memoryUsage.rss());},5);
      let value;try {value=await fn();} finally {clearInterval(sampleMemory);}
      stats.sampledPeakRssMiB=Math.round(Math.max(peakRss,process.memoryUsage.rss())/1048576);
      results.push({...stats,ms:Math.round(performance.now()-start),processPeakRssKiB:process.resourceUsage().maxRSS});
      return value;
    }
    async function write(step,cmd,actor='operator') {
      return measure(step,async()=>{
        const receipt=await request(actor,cmd);
        state=await request(actor);
        assert.equal(state.revision,receipt.revision);
        return receipt;
      });
    }
    const current=kind=>state.docs.findLast(d=>d.kind===kind).id;
    const act=(action,doc,fields={})=>write(state.docs.find(d=>d.id===doc).kind+' '+action,{action,doc,...fields},action==='approve'?'reviewer':'operator');
    const promote=async doc=>{
      await act('submit',doc);
      await measure('review list',async()=>{state=await request('reviewer');assert(state.docs.some(d=>d.id===doc&&d.status==='pending'));});
      await act('approve',doc);
    };
    state=await measure('list',()=>request('operator'));
    const day=state.today;
    const {doc}=await write('create',{action:'newPlan',ids:['source','target']});
    await act('save',doc,{start:day,end:day});
    await act('submit',doc);
    await measure('pending count',async()=>assert.equal((await request('reviewer',undefined,'?pending-count=1')).pendingCount,1));
    await act('withdraw',doc);
    if(historicalMaster)continue;
    await promote(doc);
    const initial=current('initial');
    await act('save',initial,{rows:['source','target'].map(id=>({id,date:day,outcome:id==='source'?'fail':'pass',photos:images}))});
    await promote(initial);await act('branch',current('failure'),{kind:'retestRequest'});
    const preview=()=>request('frank',{action:'resetPreview',id:null});
    const p=await measure('preview four documents',preview);
    assert.equal(p.counts.documents,4);assert.equal(p.pieces.length,2);
    if(fourDocuments){
      await write('four-document reset',{action:'reset',id:null,confirm:'RESET all',revision:p.revision,token:p.token},'frank');
      assert.equal(state.docs.length,0);continue;
    }
    await act('save',current('retestRequest'),{scheduled:day+'T08:00'});await promote(current('retestRequest'));
    await act('save',current('retest'),{rows:[{id:'source',date:day,outcome:'fail',photos:images}]});await promote(current('retest'));
    await act('branch',current('failure'),{kind:'scrapRequest'});
    await act('save',current('scrapRequest'),{reason:'Synthetic fixture'});await promote(current('scrapRequest'));
    const final=await measure('all preview',preview);
    await write('all reset',{action:'reset',id:null,confirm:'RESET all',revision:final.revision,token:final.token},'frank');
    assert.equal(state.docs.length,0);
  } finally {await f.close();}
}
console.log(JSON.stringify({node:process.version,fourDocuments,historicalMaster,delayMsPerStorageCall:delay,results}));
