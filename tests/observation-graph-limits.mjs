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
  await build({stdin:{contents:"export {inspectArchive} from './lib/site-backup-restore.mjs';export {archivePrefix,openArchive,limits,end,columns,format,schema} from './lib/site-backup-format.mjs';export {pageGraph,checkGraphOutput,companyImage,admitPhoto} from './lib/site-backup-observation-storage.mjs';export {rowPage} from './lib/site-backup-observation.mjs'",resolveDir:process.cwd()},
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
  await assert.rejects(()=>rowPage(f.bucket,mkrow(),table,{}),{message:'OBS_SCOPE_RECORD_VALUES'});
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

for(const name of ['bomMasterControl','processAuthoringControl','routineFqcEnabled','processEditor:AB:LINE_1']){
  await test('registered state survives every supported root layout: '+name,async t=>{
    const {rowPage}=await harness(t),f=fixture(),raw=name==='routineFqcEnabled'?'1':JSON.stringify({category:'AB',line:'LINE_1',stages:{}});
    const ref=f.record(JSON.parse(raw)),inline={[name]:raw};
    const records={__processRecords:{version:1,values:{[name]:ref},legacySources:{[name]:ref}}};
    for(const state of [inline,records,{__processR2:f.record(inline)}]){
      const result=await rowPage(f.bucket,{id:'row',values:JSON.stringify(state)},'state_backups',{});
      assert(result.complete);assert.deepEqual(JSON.parse(result.page.row.values),state);
    }
  });
}

await test('scope denies near misses, malformed legacy IDs and hidden unknown history roots',async t=>{
  const {rowPage}=await harness(t),f=fixture(),ref=f.record({fixture:1});
  for(const key of ['unknownRoot','bomMasterControl2','ProcessAuthoringControl','routineFqcEnabledExtra','processEditor::A','processEditor:AB:',
    'processEditor:AB:A:B','processEditor:AB:../A','processEditor:AB:A\n','processEditor:AB:'+('x'.repeat(65))]){
    for(const [state,code] of [[{[key]:'{}'},'OBS_MODULE_SCOPE'],[{__processR2:f.record({[key]:'{}'})},'OBS_MODULE_SCOPE'],
      ...[['values','OBS_SCOPE_RECORD_VALUES'],['legacySources','OBS_SCOPE_LEGACY_SOURCES'],['allocations','OBS_SCOPE_ALLOCATIONS']]
        .map(([group,code])=>[{__processRecords:{version:1,values:{},[group]:{[key]:ref}}},code])]){
      await assert.rejects(()=>rowPage(f.bucket,{id:1,values:JSON.stringify(state)},'state_backups',{}),{message:code});
    }
  }
  for(const bad of [null,[],{__processRecords:{version:1,values:{},legacySources:false}}]){
    await assert.rejects(()=>rowPage(f.bucket,{id:1,values:JSON.stringify(bad)},'state_backups',{}),{message:'OBS_SCOPE_STATE_SHAPE'});
  }
  let wrapped={publishedProcess:'{}'};
  for(let i=0;i<5;i++)wrapped={__processR2:f.record(wrapped)};
  await assert.rejects(()=>rowPage(f.bucket,{id:1,values:JSON.stringify(wrapped)},'state_backups',{}),{message:'OBS_SCOPE_WRAPPER_DEPTH'});

});


await test('only registered content-addressed company photos enter range validation',async t=>{
  const {companyImage,admitPhoto}=await harness(t),raw=Buffer.from('GIF89a-check'),digest=sha(raw);
  const pin={key:'company-assets/objects/'+digest,type:'image/gif',etag:'pin',version:'1',size:raw.length,customMetadata:{sha256:digest}};
  const bucket={get:async(key,options)=>{
    assert.equal(options.onlyIf.etagMatches,pin.etag);
    return {...pin,key,body:new Response(raw).body};
  }};
  assert.equal((await admitPhoto(bucket,pin)).sha256,digest);
  for(const type of ['application/json','application/javascript','video/mp4','image/svg+xml']){
    assert.equal(companyImage({...pin,type}),false);
    await assert.rejects(()=>admitPhoto(bucket,{...pin,type}),{message:'OBS_MEMBER_LIMIT'});
  }
  for(const key of ['company-assets/objects/../'+digest,'delivery/media/'+digest,'company-assets/index.json'])assert.equal(companyImage({...pin,key}),false);
  await assert.rejects(()=>admitPhoto(bucket,{...pin,size:32*MiB+1}),{message:'OBS_MEMBER_LIMIT'});
  await assert.rejects(()=>admitPhoto(bucket,{...pin,key:'company-assets/objects/'+sha('changed')}),{message:'BACKUP_MEDIA_HASH'});
  await assert.rejects(()=>admitPhoto(bucket,{...pin,type:'image/jpeg'}),{message:'BACKUP_MEDIA_HASH'});
  await assert.rejects(()=>admitPhoto(bucket,{...pin,customMetadata:{privateSentinel:'never return this'}}),{message:'BACKUP_UNSUPPORTED_METADATA'});
});

await test('restore stream accounts for the header, all object bytes and footer at the 512 MiB boundary',async t=>{
  const {archivePrefix,openArchive,limits,end}=await harness(t);
  assert(archivePrefix(limits.header).length);
  assert.throws(()=>archivePrefix(limits.header+1),{message:'BACKUP_HEADER_CAPACITY'});
  const prefix=Buffer.concat([archivePrefix(2),Buffer.from('{}')]),footer=Buffer.from(end(2));
  const block=new Uint8Array(512*1024);
  for(const extra of [0,1]){
    const payload=limits.total-prefix.length-footer.length+extra;
    let emitted=-1;
    const stream=new ReadableStream({pull(c){
      if(emitted===-1){emitted=0;c.enqueue(prefix);return;}
      if(emitted===payload){c.enqueue(footer);c.close();return;}
      const length=Math.min(block.length,payload-emitted);emitted+=length;c.enqueue(block.subarray(0,length));
    }});
    const file=await openArchive(stream);
    for(let start=0;start<payload;start+=limits.object)await file.read(Math.min(limits.object,payload-start));
    if(extra){await assert.rejects(()=>file.finish(),{message:'BACKUP_CAPACITY'});await file.close();}
    else await file.finish();
  }
});

await test('values refusal classifies only the rejected projected group, including history and native slot planning',async t=>{
  const {rowPage}=await harness(t),f=fixture(),ref=f.record({fixture:'private-value-sentinel'});
  const mixed={'processEditor:非公開':ref,'private-business-id':ref,privateKey:ref};
  const manifest=values=>({__processRecords:{version:1,values}});
  async function refused(state,table,pending,flags){
    await assert.rejects(()=>rowPage(f.bucket,{id:1,values:JSON.stringify(state)},table,pending),e=>{
      assert.equal(e.message,'OBS_SCOPE_RECORD_VALUES');assert.deepEqual(e.flags,flags);return true;
    });
  }
  const all={conversion:false,editor:true,other:true,complete:true};
  await refused(manifest(mixed),'shared_state',{},all);
  for(const [name,flag] of [['processEditor:非公開','editor'],['opaque-synthetic-id','other']]){
    const flags={conversion:false,editor:false,other:false,complete:true,[flag]:true};
    await refused(manifest({privateKey:ref,[name]:ref}),'shared_state',{},flags);
  }
  await refused({__processR2:f.record(manifest(mixed))},'state_backups',{},all);
  await refused(manifest(mixed),'shared_state',{recordSlice:{index:0,rewrites:{}}},all);
  const values={'synthetic-unregistered':ref,privateKey:ref};
  for(let i=0;i<255;i++)values['processEditor:valid'+i]=ref;
  const slots={recordSlice:{index:0,rewrites:{}}};
  await refused(manifest(values),'shared_state',slots,{conversion:false,editor:false,other:true,complete:true});
  values['unseen-synthetic-id']=ref;
  await refused(manifest(values),'shared_state',slots,{conversion:false,editor:false,other:true,complete:false});
});

await test('legacy adoption requires original commitments, exact identity and secret-safe bytes in both groups',async t=>{
  const {rowPage}=await harness(t),f=fixture(),name='processEditor:合成 Bộ:LINE',category='合成 Bộ';
  const editor={category,line:'LINE',stages:{S:[{id:'op'}]}};
  function recovery(add={}){
    const recoveryValues={approvalVersions:'[]',[name]:JSON.stringify(editor),...add};
    const sourceHashes=Object.fromEntries(Object.keys(recoveryValues).sort().map(k=>[k,sha(recoveryValues[k])]));
    return {sourceRevision:3,sourceDigest:sha(JSON.stringify(sourceHashes)),sourceHashes,recoveryValues,preservedSavedDrafts:[]};
  }
  for(const g of ['values','legacySources']){
    const inspect=async(group,extra={})=>{
      const manifest={version:1,values:{},[g]:group,...extra};
      return rowPage(f.bucket,{id:1,values:JSON.stringify({__processRecords:manifest})},'state_backups',{});
    };
    const rec=recovery(),base={processAuthoringRecovery:f.record(rec),[name]:f.record(editor)};
    assert((await inspect(base)).complete);
    const later={...base,[name]:f.record({...editor,savedAt:'later'})};
    if(g==='values')assert((await inspect(later)).complete);
    else await assert.rejects(()=>inspect(later),{message:'BACKUP_EDITOR_PROVENANCE'});
    await assert.rejects(()=>inspect({[name]:base[name]}),{message:'BACKUP_EDITOR_PROVENANCE'});
    await assert.rejects(()=>inspect({...base,'processEditor:新增:LINE':base[name]}),{message:'BACKUP_EDITOR_PROVENANCE'});
    await assert.rejects(()=>inspect({...base,[name]:f.record({...editor,line:'OTHER'})}),e=>['BACKUP_EDITOR_IDENTITY','BACKUP_EDITOR_PROVENANCE'].includes(e.message));
    await assert.rejects(()=>inspect({...base,'processEditor:合成 bộ:LINE':base[name]}),{message:'BACKUP_EDITOR_COLLISION'});
    for(const key of ['processEditor:合成:constructor','processEditor:合成:LINE/1','processEditor:合成::LINE','processEditor:合成\u200b:LINE','processEditor:合成 e\u0301:LINE']){
      await assert.rejects(()=>inspect({...base,[key]:base[name]}),e=>/^OBS_SCOPE_|^BACKUP_EDITOR_/.test(e.message));
    }
    await assert.rejects(()=>inspect({...base,'processEditor:合成:apiKey':base[name]}),{message:'BACKUP_EDITOR_IDENTITY'});
    await assert.rejects(()=>inspect(base,{allocations:{[name]:base[name]}}),{message:'OBS_SCOPE_ALLOCATIONS'});
    for(const bad of [{...rec,sourceDigest:'0'.repeat(64)},{...rec,sourceHashes:{...rec.sourceHashes,[name]:'e'.repeat(64)}}]){
      await assert.rejects(()=>inspect({...base,processAuthoringRecovery:f.record(bad)}),{message:'BACKUP_RECOVERY_HASH'});
    }
    const protectedSource=recovery({publishedProcess:JSON.stringify({note:'business',passwordHash:'synthetic-secret'})});
    await assert.rejects(()=>inspect({...base,processAuthoringRecovery:f.record(protectedSource)}),{message:'BACKUP_AUTHORING_REDACTION'});
    await assert.rejects(()=>inspect({...base,processAuthoringRecovery:f.record({...rec,preservedSavedDrafts:[{}]})}),{message:'BACKUP_RECOVERY_LAYOUT'});
    await assert.rejects(()=>inspect({...base,processAuthoringRecovery:f.record(recovery({arbitraryFutureModule:'{}'}))}),{message:'BACKUP_RECOVERY_HASH'});
  }
});

await test('independent V2 restore rejects a false inner commitment in a correctly rehashed frame',async t=>{
  const {archivePrefix,openArchive,end,format,schema,columns,inspectArchive}=await harness(t);
  const raw=JSON.stringify({sourceRevision:1,sourceDigest:sha('{}'),sourceHashes:{approvalVersions:sha('[]')},
    recoveryValues:{approvalVersions:'[]'},preservedSavedDrafts:[]});
  const key='state-records/v1/'+sha(raw)+'.json',ref={key,sha256:sha(raw)};
  const tables=Object.fromEntries(Object.keys(columns).map(table=>[table,[]]));
  tables.shared_state.push({id:1,revision:2,values:JSON.stringify({__processRecords:{version:1,values:{processAuthoringRecovery:ref}}}),updated_at:'2025-01-01'});
  const header=Buffer.from(JSON.stringify({format,schema,site:{project:'appgprj_synthetic',origin:'https://source.invalid'},program:'a'.repeat(40),createdAt:'2025-01-01',
    tables,documents:{},media:[],frames:[{key,size:Buffer.byteLength(raw)}]}));
  const file=await openArchive(new Response(Buffer.concat([archivePrefix(header.length),header,Buffer.from(raw),Buffer.from(end(2))])).body);
  try{
    const validation=await inspectArchive(file,{project:'appgprj_target'});
    await assert.rejects(()=>validation.consume(),{message:'BACKUP_RECOVERY_HASH'});
  }finally{await file.close();}
});

await test('duplicate historical slot is refused before partitioning or projection',async t=>{
  const {rowPage}=await harness(t),f=fixture(),ref=JSON.stringify(f.record({}));
  const values='{"__processRecords":{"version":1,"values":{"processAuthoringRecovery":'+ref+',"processAuthoringRecovery":'+ref+'}}}';
  for(const pending of [{},{recordSlice:{index:0,rewrites:{}}}]){
    await assert.rejects(()=>rowPage(f.bucket,{id:1,values},'shared_state',pending),{message:'BACKUP_AUTHORING_AMBIGUOUS'});
  }
});
