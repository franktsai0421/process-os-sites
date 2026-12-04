import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {setup,endpoint,pixel,photoEndpoint} from './piece-calibration-native-fixture.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const loader=createRequire(import.meta.url)('../scripts/ipqc-ab-import-harness.cjs');
const snap=f=>f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
const rowWrite=(f,old,raw)=>f.db.prepare('UPDATE shared_state SET revision=revision+1,"values"=? WHERE revision=? AND id=1').bind(raw,old.revision).run();
const kind=v=>v.__processRecords?'records':v.__processChunks?'chunks':v.__processR2?'snapshot':'inline';
const other='syntheticMeasurement';
async function snapshotEnvelope(bucket,values){
 const body=JSON.stringify(values),sha256=hash(body),key='snapshots/'+sha256+'.json';
 await bucket.put(key,body);return JSON.stringify({__processR2:{key,sha256},platformUsers:values.platformUsers});
}
async function decode(f,bucket,raw){
 const v=JSON.parse(raw);
 if(v.__processRecords)return (await f.load('lib/state-records.ts').decodeRecordValues(bucket,v)).values;
 if(v.__processChunks)return (await f.load('lib/state-chunks.ts').decodeChunkedValues(bucket,v)).values;
 if(v.__processR2){const body=await (await bucket.get(v.__processR2.key)).text();assert.equal(hash(body),v.__processR2.sha256);return JSON.parse(body);}
 return v;
}
async function plan(f,outcome='pass'){
 const {doc}=await f.send('operator',{action:'newPlan',ids:['source']});
 const today=(await f.state()).today;
 await f.send('operator',{action:'save',doc,start:today,end:today});
 await f.send('operator',{action:'submit',doc});await f.send('reviewer',{action:'approve',doc});
 const report=(await f.state()).docs.find(d=>d.kind==='initial');
 const res=await f.request(photoEndpoint,'operator','PUT',pixel(73),{'content-type':'image/png'});assert.equal(res.status,200);
 await f.send('operator',{action:'save',doc:report.id,rows:[{id:'source',date:today,outcome,photos:[(await res.json()).id]}]});
 await f.send('operator',{action:'submit',doc:report.id});await f.send('reviewer',{action:'approve',doc:report.id});
}
for(const format of ['records','chunks','inline','snapshot']){
 test('actual Reset retains unrelated stored values and references in '+format,async()=>{
  const f=await setup('1','1',{transfer:false});
  try{
   await plan(f);
   const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),seed=await snap(f),values=await decode(f,bucket,seed.values);
   values[other]=JSON.stringify({text:' 越文 🧪 '+('z'.repeat(format==='snapshot'?560000:211))});
   const input=format==='records'?await f.load('lib/state-records.ts').encodeRecordValues(bucket,values):
    format==='chunks'?await f.load('lib/state-chunks.ts').encodeChunkedValues(bucket,values):
    format==='inline'?JSON.stringify(values):await snapshotEnvelope(bucket,values);
   assert.equal((await rowWrite(f,seed,input)).meta.changes,1);
   const preview=await f.send('frank',{action:'resetPreview',id:null});
   const cmd={action:'reset',id:null,confirm:'RESET all',token:preview.token,revision:preview.revision};
   await f.send('frank',cmd);
   const current=await snap(f),stored=JSON.parse(current.values),previous=JSON.parse(input);
   assert.equal(kind(stored),format);assert.equal(current.revision,preview.revision+1);
   const after=await decode(f,bucket,current.values),changed=new Set(['pieceCalibrationLedger','routineEquipmentControl']);
   for(const k of Object.keys(values))if(!changed.has(k))assert.equal(after[k],values[k],k);
   assert.deepEqual(Object.keys(after).sort(),Object.keys(values).sort());
   const master=JSON.parse(after.routineEquipmentControl);assert.deepEqual(master.versions,JSON.parse(values.routineEquipmentControl).versions);
   assert.equal(JSON.parse(after.pieceCalibrationLedger).audit.at(-1).action,'calibration-reset');
   if(format==='records'){
    const a=previous.__processRecords,b=stored.__processRecords;
    for(const key of Object.keys(a.values))if(!changed.has(key))assert.deepEqual(b.values[key],a.values[key],key);
    assert.deepEqual(b.allocations,a.allocations);assert.deepEqual(b.legacySources,a.legacySources);
    const before=JSON.parse(await(await bucket.get(a.values.routineEquipmentControl.key)).text()),after=JSON.parse(await(await bucket.get(b.values.routineEquipmentControl.key)).text());
    for(const key of Object.keys(before))if(!['calibrationUnavailable','calibrationApprovedDates'].includes(key))assert.deepEqual(after[key],before[key],key);
   }
   if(format==='chunks'){
    const m=async v=>JSON.parse(await(await bucket.get(v.__processChunks.key)).text()),a=await m(previous),b=await m(stored);
    for(const [key,entry] of Object.entries(a.values))if(!changed.has(key)){assert.deepEqual(b.values[key],entry);for(const id of entry.chunks)assert.deepEqual(b.blocks[id],a.blocks[id]);}
   }
   await f.send('frank',cmd);assert.deepEqual(await snap(f),current);
  }finally{await f.close();}
 });
}
function wrapped(f,bucket){
 const route=loader({...f.settings.syntheticBindings,PROCESS_PROGRAM_COMMIT:process.env.PROCESS_PROGRAM_COMMIT,DB:f.db,STATE_ARCHIVE:bucket})('app/api/piece-calibration/route.ts');
 return async(actor,cmd)=>route.POST(new Request(f.url.origin+endpoint,{method:'POST',headers:{origin:f.url.origin,cookie:'process_demo='+f.cookie(actor),'content-type':'application/json'},body:JSON.stringify(cmd)}));
}
for(const when of ['before-first-archive','after-first-archive']){
 test('concurrent permitted save '+when+' preserves peer and rejects stale Reset',async()=>{
  const f=await setup('1','1',{transfer:false});
  try{
   await plan(f);const preview=await f.send('frank',{action:'resetPreview',id:null});
   const cmd={action:'reset',id:null,confirm:'RESET all',token:preview.token,revision:preview.revision};
   const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');let peer,puts=0;
   const intervene=async()=>{if(!peer)peer=await f.send('operator',{action:'newPlan',ids:['target']});};
   const store={head:k=>bucket.head(k),get:async(k,...opts)=>{
    const result=await bucket.get(k,...opts);
    if(when==='before-first-archive'&&k.startsWith('piece-calibration/photos/'))await intervene();
    return result;
   },put:async(k,...opts)=>{
    const result=await bucket.put(k,...opts);
    if(k.startsWith('piece-calibration/recovery/')){puts++;if(when==='after-first-archive')await intervene();}
    return result;}};
   const r=await wrapped(f,store)('frank',cmd);assert.equal(r.status,409);assert.equal((await r.json()).error,'REVISION');
   assert(peer);assert.equal((await snap(f)).revision,preview.revision+1);assert((await f.state()).docs.some(d=>d.id===peer.doc));
   const current=await decode(f,bucket,(await snap(f)).values);assert(!JSON.parse(current.pieceCalibrationLedger).audit.some(e=>e.action==='calibration-reset'));
   if(when==='before-first-archive')assert.equal(puts,0);else assert(puts>0);
  }finally{await f.close();}
 });
}
test('selected inputs are verified, unrelated payload is not fetched, and a missing required object cannot be saved',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),seed=await snap(f),values=await decode(f,bucket,seed.values);
  values[other]=JSON.stringify('u'.repeat(8_000_000));
  const raw=await f.load('lib/state-records.ts').encodeRecordValues(bucket,values);
  assert.equal((await rowWrite(f,seed,raw)).meta.changes,1);const before=await snap(f),refs=JSON.parse(raw).__processRecords.values;
  const trace=[],writes=[];let missing=refs.routineEquipmentControl.key;
  const r=wrapped(f,{head:k=>bucket.head(k),get:async(k,...args)=>{trace.push(k);return k===missing?null:bucket.get(k,...args);},put:(k,...args)=>{writes.push(k);return bucket.put(k,...args);}});
  const cmd={action:'newPlan',ids:['source'],revision:before.revision};assert.equal((await r('operator',cmd)).status,503);
  assert.equal(writes.length,0);assert.deepEqual(await snap(f),before);
  missing=null;assert.equal((await r('viewer',cmd)).status,403);assert.equal(writes.length,0);
  const ok=await r('operator',cmd);assert.equal(ok.status,200,JSON.stringify(await ok.json()));
  assert(!trace.includes(refs[other].key));const current=await snap(f);
  assert.deepEqual(JSON.parse(current.values).__processRecords.values[other],refs[other]);
 }finally{await f.close();}
});

