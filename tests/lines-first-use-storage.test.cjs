const assert=require('node:assert/strict');
const test=require('node:test');
const {createHash,randomUUID}=require('node:crypto');
const load=require('../scripts/ipqc-ab-import-harness.cjs')();
const {prepareCurrentLinesFirstUse,encodeRecordValues}=load('lib/state-records.ts');
const {currentLinesFirstUse}=load('lib/master-current-lines.ts');
const {createSharedDraft}=load('lib/shared-draft.ts');
const {beginBasis,recordBegin}=load('lib/workflow-begin.ts');
const {projectSharedVersion}=load('lib/versioned-shared-workflow.ts');
const originalOwners=['AB','C','PROCESS'];
const plain=value=>JSON.parse(JSON.stringify(value));
const master='masterDataControl';

function sample(){
 const line=code=>({code,id:'line-'+code,name:code,stages:Array.from({length:{A:6,B:5,C:11}[code]},(_,i)=>({
   code:code+'-'+i,name:code+' stage '+i,id:'stage-'+code+'-'+i}))});
 const catalog=codes=>({lines:codes.map(line),products:[],categoryGroups:[],existingAttachment:{assetId:'synthetic-managed-asset'}});
 const active={AB:catalog(['A','B']),C:catalog(['C']),PROCESS:{'C-1':[]}};
 const master={active,versions:[],workflowScopes:{},extension:{old:true}};
 for(const owner of originalOwners){
  const id='base-'+owner,flow=createSharedDraft('master:'+owner,active[owner],id,owner);
  master.versions.push({scope:owner,id,status:'approved',snapshot:active[owner]});
  for(let i=0;i<(owner==='PROCESS'?15:16);i++)flow.saves.push({id:'s-'+owner+i,content:{historical:i,owner,attachment:{assetId:'archive-only'}}});
  const earlier=flow.saves[0].content;
  flow.cases.push({id:'x-'+owner,status:'returned',before:earlier,content:earlier,linkedProcess:{before:earlier,content:earlier}});
  master.versions.push({id:'retired-'+owner,scope:owner,status:'superseded',snapshot:earlier});
  const pinned=master.versions.find(v=>v.id===id),at='2026-11-01T00:00:00Z';
  Object.assign(pinned,{creatorId:'author',baseVersionId:'retired-'+owner,createdAt:at});
  flow.cases.push({id,status:'approved',savedId:flow.saves[0].id,
    actor:{id:'author',name:'Author'},at,baseId:pinned.baseVersionId,before:earlier,content:active[owner],
    result:{actor:{id:'reviewer',name:'Reviewer'},at:'2026-11-02T00:00:00Z'}});
  master.workflowScopes[owner]=flow;
 }
 // A live catalog case changes only catalog fields. Its aliases must be compared
 // with one another without reading the 47 old saved bodies or closed cases.
 const f=master.workflowScopes.C;
 const changed={...plain(f.working),existingAttachment:{assetId:'synthetic-new-product-image'}};
 const liveSave={id:'C-live-save',content:changed},review={id:'C-pending',baseId:f.baseId,savedId:liveSave.id,
  status:'pending',before:plain(f.active.content),content:changed};
 f.working=changed;f.saved=liveSave;f.saves.push(liveSave);f.pendingId=review.id;f.cases.push(review);
 master.versions.push({scope:'C',id:review.id,status:'pending',baseVersionId:f.baseId,snapshot:changed});
 return master;
}

