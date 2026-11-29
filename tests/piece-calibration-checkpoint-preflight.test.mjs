import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareResetCheckpoint,recoverResetCheckpoint} from '../lib/piece-calibration-checkpoint.mjs';
import {boundedCheckpointJson,checkpointJsonHash} from '../lib/piece-calibration-checkpoint-json.mjs';
import {resetIntent,applyReset} from '../lib/piece-calibration-reset.mjs';
import {readLedger,transition} from '../lib/piece-calibration.mjs';

const sha=data=>createHash('sha256').update(data).digest('hex');
const prefix='piece-calibration/recovery/v1/';
function sample(){
 const blobs=new Map();
 for(const label of ['sample one','sample two','sample three']){
  const bytes=Buffer.from(label);blobs.set('piece-calibration/photos/'+sha(bytes),bytes);
 }
 const keys=[...blobs.keys()].sort();
 const active={id:'master',status:'approved',equipment:[{id:'a',assetCode:'A',pieceMark:'1',enabled:true,quantity:1,calibrationCycle:'monthly',calibrationMethod:'internal',calibratedAt:'2025-11-01',expiresAt:'2027-01-01'}]};
 const master={activeVersionId:active.id,versions:[active]},today='2026-11-01';
 let ledger=readLedger(),sequence=0;
 function send(cmd){ledger=transition(ledger,active,cmd,{actor:{id:cmd.action==='approve'?'reviewer':'operator',name:'Synthetic actor',role:'staff'},now:today+'T00:00:00Z',today,uid:()=>String(++sequence)});}
 send({action:'newPlan',ids:['a']});const plan=ledger.docs[0].id;
 send({action:'save',doc:plan,start:today,end:today});send({action:'submit',doc:plan});send({action:'approve',doc:plan});
 const report=ledger.docs.at(-1).id;send({action:'save',doc:report,rows:[{id:'a',date:today,outcome:'fail',photos:keys.map(k=>k.split('/').pop())}]});
 const intent=resetIntent({ledger,master,revision:9},null,today),after=applyReset(intent,{actorId:'owner',at:today,token:sha('reset')});
 const args={before:ledger,after,master,nextMaster:master,preview:intent.preview,today};
 let serial=0;
 const source=new Map([...blobs].map(([key,data])=>[key,{data,version:String(++serial),etag:sha(data),size:data.length,httpMetadata:{contentType:'image/png'}}]));
 const entries=()=>[...source].filter(([key])=>key.startsWith(prefix));
 const events=[],fault={};
 const bucket={
  async head(key){events.push(['head',key]);const r=source.get(key);return r?{...r}:null;},
  async get(key,options){
   events.push(['get',key]);const r=source.get(key);if(!r)return null;
   if(options?.onlyIf?.etagMatches&&r.etag!==options.onlyIf.etagMatches)return {...r,body:null};
   let bytes=r.data,mode=key===fault.key&&fault.mode;
   if(mode==='short')bytes=bytes.subarray(1);
   if(mode==='long')bytes=Buffer.concat([bytes,Buffer.of(0)]);
   if(mode==='corrupt')bytes=Buffer.alloc(bytes.length);
   const body=new ReadableStream({start(controller){controller.enqueue(bytes.subarray(0,1));},pull(controller){
    if(mode==='stall')return new Promise(()=>{});
    if(mode==='drop'){controller.error(Error('SYNTHETIC_NETWORK_INTERRUPTION'));return;}
    controller.enqueue(bytes.subarray(1));controller.close();
   },cancel(){if(mode==='stall')return new Promise(()=>{});}});
   return {...r,body,...(mode==='ABA'?{version:r.version+'-replacement'}:{}),...(mode==='etag'?{etag:'changed'}:{}),...(mode==='mime'?{httpMetadata:{contentType:'image/jpeg'}}:{})};
  },
  async put(key,body,options){
   events.push(['put',key]);assert.equal(options.onlyIf.etagDoesNotMatch,'*');
   if(!source.has(key)){const data=Buffer.from(body);source.set(key,{data,size:data.length,etag:sha(data),version:String(++serial),httpMetadata:options.httpMetadata});}
   if(key===fault.key&&fault.mode==='lost-put')throw Error('SYNTHETIC_LOST_ACK');
  }
 };
 return {source,keys,args,bucket,events,fault,entries,stage:()=>prepareResetCheckpoint({bucket,...args})};
}