test('scrap approval verifies all four declared standard aggregates before committing',async()=>{
 const f=await setup('1','1',{transfer:true});
 try{
  await plan(f,'fail');const failure=(await f.state()).docs.find(d=>d.kind==='failure');
  await f.send('operator',{action:'branch',doc:failure.id,kind:'scrapRequest'});
  const scrap=(await f.state()).docs.find(d=>d.kind==='scrapRequest');
  await f.send('operator',{action:'save',doc:scrap.id,reason:'Synthetic retirement'});
  await f.send('operator',{action:'submit',doc:scrap.id});
  const before=await snap(f),refs=JSON.parse(before.values).__processRecords.values,bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),puts=[];
  let missing;
  const run=wrapped(f,{head:k=>bucket.head(k),get:(k,...opts)=>k===missing?null:bucket.get(k,...opts),put:(k,...opts)=>{puts.push(k);return bucket.put(k,...opts);}});
  const cmd={action:'approve',doc:scrap.id,revision:before.revision};
  for(const name of ['qualityMasterControl','iqcMasterControl','ipqcCMasterControl','ipqcABMasterControl']){
   missing=refs[name].key;assert.equal((await run('reviewer',cmd)).status,503,name);
   assert.deepEqual(await snap(f),before);assert.equal(puts.length,0);
  }
  missing=null;const denied=await run('reviewer',cmd);assert.equal(denied.status,409);assert.equal((await denied.json()).error,'EQUIPMENT_STILL_REFERENCED');
  assert.equal((await f.state()).docs.find(d=>d.id===scrap.id).status,'pending');
 }finally{await f.close();}
});
test('exact envelope CAS refuses a changed envelope even if its numeric revision is reused',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),before=await snap(f),codec=f.load('lib/state-records.ts');
  const {values,recordStorage}=await codec.decodeRecordValues(bucket,JSON.parse(before.values));
  const peer=await codec.encodeRecordValues(bucket,{...values,[other]:JSON.stringify('synthetic newer value')},recordStorage);
  let intervened=false;
  const store={head:k=>bucket.head(k),get:(...args)=>bucket.get(...args),put:async(...args)=>{
   if(!intervened){intervened=true;assert.equal((await f.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1 AND revision=?').bind(peer,before.revision).run()).meta.changes,1);}
   return bucket.put(...args);
  }};
  const res=await wrapped(f,store)('operator',{action:'newPlan',ids:['source'],revision:before.revision});
  assert(intervened);assert.equal(res.status,409);assert.equal((await res.json()).error,'REVISION');
  const after=await snap(f);assert.equal(after.revision,before.revision);assert.equal(after.values,peer);
 }finally{await f.close();}
});
test('revoked session epoch cannot create a draft or replay a previous Reset receipt',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  await plan(f);const prev=await f.send('frank',{action:'resetPreview',id:null});
  const cmd={action:'reset',id:null,confirm:'RESET all',revision:prev.revision,token:prev.token};
  await f.send('frank',cmd);
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),before=await snap(f),codec=f.load('lib/state-records.ts');
  const {values,recordStorage}=await codec.decodeRecordValues(bucket,JSON.parse(before.values));
  const users=JSON.parse(values.platformUsers);
  for(const u of users)if(['frank','operator'].includes(u.id))u.authEpoch++;
  const changed=await codec.encodeRecordValues(bucket,{...values,platformUsers:JSON.stringify(users)},recordStorage);
  assert.equal((await rowWrite(f,before,changed)).meta.changes,1);const revoked=await snap(f);
  assert.equal((await f.request(endpoint,'frank','POST',cmd)).status,403);
  assert.equal((await f.request(endpoint,'operator','POST',{action:'newPlan',ids:['target'],revision:revoked.revision})).status,403);
  assert.deepEqual(await snap(f),revoked);
 }finally{await f.close();}
});