async function fixture(records,root=sample()){
 const objects=new Map(),gets=[],puts=[];
 const bucket={
  async get(key){gets.push(key);const raw=objects.get(key);return raw===undefined?null:{size:Buffer.byteLength(raw),text:async()=>raw};},
  async put(key,body,options){puts.push({key,options});if(!options?.onlyIf||!objects.has(key))objects.set(key,body);},
 };
 const values={platformUsers:'[]',maintenanceMode:'0',[master]:JSON.stringify(root),unrelatedControl:'{"unrelated":"object"}'};
 const row={revision:2369,values:records?await encodeRecordValues(bucket,values):JSON.stringify(values)};
 const stored=JSON.parse(row.values),readRoot=stored=>records?JSON.parse(objects.get(stored.__processRecords.values[master].key)):JSON.parse(stored[master]);
 gets.length=0;puts.length=0;
 return {objects,bucket,gets,puts,row,stored,readRoot,source:readRoot(stored)};
}
function derive(prepared){
 const current=prepared.state.recordStorage?.models.get(master)||JSON.parse(prepared.state.values[master]);
 const next=currentLinesFirstUse(current),baseline=next.versions.at(-1);
 const control={activeVersionId:baseline.id,versions:[plain(baseline)]};
 const begin={operationId:randomUUID(),basis:beginBasis(control)};
 control.workflow=createSharedDraft('master:LINES',baseline.snapshot,baseline.id,randomUUID());
 projectSharedVersion(control,{id:'author',name:'Author'},'2026-12-03T00:00:00Z');
 recordBegin(control,begin,'author',false);
 next.workflowScopes={...next.workflowScopes,LINES:control.workflow};
 next.versions=[...next.versions.filter(v=>v.scope!=='LINES'),...control.versions.map(v=>({...v,scope:'LINES'}))];
 return next;
}
const failure=e=>e.code==='MASTER_PAGE_CUTOVER_REQUIRED';
function before(root){
 const copy=plain(root);delete copy.linesDraftLayout;delete copy.active.LINES;delete copy.workflowScopes.LINES;
 copy.versions=copy.versions.filter(v=>v.scope!=='LINES');return copy;
}
for(const records of [false,true]){
 test((records?'records':'inline')+' first-use preserves exact original slots, live catalog review and unrelated state',async()=>{
  const f=await fixture(records),protectedKeys=new Set();
  if(records){
   protectedKeys.add(f.stored.__processRecords.values.unrelatedControl.key);
   for(const owner of originalOwners){
    const flow=f.source.workflowScopes[owner];
    for(const save of flow.saves.filter(s=>s.id!=='C-live-save'))protectedKeys.add(save.content.__immutableBody.key);
    protectedKeys.add(flow.cases[0].linkedProcess.before.__immutableBody.key);
   }
  }
  const prep=await prepareCurrentLinesFirstUse(f.bucket,f.row),next=derive(prep);
  assert.equal(f.puts.length,0);assert.equal(prep.expectedStoredValues,f.row.values);
  const encoded=JSON.parse(await prep.encode(next)),output=f.readRoot(encoded);
  assert.deepEqual(before(output),f.source);
  if(records){
   const separate=plain(encoded);separate.__processRecords.values[master]=f.stored.__processRecords.values[master];
   assert.deepEqual(separate,f.stored);
   assert.equal(f.puts.length,2);
   assert.ok(f.puts.every(p=>p.options.onlyIf.etagDoesNotMatch==='*'));
   assert.ok(f.gets.every(key=>!protectedKeys.has(key)));
  }else assert.equal(encoded.unrelatedControl,f.stored.unrelatedControl);
  assert.equal(output.workflowScopes.LINES.generation,next.workflowScopes.LINES.generation);
  await assert.rejects(prep.encode(next),failure);
 });
}
test('conflicting native receipt or historical mutation refuses before any candidate object is installed',async()=>{
 for(const change of [r=>{r.workflowScopes.AB.saves[0].content={clear:true};},r=>{r.workflowScopes.LINES.tombstones=['fake'];},
  r=>{Object.values(r.workflowScopes.LINES.receipts)[0].actorId='another';}]){
  const f=await fixture(true),prep=await prepareCurrentLinesFirstUse(f.bucket,f.row),next=derive(prep);
  change(next);
  await assert.rejects(prep.encode(next),failure);assert.equal(f.puts.length,0);
 }
});
test('corrupt current immutable body and corrupt pre-existing candidate key refuse without overwrite',async()=>{
 const f=await fixture(true),key=f.source.active.AB.__immutableBody.key;
 const correct=f.objects.get(key);f.objects.set(key,'{}');
 await assert.rejects(prepareCurrentLinesFirstUse(f.bucket,f.row),failure);
 f.objects.set(key,correct);
 const prep=await prepareCurrentLinesFirstUse(f.bucket,f.row),next=derive(prep);
 const digest=createHash('sha256').update(JSON.stringify(next.active.LINES)).digest('hex');
 const target=key.replace(/[0-9a-f]{64}\.json$/,digest+'.json');
 f.objects.set(target,'previously corrupt object');
 await assert.rejects(prep.encode(next),failure);assert.equal(f.puts.length,0);
 assert.equal(f.objects.get(target),'previously corrupt object');
});
test('unclassifiable storage cannot create a virtual owner; recognized partial layouts are refused',async()=>{
 const f=await fixture(false);
 for(const values of [JSON.stringify({__processChunks:[]}),JSON.stringify({__processR2:'existing'}),' '.repeat(4*1024**2+1)]){
  assert.equal(await prepareCurrentLinesFirstUse(f.bucket,{...f.row,values}),null);assert.equal(f.gets.length,0);
 }
 const partial=sample();partial.linesDraftLayout='lines-v1';
 const rejected=await fixture(true,partial);
 await assert.rejects(prepareCurrentLinesFirstUse(rejected.bucket,rejected.row),failure);assert.equal(rejected.puts.length,0);
});

test('current reviewed case with a conflicting archived content handle fails without opening it',async()=>{
 const root=sample(),flow=root.workflowScopes.C;
 flow.cases.find(c=>c.id===flow.active.id).content=flow.saves[3].content;
 const f=await fixture(true,root),archive=f.source.workflowScopes.C.saves[3].content.__immutableBody.key;
 await assert.rejects(prepareCurrentLinesFirstUse(f.bucket,f.row),failure);
 assert.equal(f.gets.includes(archive),false);assert.equal(f.puts.length,0);
});
