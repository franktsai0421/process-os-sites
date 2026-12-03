const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {prepare} = require('../scripts/prepare-master-page-candidate.cjs');
const fixture = require('../scripts/test-master-page-runtime.cjs');

function legacy(f) {
  const root = structuredClone(f.root);
  delete root.pageDraftLayout;
  for(const key of ['AB.catalog','C.catalog','LINES']) delete root.active[key];
  root.versions = root.versions.filter(v => ['AB','C','PROCESS'].includes(v.scope));
  root.workflowScopes.PROCESS = f.load('lib/shared-draft.ts').createSharedDraft('master:PROCESS',root.active.PROCESS,'approved-PROCESS','original-generation');
  root.workflowScopes.PROCESS.working['A-1'][0].name = 'PRIVATE PROCESS EDIT';
  return structuredClone(root);
}
function input(f,root) {
  return {source:{revision:10,root},pins:{revision:10,rootDigest:createHash('sha256')
    .update(f.load('lib/shared-draft.ts').stableDraftJSON(root)).digest('hex'),
    versions:{AB:'approved-AB',C:'approved-C',PROCESS:'approved-PROCESS'}},outstandingOperations:[]};
}
test('preparation requires verified complete sources and a resolved old writer',async t=>{
  const f=await fixture();t.after(()=>f.close());
  for(const [change,error] of [
    [r=>{r.workflowScopes.AB.working.lines[0].name='unsubmitted';},'LEGACY_WORKING'],
    [r=>{r.workflowScopes.C.saved={id:'existing-save'};},'LEGACY_SAVED'],
    [r=>{r.workflowScopes.AB.pendingId='old';r.workflowScopes.AB.cases.push({id:'old',status:'pending',linkedProcess:{}});},'OPEN_REVIEW'],
    [r=>{r.versions.push({...r.versions[0],id:'old-draft',status:'draft'});},'OPEN_LEGACY_VERSION'],
    [r=>{r.versions.push({...r.versions[0],id:'old-review',status:'pending-test'});},'OPEN_LEGACY_VERSION'],
    [r=>{r.versions[0].snapshot={__immutableBody:{}};},'NOT_HYDRATED'],
    [r=>{r.workflowScopes.AB.active.id='other';},'ORIGINAL_APPROVAL'],
    [r=>{r.versions.push({...r.versions[0],id:'second'});delete r.workflowScopes.AB;},'ORIGINAL_APPROVAL'],
    [r=>{r.active.LINES={};},'UNRECOGNIZED'],
    [r=>{r.pageDraftLayout='page-v1';},'UNRECOGNIZED']
  ]){
    const root=legacy(f);change(root);const before=JSON.stringify(root);
    await assert.rejects(prepare(input(f,root)),new RegExp(error));assert.equal(JSON.stringify(root),before);
  }
  const pinned=input(f,legacy(f));pinned.source.root.extra='changed';
  await assert.rejects(prepare(pinned),/SOURCE_CHANGED/);
  await assert.rejects(prepare({...pinned,outstandingOperations:[{operationId:'unknown'}]}),/RECEIPTS_REQUIRE/);
});
for(const records of [false,true]) test('old owner and independent PROCESS survive adoption and LINES approval, '+(records?'records':'inline'),async t=>{
  const f=await fixture(records);t.after(()=>f.close());
  const before=legacy(f),version=before.versions.find(v=>v.scope==='AB');
  // Exercise both archive lineages after their compatibility mirrors advance.
  delete before.workflowScopes.C;
  before.versions.push({...structuredClone(version),id:'previous-version',status:'superseded'});
  const oldSave={id:'archived-save',revision:1,actor:{id:'writer',name:'Writer'},at:'2026-10-29T00:00:00Z',content:structuredClone(before.active.AB)};
  oldSave.content.lines[0].name='Archived only';before.workflowScopes.AB.saves.push(oldSave);
  const prepared=await prepare(input(f,before));
  assert.deepEqual(JSON.parse(JSON.stringify(prepared.root.versions.slice(0,before.versions.length))),before.versions);
  assert.deepEqual(JSON.parse(JSON.stringify(prepared.root.workflowScopes)),before.workflowScopes);
  assert.equal(before.pageDraftLayout,undefined);
  await f.install({...f.values,masterDataControl:JSON.stringify(prepared.root)});
  let c=await f.begin('LINES');
  const path=['AB','lines',{id:'line-A'},'name'];
  const cPath=['C','lines',{id:'line-C'},'name'];
  let r=await f.send('LINES',{command:f.save(c,[{patches:[{op:'set',path,value:'New A'},{op:'set',path:cPath,value:'New C'}],
    guards:[{path,value:'A'},{path:cPath,value:'C'}]}])});
  assert.equal(r.status,200);c=r.body.control;
  for(const action of ['submit','approve']){
    r=await f.send('LINES',{command:f.command(c,action,{reason:'Verify archive',expectedRevision:c.workflow.revision,...(action==='submit'?{savedId:c.workflow.saved.id}:{caseId:c.workflow.pendingId})})},action==='approve'?'reviewer':'writer');
    assert.equal(r.status,200);c=r.body.control;
  }
  const after=await f.readRoot();
  const originalC=await f.legacy.GET(new Request(f.base+'/api/master/workflow?scope=C&legacyVersionId=approved-C',{headers:{cookie:f.cookies.writer}}));
  assert.equal(originalC.status,200);
  assert.deepEqual((await originalC.json()).legacyVersion.snapshot,before.active.C);
  assert.deepEqual(after.workflowScopes.PROCESS,before.workflowScopes.PROCESS);
  assert.deepEqual(after.workflowScopes.AB,before.workflowScopes.AB);
  assert.deepEqual(after.versions.filter(v=>['AB','C','PROCESS'].includes(v.scope)),before.versions);
  for(const [query,key] of [['operationId='+f.legacyId,'receipt'],['legacyVersionId=previous-version','legacyVersion']]){
    const res=await f.legacy.GET(new Request(f.base+'/api/master/workflow?scope=AB&'+query,{headers:{cookie:f.cookies.writer}}));
    const payload=await res.json();assert.equal(res.status,200,JSON.stringify(payload));assert.ok(payload[key]);
  }
});
for(const records of [false,true]) test('entry resolves C and PROCESS from originals, '+(records?'records':'inline'),async t=>{
  const f=await fixture(records);t.after(()=>f.close());const api=f.load('app/api/process-bootstrap/route.ts');
  const get=()=>api.GET(new Request(f.base+'/api/process-bootstrap?view=data&dataTab=line-admin',{headers:{cookie:f.cookies.writer}}));
  const root=structuredClone(f.root);root.workflowScopes.PROCESS=legacy(f).workflowScopes.PROCESS;
  root.active.C.lines=[{code:'WRONG',stages:[]}];
  const install=()=>f.install({...f.values,masterDataControl:JSON.stringify(root)});
  await install();const response=await get();assert.equal(response.status,200);
  const body=await response.json();assert.deepEqual(body.catalog.routing.lines.map(l=>l.code),['A','C']);
  assert.equal(JSON.parse(body.values.masterDataControl).pageDraftLayout,'page-v1');
  assert.ok(!JSON.stringify(body).includes('PRIVATE PROCESS EDIT'));
  root.workflowScopes.PROCESS.active.id='unverified';
  await install();assert.equal((await get()).status,503);
  root.workflowScopes.PROCESS.active.id='approved-PROCESS';
  root.versions.push({...root.versions[0],id:'approved-LINES',status:'draft'});
  await install();assert.equal((await get()).status,503);
});