test('scrap checks hidden live rows, pending cases and open saved selections without expanding closed history',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  await plan(f,'fail');
  const failure=(await f.state()).docs.find(d=>d.kind==='failure');
  await f.send('operator',{action:'branch',doc:failure.id,kind:'scrapRequest'});
  const scrap=(await f.state()).docs.find(d=>d.kind==='scrapRequest');
  await f.send('operator',{action:'save',doc:scrap.id,reason:'Synthetic retirement'});await f.send('operator',{action:'submit',doc:scrap.id});
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),seed=await snap(f),codec=f.load('lib/state-records.ts');
  const {values}=await codec.decodeRecordValues(bucket,JSON.parse(seed.values));
  const empty={items:[]},hidden={items:[{equipmentId:'source',hidden:true}]},historical={items:[{equipmentId:'source',note:'closed'}]};
  const versions=[{id:'old',status:'superseded',snapshot:historical},{id:'active',status:'approved',snapshot:empty}];
  const active={activeVersionId:'active',versions},open={...active,versions:[...versions,{id:'draft',status:'draft',snapshot:empty}]};
  values.qualityMasterControl=JSON.stringify({libraries:{fqc:{...active,versions:[versions[0],{...versions[1],snapshot:hidden}]}}});
  values.iqcMasterControl=JSON.stringify({...open,workflow:{working:empty,pendingId:'p',cases:[{id:'p',status:'pending',content:hidden}]}});
  values.ipqcCMasterControl=JSON.stringify({...open,workflow:{working:hidden,saved:{content:empty}}});
  values.ipqcABMasterControl=JSON.stringify({scopes:{'A:HIDDEN':active},moduleDraft:{
   versions:[{id:'draft',status:'draft',snapshot:{scopes:{}}}],workflow:{working:{scopes:{}},saved:{content:{scopes:{'A:HIDDEN':hidden}}}}
  }});
  const raw=await codec.encodeRecordValues(bucket,values);assert.equal((await rowWrite(f,seed,raw)).meta.changes,1);
  const before=await snap(f),readKeys=[],puts=[];
  const stored={head:k=>bucket.head(k),get:k=>{readKeys.push(k);return bucket.get(k);},put:(k,...args)=>{puts.push(k);return bucket.put(k,...args);}};
  const getKey=value=>'state-records/v1/'+hash(JSON.stringify(value))+'.json';
  await bucket.delete(getKey(historical));
  const cmd={action:'approve',doc:scrap.id,revision:before.revision},run=wrapped(f,stored);
  const denied=await run('reviewer',cmd);assert.equal(denied.status,409);assert.deepEqual((await denied.json()).modules.sort(),['FQC','IPQC-AB A:HIDDEN','IPQC-C','IQC']);
  assert(!readKeys.includes(getKey(historical)));assert.equal(readKeys.filter(k=>k===getKey(hidden)).length,1);
  await bucket.delete(getKey(hidden));assert.equal((await run('reviewer',cmd)).status,503);
  assert.deepEqual(await snap(f),before);assert.deepEqual(puts,[]);
 }finally{await f.close();}
});

