import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MiB=2**20,sha=s=>createHash('sha256').update(s).digest('hex');
async function harness(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-graph-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const outfile=path.join(dir,'graph.mjs');
  await build({stdin:{contents:"export {pageGraph,checkGraphOutput} from './lib/site-backup-observation-storage.mjs';export {rowPage} from './lib/site-backup-observation.mjs'",resolveDir:process.cwd()},
    bundle:true,format:'esm',platform:'node',outfile,logLevel:'silent',plugins:[{name:'fixture',setup(b){
      b.onResolve({filter:/^cloudflare:workers$/},args=>({path:args.path,namespace:'isolated'}));
      b.onLoad({filter:/.*/,namespace:'isolated'},()=>({contents:'export const env=Object.freeze({})'}));
    }}]});
  return import(outfile);
}
function fixture(){
  const store=new Map();let calls=0;
  function insert(key,raw){store.set(key,{raw,meta:{key,etag:sha(raw),version:'v1',size:Buffer.byteLength(raw),httpMetadata:{contentType:'application/json'}}});}
  function record(value){
    const raw=JSON.stringify(value),digest=sha(raw),key='state-records/v1/'+digest+'.json';insert(key,raw);return {key,sha256:digest};
  }
  const bucket={head:async key=>{calls++;return store.get(key)?.meta;},get:async(key,options)=>{
    calls++;const obj=store.get(key);assert.equal(options.onlyIf.etagMatches,obj.meta.etag);
    return {...obj.meta,body:new Response(obj.raw).body};
  },list:async({prefix,limit})=>{
    calls++;const matches=[...store.values()].map(entry=>entry.meta).filter(meta=>meta.key.startsWith(prefix));
    return {truncated:matches.length>limit,objects:matches.slice(0,limit)};
  }};
  return {bucket,record,insert,store,calls:()=>calls};
}
await test('graph limits identify each refusal without raising its budget',async t=>{
  const {pageGraph,checkGraphOutput}=await harness(t),f=fixture();
  const graph=()=>pageGraph(f.bucket);
  const body=n=>f.record('x'.repeat(n-2)).key;
  const ok=body(6*MiB),large=body(6*MiB+1);
  assert.equal((await graph().read(ok)).length,6*MiB);
  await assert.rejects(()=>graph().read(large),{message:'OBS_GRAPH_OBJECT_BYTES'});
  const b=graph(),two=body(2*MiB);
  await b.read(ok);await b.read(two);
  await assert.rejects(()=>b.read(two),{message:'OBS_GRAPH_INPUT_BYTES'});
  const refs=Array.from({length:129},(_,i)=>f.record({i}));
  await assert.rejects(()=>graph().graph.visit(refs),{message:'OBS_GRAPH_READ_CALLS'});
  // Each distinct document consumes a GET, so the 64-call guard normally
  // fires before 129 saves. Exercise the real secondary guard at its boundary.
  checkGraphOutput(127,6*MiB);
  assert.throws(()=>checkGraphOutput(128,6*MiB),{message:'OBS_GRAPH_DOCUMENT_COUNT'});
  const output=graph();
  await assert.rejects(()=>output.graph.visit([f.record('a'.repeat(3*MiB)),f.record('b'.repeat(3*MiB))]),{message:'OBS_GRAPH_OUTPUT_BYTES'});
  for(let i=0;i<65;i++)f.insert('canonical-images/'+sha('fixture')+'/'+sha('version'+i)+'.webp','fixture');
  await assert.rejects(()=>graph().graph.visit('asset:'+sha('fixture')),{message:'OBS_GRAPH_ASSET_LIST_TRUNCATED'});
  const full=graph();await full.graph.visit(refs.slice(0,32));
  const media='routine-equipment/photos/'+sha('photo');full.graph.requireKey(media);
  await assert.rejects(()=>full.verifySlice(),{message:'OBS_GRAPH_VERIFY_STALLED'});
});
await test('wide records-v1 resumes by authenticated row and keeps rewritten and historical references',async t=>{
  const {rowPage}=await harness(t),f=fixture(),values={},legacySources={},allocations={};
  const photo='routine-equipment/photos/'+sha('one');f.insert(photo,'photo');
  const expected=new Map();
  for(let i=0;i<70;i++){
    const name='processEditor:x'+i,group=i%3===0?legacySources:i%3===1?values:allocations;
    const doc={fixture:i,link:photo},ref=f.record(i===2?{...doc,passwordHash:'fixture-sentinel'}:doc);
    group[name]=ref;expected.set(name,JSON.stringify(doc));
  }
  const mkrow=()=>({id:1,revision:3,values:JSON.stringify({__processRecords:{version:1,values,legacySources,allocations}})});
  const table='shared_state',row=mkrow(),pending={};let out=await rowPage(f.bucket,row,table,pending);
  assert.deepEqual(out,{complete:false,page:null});assert(pending.recordSlice);
  const checkpoint=structuredClone(pending);const docs=new Map();
  while(!out.complete){
    const before=f.calls();out=await rowPage(f.bucket,row,table,pending);assert(f.calls()-before<=64);
    for(const [key,raw] of out.page?.documents||[]){assert(key.endsWith(sha(raw)+'.json'));docs.set(key,raw);}
  }
  const final=JSON.parse(out.page.row.values).__processRecords;
  for(const group of [final.values,final.legacySources,final.allocations]){
    for(const [name,ref] of Object.entries(group))assert.equal(docs.get(ref.key),expected.get(name));
  }
  assert.equal(docs.size,70);
  assert.deepEqual(await rowPage(f.bucket,row,table,structuredClone(checkpoint)),await rowPage(f.bucket,row,table,structuredClone(checkpoint)));
  f.store.delete(photo);
  await assert.rejects(()=>rowPage(f.bucket,row,table,checkpoint),{message:'BACKUP_REFERENCE_MISSING'});
  values.unknownOutsideScope=f.record({example:true});
  await assert.rejects(()=>rowPage(f.bucket,mkrow(),table,{}),{message:'OBS_MODULE_SCOPE'});
});