test('bounded UTF-8 checkpoint JSON and incremental SHA exactly match the native wire encoding',()=>{
 for(const text of ['','x'.repeat(8191)+'🚲','越文\u0000繁中\\\"\n','\ud800', 'a'.repeat(16383)+'🐱最後']){
  const value={a:undefined,values:[null,text,undefined,1e26,false],nested:{[text]:text}},wire=Buffer.from(JSON.stringify(value));
  assert.deepEqual(boundedCheckpointJson(value,wire.length),wire);
  assert.equal(checkpointJsonHash(value),sha(wire));assert.throws(()=>boundedCheckpointJson(value,wire.length-1),/UNVERIFIED/);
 }
});

for(const type of ['missing','single-size','total-size','count','manifest-size','missing-version','missing-etag','bad-mime','bad-key']){
 test('preflight performs zero PUTs and no body GETs for '+type,async()=>{
  const f=sample(),last=f.source.get(f.keys.at(-1));
  if(type==='missing')f.source.delete(f.keys.at(-1));
  if(type==='single-size')last.size=5_000_001;
  if(type==='missing-version')delete last.version;
  if(type==='missing-etag')delete last.etag;
  if(type==='bad-mime')last.httpMetadata={contentType:'text/html'};
  const row=f.args.before.docs.at(-1).rows[0];
  if(type==='manifest-size')f.args.before.docs.at(-1).events=[{reason:'介'.repeat(1_400_000)}];
  if(type==='bad-key')row.photos.push('../other');
  if(type==='total-size'||type==='count'){
   const n=type==='count'?129:9;
   row.photos=Array.from({length:n},(_,i)=>sha('metadata '+i));
   for(const id of row.photos)f.source.set('piece-calibration/photos/'+id,{...last,size:5_000_000});
  }
  await assert.rejects(f.stage(),/UNVERIFIED/);
  assert.equal(f.events.filter(e=>e[0]==='put'||e[0]==='get').length,0);
  assert.equal(f.entries().length,0);
 });
}

for(const mode of ['short','long','corrupt','drop','ABA','etag','mime','lost-put']){
 test('partial copy preserves earlier content and safely retries after '+mode,async()=>{
  const f=sample(),[first,second]=f.keys;
  const firstCopy=prefix+'media/'+first;
  f.source.set(firstCopy,{...f.source.get(first),version:'pre-existing'});
  const baseline=JSON.stringify(f.args),putKey=prefix+'media/'+second;
  Object.assign(f.fault,{mode,key:mode==='lost-put'?putKey:second});
  await assert.rejects(f.stage());
  assert.deepEqual(JSON.stringify(f.args),baseline);
  assert.equal(f.entries().some(([k])=>k.endsWith('.json')),false);
  assert.equal(f.source.get(firstCopy).version,'pre-existing');
  assert.equal(f.events.some(([op,k])=>op==='put'&&k===firstCopy),false);
  assert.equal(f.source.has(putKey),mode==='lost-put');
  if(mode==='lost-put')assert.equal(sha(f.source.get(putKey).data),second.split('/').pop());
  f.fault.mode='';const point=await f.stage();const count=f.events.filter(e=>e[0]==='put').length;
  const same=await f.stage();assert.equal(same.id,point.id);assert.equal(f.events.filter(e=>e[0]==='put').length,count);
  const after=structuredClone(f.args.after);after.audit.at(-1).checkpoint=point.id;
  const result=await recoverResetCheckpoint({bucket:f.bucket,id:point.id,ledger:after,master:f.args.master});
  assert.deepEqual(result.ledger.docs,f.args.before.docs);
  f.source.get(first).version='same-content-new-version';
  await assert.rejects(point.confirmSources(),/UNVERIFIED/);
 });
}

test('corrupt pre-existing archive is never replaced and a checkpoint cannot authorize the reset',async()=>{
 const f=sample(),source=f.keys[0],copy=prefix+'media/'+source,existing=f.source.get(source);
 f.source.set(copy,{...existing,data:Buffer.alloc(existing.size),version:'old'});
 await assert.rejects(f.stage(),/UNVERIFIED/);assert.equal(f.source.get(copy).version,'old');
 assert.equal(f.events.some(([op,k])=>op==='put'&&k===copy),false);
});

test('a stalled source fails before commit even when provider cancellation does not settle',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=sample();Object.assign(f.fault,{key:f.keys[0],mode:'stall'});
 const attempt=assert.rejects(f.stage(),/UNVERIFIED/);
 await new Promise(resolve=>setImmediate(resolve));
 assert(f.events.some(([op,key])=>op==='get'&&key===f.keys[0]));
 t.mock.timers.tick(30_000);await attempt;assert.equal(f.entries().length,0);
});