void test('pending badge reads authorized ledger only and session revocation at delivery or commit denies the operation',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  const {doc}=await f.send('operator',{action:'newPlan',ids:['source']});
  await f.send('operator',{action:'save',doc,start:'2026-01-01',end:'2026-12-31'});
  await f.send('operator',{action:'submit',doc});
  const before=await snap(f),refs=JSON.parse(before.values).__processRecords.values;
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');
  const keys=[];
  let missing,atFence=false,revocations=0;
  const db={prepare(sql){
   if(!sql.includes('process_revoked_sessions'))return f.db.prepare(sql);
   return {bind:(...args)=>({first:()=>++revocations===2&&atFence?{expires_at:Date.now()+60000}:f.db.prepare(sql).bind(...args).first()})};
  }};
  const store={get:key=>{keys.push(key);return key===missing?null:bucket.get(key);},head:key=>bucket.head(key),put:(...args)=>bucket.put(...args)};
  const route=loader({...f.settings.syntheticBindings,PROCESS_SESSION_REVOCATION_ENABLED:'1',DB:db,STATE_ARCHIVE:store})('app/api/piece-calibration/route.ts');
  const badge=actor=>route.GET(new Request(f.url.origin+endpoint+'?pending-count=1',{headers:{cookie:'process_demo='+f.cookie(actor)}}));
  missing=refs.routineEquipmentControl.key;
  assert.deepEqual(await (await badge('reviewer')).json(),{identityId:'reviewer',revision:before.revision,pendingCount:1});
  assert(!keys.includes(missing));assert(keys.includes(refs.pieceCalibrationLedger.key));
  assert.equal((await badge('viewer')).status,403);assert.equal((await badge('outsider')).status,403);
  missing=refs.pieceCalibrationLedger.key;assert.equal((await badge('reviewer')).status,503);
  missing=null;atFence=true;revocations=0;
  assert.equal((await badge('reviewer')).status,403);
  revocations=0;
  const res=await route.POST(new Request(f.url.origin+endpoint,{method:'POST',headers:{origin:f.url.origin,cookie:'process_demo='+f.cookie('reviewer'),'content-type':'application/json'},body:JSON.stringify({action:'approve',revision:before.revision,doc})}));
  assert.equal(res.status,403);assert.deepEqual(await snap(f),before);
 }finally{await f.close();}
});