await test('split input/output budgets preserve exact sanitized record bytes, with indivisible subtrees still refused',async t=>{
  const {rowPage,pageGraph}=await harness(t),f=fixture(),values={},expected=[];
  for(let i=0;i<4;i++){
    const doc={i,body:'b'.repeat(2*MiB)};
    values['processEditor:large'+i]=f.record({...doc,passwordHash:'s'.repeat(MiB)});
    expected.push(JSON.stringify(doc));
  }
  const row={id:1,values:JSON.stringify({__processRecords:{values,version:1}},null,2)};
  await assert.rejects(()=>pageGraph(f.bucket).graph.visit(row,'','shared_state',2),{message:'OBS_GRAPH_INPUT_BYTES'});
  const pending={},docs=new Map();let result;
  do{
    result=await rowPage(f.bucket,row,'shared_state',pending);
    for(const d of result.page?.documents||[])docs.set(...d);
  }while(!result.complete);
  const refs=JSON.parse(result.page.row.values).__processRecords.values;
  for(const [i,text] of expected.entries())assert.equal(docs.get(refs['processEditor:large'+i].key),text);
  const reference=values['processEditor:large0'];
  const small={id:1,values:JSON.stringify({__processRecords:{version:1,values:{publishedProcess:reference},legacySources:{publishedProcess:reference}}},null,2)};
  const plain=await rowPage(f.bucket,small,'shared_state',{});
  const split={recordSlice:{index:0,rewrites:{}}},actual=new Map();let last;
  do{
    last=await rowPage(f.bucket,small,'shared_state',split);
    for(const d of last.page?.documents||[])actual.set(...d);
  }while(!last.complete);
  assert.deepEqual(last.page.row,plain.page.row);assert.deepEqual(actual,new Map(plain.page.documents));
  const oversized=f.record('x'.repeat(6*MiB));
  const single={id:1,values:JSON.stringify({__processRecords:{version:1,values:{publishedProcess:oversized}}})};
  await assert.rejects(()=>rowPage(f.bucket,single,'shared_state',{}),{message:'OBS_GRAPH_OBJECT_BYTES'});
});