test('calibration list checks required immutable bodies and skips unopened history, audit and evidence',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  await plan(f);
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),before=await snap(f),codec=f.load('lib/state-records.ts');
  const {values}=await codec.decodeRecordValues(bucket,JSON.parse(before.values));
  const c=JSON.parse(values.routineEquipmentControl),active=c.versions.find(v=>v.id===c.activeVersionId);
  c.versions.unshift({...active,id:'older',status:'superseded',equipment:[{id:'unopened-old-equipment'}]});
  const l=JSON.parse(values.pieceCalibrationLedger),report=l.docs.find(d=>d.kind==='initial');
  l.audit.push({action:'synthetic',before:{unique:'unopened-checkpoint'}});
  report.events.push({action:'save',content:{unique:'unopened-document-event'}});
  const raw=await codec.encodeRecordValues(bucket,{...values,routineEquipmentControl:JSON.stringify(c),pieceCalibrationLedger:JSON.stringify(l)});
  assert.equal((await rowWrite(f,before,raw)).meta.changes,1);
  const manifest=JSON.parse(raw).__processRecords.values;
  const aggregate=async key=>JSON.parse(await(await bucket.get(manifest[key].key)).text());
  const master=await aggregate('routineEquipmentControl'),ledger=await aggregate('pieceCalibrationLedger');
  const old=master.versions[0].equipment.__immutableBody.key,required=master.versions.find(v=>v.id===master.activeVersionId).equipment.__immutableBody.key;
  const event=ledger.docs.find(d=>d.id===report.id).events.at(-1).content.__immutableBody.key;
  const audit=ledger.audit.at(-1).before.__immutableBody.key;
  const trace=[];let missing=new Set([old,event,audit]);
  const get=loader({...f.settings.syntheticBindings,DB:f.db,STATE_ARCHIVE:{get:key=>{trace.push(key);return missing.has(key)?null:bucket.get(key);}}})('app/api/piece-calibration/route.ts').GET;
  const run=(suffix,actor='operator')=>get(new Request(f.url.origin+endpoint+suffix,{headers:{cookie:'process_demo='+f.cookie(actor)}}));
  const full=await f.state(),original=full.items.find(r=>r.id==='source');
  const result=await run('?view=list');assert.equal(result.status,200);
  const list=await result.json(),item=list.items.find(r=>r.id==='source');
  const {history,...expected}=original,{historyFilters,...actual}=item;
  assert.deepEqual(actual,expected);assert.deepEqual(historyFilters,['pass']);assert.deepEqual(list.docs,[]);
  assert(!JSON.stringify(list).includes(report.rows[0].photos[0]));
  assert(trace.includes(required)&&trace.includes(manifest.platformUsers.key)&&trace.includes(manifest.pieceCalibrationLedger.key));
  for(const key of [old,event,audit])assert(!trace.includes(key),key);
  const detail=await run('?view=list&piece=source');assert.equal(detail.status,200);
  assert.deepEqual((await detail.json()).docs.find(d=>d.id===report.id).rows,report.rows);
  assert(!trace.includes(event));assert(!trace.some(key=>key.startsWith('piece-calibration/photos/')));
  const dossier=await run('?view=list&document='+report.id);assert.equal(dossier.status,200);
  assert.deepEqual((await dossier.json()).docs.find(d=>d.id===report.id).rows,report.rows);assert(!trace.includes(event));
  trace.length=0;assert.equal((await run('?view=review','reviewer')).status,200);assert(!trace.includes(manifest.routineEquipmentControl.key));
  assert.equal((await run('?view=review','operator')).status,403);
  missing=new Set([required]);assert.equal((await run('?view=list')).status,503);
  missing=new Set([manifest.platformUsers.key]);assert.equal((await run('?view=list')).status,503);
  missing=new Set([manifest.pieceCalibrationLedger.key]);assert.equal((await run('?view=review','reviewer')).status,503);
  missing.clear();assert.equal((await run('?view=list','outsider')).status,403);
  assert(!(await (await run('?view=list','operator')).json()).actions.includes('approve'));
  assert((await (await run('?view=review','reviewer')).json()).actions.includes('approve'));
  assert.deepEqual((await snap(f)).values,raw);
 }finally{await f.close();}
});

test('document edits preserve untouched immutable versions, require active equipment, and cannot use the projection for Reset',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  const {doc}=await f.send('operator',{action:'newPlan',ids:['source']});
  const before=await snap(f),bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),codec=f.load('lib/state-records.ts');
  const {values}=await codec.decodeRecordValues(bucket,JSON.parse(before.values));
  const c=JSON.parse(values.routineEquipmentControl),active=c.versions.find(v=>v.id===c.activeVersionId);
  c.versions.unshift({...active,id:'obsolete',status:'superseded',equipment:[{id:'older-only'}]});
  const encoded=await codec.encodeRecordValues(bucket,{...values,routineEquipmentControl:JSON.stringify(c)});
  assert.equal((await rowWrite(f,before,encoded)).meta.changes,1);
  const ref=JSON.parse(encoded).__processRecords.values.routineEquipmentControl;
  const original=JSON.parse(await(await bucket.get(ref.key)).text());
  const obsolete=original.versions[0].equipment.__immutableBody.key,required=original.versions.find(v=>v.id===c.activeVersionId).equipment.__immutableBody.key;
  const trace=[];let missing=required;
  const store={get:k=>{trace.push(k);return k===missing?null:bucket.get(k);},put:(...args)=>bucket.put(...args),head:k=>bucket.head(k)};
  const post=loader({...f.settings.syntheticBindings,DB:f.db,STATE_ARCHIVE:store})('app/api/piece-calibration/route.ts').POST;
  const revision=before.revision+1;
  const run=(actor,cmd,view='?view=edit')=>post(new Request(f.url.origin+endpoint+view,{method:'POST',headers:{origin:f.url.origin,cookie:'process_demo='+f.cookie(actor),'content-type':'application/json'},body:JSON.stringify({revision,...cmd})}));
  const edit={action:'save',doc,start:'2026-01-01',end:'2026-01-02'};
  assert.equal((await run('operator',edit)).status,503);assert.equal((await snap(f)).revision,revision);
  missing=obsolete;trace.length=0;
  assert.equal((await run('frank',{action:'resetPreview',id:null})).status,400);
  assert.equal((await run('frank',{action:'reset',id:null})).status,400);
  assert.equal((await run('reviewer',{action:'approve',doc})).status,400);
  assert.equal((await run('operator',edit)).status,200);assert(!trace.includes(obsolete));assert(trace.includes(required));
  const after=await snap(f);assert.equal(after.revision,revision+1);
  assert.deepEqual(JSON.parse(after.values).__processRecords.values.routineEquipmentControl,ref);
  const persisted=(await f.state()).docs.find(d=>d.id===doc);assert.equal(persisted.end,edit.end);
  assert.equal((await run('operator',edit)).status,409);
  assert.equal((await run('frank',{action:'resetPreview',id:null,revision:after.revision},'')).status,503);
  assert.deepEqual(await snap(f),after);
 }finally{await f.close();}
});

test('joint piece details, retest pairing and archived-only judgments keep their original scope',async()=>{
 const {listLedger,listDocuments,workStages}=await import('../lib/piece-calibration-list.mjs');
 const {listFacts,stateFor}=await import('../lib/piece-calibration.mjs');
 const doc=(id,kind,status,ids,extra={})=>({id,plan:'one',kind,status,ids,flow:2,rows:[],...extra});
 const row=(id,outcome)=>({id,outcome,date:'2026-01-01',expiresAt:'2027-01-01',photos:['evidence-'+id]});
 const ledger={schema:1,plans:[],audit:[],retired:[{id:'legacy',date:'2026-01-01',history:[{id:'vanished',kind:'retest',result:row('legacy','pass')}]}],docs:[
  doc('plan','plan','approved',['a','b'],{start:'2026-01-01',end:'2026-01-03'}),
  doc('initial','initial','approved',['a','b'],{rows:[row('a','fail'),row('b','pass')]}),
  doc('request','retestRequest','approved',['a'],{scheduled:'2026-01-02T12:00'}),
  doc('retest','retest','pending',['a'],{rows:[row('a','pass')],events:[{action:'save',name:'Operator'}]}),
  doc('later','plan','draft',['b'],{plan:'two'})
 ]};
 function scoped({piece=null,document=null,stage='items'}={}){
  const l=JSON.parse(listLedger(JSON.stringify(ledger),document,piece));
  const {stageByDoc,counts}=workStages(l.docs);
  return {docs:listDocuments(l.docs,{document,piece,stage,stageByDoc,verify:new Set()}),counts};
 }
 assert.deepEqual(scoped().docs,[]);assert.deepEqual(scoped().counts,{plan:1,initial:1,failure:0,review:1});
 const queue=scoped({stage:'initial'}).docs;assert.deepEqual(queue.map(d=>d.id),['retest']);assert.equal(queue[0].rows,undefined);
 const record=scoped({piece:'a'}).docs;
 assert.deepEqual(record.find(d=>d.id==='initial').rows.map(r=>r.id),['a']);
 assert(!JSON.stringify(record).includes('evidence-b'));assert(record.some(d=>d.plan==='two'&&d.ids.includes('b')));
 const form=scoped({document:'retest',stage:'initial'}).docs;
 assert.deepEqual(form.map(d=>d.id),['plan','initial','request','retest']);
 assert.equal(form[0].start,'2026-01-01');assert.equal(form[2].scheduled,'2026-01-02T12:00');
 assert.equal(form[1].rows,undefined);assert.equal(form.at(-1).rows[0].photos[0],'evidence-a');
 ledger.retired.push({id:'legacy',date:'2026-01-03',history:[]});
 const list=listFacts(ledger,'2026-01-01');
 for(const id of ['a','b','legacy']){
  const r={id,enabled:true,calibrationCycle:'yearly',calibrationMethod:'internal',pieceMark:id,expiresAt:'2026-06-01'};
  const {history,...old}=stateFor(ledger,r,'2026-01-01'),{historyFilters,...current}=list(r);
  assert.deepEqual(current,old);assert.deepEqual(historyFilters,id==='legacy'?['pass','retestPass']:id==='b'?['pass']:['fail']);
 }
});

test('single pending plan revalidates its catalog, bundled decisions read committed results, and races fall back to GET',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  const {doc}=await f.send('operator',{action:'newPlan',ids:['source','target']});
  const op=async(view,actor,cmd)=>f.request(endpoint+'?'+view,actor,'POST',cmd);
  const save={action:'save',doc,revision:(await snap(f)).revision,start:'2026-01-01',end:'2026-01-02'};
  const saved=await (await op('view=edit&readback=plan','operator',save)).json();
  assert.deepEqual(saved.readback,await f.json(endpoint+'?view=list&stage=plan&document='+doc));
  const submit=await (await op('view=edit&readback=plan','operator',{action:'submit',doc,revision:saved.revision})).json();
  assert.equal(submit.readback.docs.find(d=>d.id===doc).status,'pending');
  const queue=await f.json(endpoint+'?view=review&planCatalog=1','reviewer');
  assert.equal(queue.planCatalog.document,doc);
  const detail=endpoint+'?view=review&document='+doc,headers={'X-Calibration-Catalog':queue.planCatalog.tag};
  const normal=await f.json(detail,'reviewer');
  const narrow=await (await f.request(detail,'reviewer','GET',undefined,headers)).json();
  assert.equal(narrow.keepCatalog,queue.planCatalog.tag);
  assert.deepEqual(narrow.docs,normal.docs);assert.deepEqual(queue.items,normal.items);assert.deepEqual(queue.archive,normal.archive);
  assert.equal((await f.request(detail,'operator','GET',undefined,headers)).status,403);
  const other=await (await f.request(detail,'frank','GET',undefined,headers)).json();
  assert(!other.keepCatalog);assert.deepEqual(other.items,normal.items);
  const returned=await (await op('view=decision&readback=review','reviewer',{action:'return',doc,revision:submit.revision,reason:'synthetic correction'})).json();
  assert.equal(returned.readback.docs.find(d=>d.id===doc).status,'draft');
  const stale=await (await f.request(detail,'reviewer','GET',undefined,headers)).json();
  assert(!stale.keepCatalog);assert.equal(stale.docs.find(d=>d.id===doc).status,'draft');
  await f.send('operator',{action:'submit',doc});
  const before=await snap(f),bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');
  let reads=0;
  const db={prepare(sql){
   if(sql.startsWith('SELECT revision,"values"')&&++reads===2)return {first:async()=>({...before,revision:before.revision+2})};
   return f.db.prepare(sql);
  }};
  const route=loader({...f.settings.syntheticBindings,DB:db,STATE_ARCHIVE:bucket})('app/api/piece-calibration/route.ts');
  const decision={action:'approve',doc,revision:before.revision};
  const post=await route.POST(new Request(f.url.origin+endpoint+'?view=decision&readback=review',{method:'POST',
   headers:{origin:f.url.origin,cookie:'process_demo='+f.cookie('reviewer'),'content-type':'application/json'},body:JSON.stringify(decision)}));
  assert.equal(post.status,200);assert.deepEqual(await post.json(),{revision:before.revision+1,doc});
  const persisted=await f.json(detail+'&verify='+doc,'reviewer');
  assert.equal(persisted.docs.find(d=>d.id===doc).status,'approved');
  assert.equal((await op('view=decision&readback=review','reviewer',decision)).status,409);
 }finally{await f.close();}
});
