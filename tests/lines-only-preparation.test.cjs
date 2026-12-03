const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {prepare, assertCurrent} = require('../scripts/prepare-lines-only-candidate.cjs');
const load = require('../scripts/ipqc-ab-import-harness.cjs')();
const {createSharedDraft, stableDraftJSON} = load('lib/shared-draft.ts');
const digest = value => createHash('sha256').update(stableDraftJSON(value)).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
const scopes = ['AB', 'C', 'PROCESS'];

function original() {
  const line = code => ({id:'existing-line-'+code, code, name:code, stages:[{id:'retained-stage-'+code, code:code+'-01', name:'原 '+code, extra:[1,2]}]});
  const active = {AB:{lines:[line('B'),line('A')], products:[], categoryGroups:[]},
    C:{lines:[line('C')], products:[], categoryGroups:[]}, PROCESS:{'C-01':[]}};
  const root = {active, versions:[], workflowScopes:{}, originalExtension:{preserved:true}};
  for (const scope of scopes) {
    const id = 'formal-'+scope;
    root.versions.push({id,scope,status:'approved',number:1,snapshot:plain(active[scope])});
    root.workflowScopes[scope] = createSharedDraft('master:'+scope, active[scope], id, 'old-'+scope);
  }
  for (let n=0;n<47;n++) {
    const owner = scopes[n % 3];
    root.workflowScopes[owner].saves.push({id:'archived-'+n,content:{retained:{n}},revision:n});
  }
  root.workflowScopes.AB.cases.push({id:'historical-linked-case',status:'withdrawn',before:{row:'old'},
    content:{row:'proposal'},linkedProcess:{scope:'PROCESS',baseVersionId:'formal-PROCESS'}});
  root.workflowScopes.C.receipts.past = {actorId:'old',result:{generation:'old-C',revision:0}};
  return plain(root);
}
function input(root = original()) {
  return {source:{revision:2369,root}, pins:{revision:2369,rootDigest:digest(root),
    versions:{AB:'formal-AB',C:'formal-C',PROCESS:'formal-PROCESS'}},outstandingOperations:[]};
}
function replaceApproved(root, scope, edit) {
  edit(root.active[scope]);
  root.versions.find(v => v.scope === scope && v.status === 'approved').snapshot = plain(root.active[scope]);
  const flow = root.workflowScopes[scope];
  flow.active.content = plain(root.active[scope]); flow.working = plain(root.active[scope]);
}

test('derived LINES approval adds exactly three members, no catalog owner, migration or source mutation',async()=>{
  const args = input(), old = JSON.stringify(args), result = await prepare(args), next = plain(result.root);
  assert.equal(next.linesDraftLayout,'lines-v1');delete next.linesDraftLayout;
  const lines = next.active.LINES; delete next.active.LINES;
  const version = next.versions.pop();
  assert.deepEqual(next,args.source.root);
  assert.deepEqual(lines,{AB:{lines:args.source.root.active.AB.lines},C:{lines:args.source.root.active.C.lines}});
  assert.deepEqual(lines,version.snapshot); assert.equal(version.status,'approved'); assert.equal(version.scope,'LINES');
  assert.deepEqual(version.sourceVersions,[{scope:'AB',versionId:'formal-AB'},{scope:'C',versionId:'formal-C'}]);
  assert.deepEqual(version.history,[]);assert.equal(version.creatorId,'');
  assert.equal(result.candidateDigest,digest(result.root));assert.equal(JSON.stringify(args),old);
  assert.equal(JSON.stringify((await prepare(args)).root),JSON.stringify(result.root));
  assert.equal(Object.values(next.workflowScopes).reduce((n,flow)=>n+flow.saves.length,0),47);
});

test('code-only historical identities keep the native deterministic row and stage selectors',async()=>{
  const old = original();
  replaceApproved(old,'AB',owner=>{delete owner.lines[0].id; delete owner.lines[0].stages[0].id;});
  const result = await prepare(input(old)), line = result.root.active.LINES.AB.lines[0];
  assert.equal(line.id,'lines:B');assert.equal(line.stages[0].id,'stage:B-01');
  assert.equal(Object.hasOwn(result.root.active.AB.lines[0],'id'),false);
  assert.equal(Object.hasOwn(result.root.workflowScopes.AB.active.content.lines[0].stages[0],'id'),false);
});

test('valid original without any persisted workflow needs exactly one matching approved snapshot',async()=>{
  const root = original(); delete root.workflowScopes;
  const plan = await prepare(input(root)); assert.equal(Object.hasOwn(plan.root,'workflowScopes'),false);
  root.versions.push({...plain(root.versions[0]),id:'ambiguous'});
  await assert.rejects(prepare(input(root)),/APPROVAL_PROOF/);
});

test('partial owners, wrong or unverified source, open work and damaged archives stay unresolved',async()=>{
  const cases = [
    [r=>{r.linesDraftLayout='lines-v1';},/ADOPTED/], [r=>{r.pageDraftLayout='page-v1';},/ADOPTED/],
    [r=>{r.page={};},/ADOPTED/], [r=>{r.legacyPageSources={AB:'formal-AB'};},/ADOPTED/],
    [r=>{r.active.LINES={};},/ADOPTED/], [r=>{r.versions.push({...r.versions[0],id:'partial',scope:'AB.catalog'});},/ADOPTED/],
    [r=>{r.workflowScopes['C.catalog']=plain(r.workflowScopes.C);},/ADOPTED/],
    [r=>{r.workflowScopes.PROCESS.baseId='previous';},/APPROVAL_PROOF/],
    [r=>{r.workflowScopes.AB.active.id='unknown';},/APPROVAL_PROOF/], [r=>{r.workflowScopes.C.active.content={};},/APPROVAL_PROOF/],
    [r=>{r.workflowScopes.C.working.private='unsaved';},/OPEN_LEGACY_WORK/],
    [r=>{r.workflowScopes.PROCESS.working.private='unsaved';},/OPEN_LEGACY_WORK/],
    [r=>{r.workflowScopes.AB.saved=r.workflowScopes.AB.saves[0];},/OPEN_LEGACY_WORK/],
    [r=>{r.workflowScopes.AB.cases[0].status='pending';},/OPEN_OR_UNKNOWN_LEGACY_HISTORY/],
    [r=>{r.workflowScopes.PROCESS.pendingId='orphan';},/OPEN_LEGACY_WORK/],
    [r=>{r.versions.push({...r.versions[0],id:'older-case',status:'pending-test'});},/OPEN_OR_UNKNOWN_LEGACY_VERSION/],
    [r=>{r.versions.push({...r.versions[2],id:'draft-owner',status:'draft'});},/OPEN_OR_UNKNOWN_LEGACY_VERSION/],
    [r=>{r.versions.push({...r.versions[0],id:'new-status',status:'unknown'});},/OPEN_OR_UNKNOWN_LEGACY_VERSION/],
    [r=>{r.workflowScopes.AB.cases[0].status='unknown';},/OPEN_OR_UNKNOWN_LEGACY_HISTORY/],
    [r=>{r.workflowScopes.AB.saves[0].content={__immutableBody:{}};},/NOT_HYDRATED/],
    [r=>{r.workflowScopes.AB.saves.push(r.workflowScopes.AB.saves[0]);},/AMBIGUOUS_ORIGINAL_ID/],
    [r=>{r.versions.push({...r.versions[0],id:r.versions[1].id,status:'superseded'});},/BASELINE_CONFLICT|AMBIGUOUS_ORIGINAL_ID/],
    [r=>replaceApproved(r,'AB',owner=>{owner.lines[0].code='X';}),/PARTITION_MISMATCH/],
    [r=>replaceApproved(r,'AB',owner=>{owner.lines.pop();}),/PARTITION_MISMATCH/],
    [r=>replaceApproved(r,'AB',owner=>{delete owner.lines[0].id; owner.lines[1].id='lines:B';}),/IDENTITY_INVALID/],
    [r=>replaceApproved(r,'C',owner=>{const stages=owner.lines[0].stages;delete stages[0].id;
      stages.push({id:'stage:C-01',code:'C-02',name:'collision'});}),/IDENTITY_INVALID/],
  ];
  for (const [change,error] of cases) {
    const root = original(); change(root); const raw = JSON.stringify(root);
    await assert.rejects(prepare(input(root)),error); assert.equal(JSON.stringify(root),raw);
  }
});

test('independent pins, original receipts and before/after logical revision guards',async()=>{
  const args = input(), plan = await prepare(args);
  assertCurrent(plan,args.source,'before-install');
  assertCurrent(plan,{revision:2370,root:plan.root},'before-rollback');
  assert.throws(()=>assertCurrent(plan,{revision:2369,root:plan.root},'before-install'),/SOURCE_CHANGED/);
  assert.throws(()=>assertCurrent(plan,{revision:2371,root:plan.root},'before-rollback'),/SOURCE_CHANGED/);
  const changed = plain(plan.root); changed.originalExtension.after='later';
  assert.throws(()=>assertCurrent(plan,{revision:2370,root:changed},'before-rollback'),/SOURCE_CHANGED/);
  args.pins.versions.PROCESS='old'; await assert.rejects(prepare(args),/SOURCE_CHANGED/);
  const stale = input(); stale.source.root.originalExtension.now=true;
  await assert.rejects(prepare(stale),/SOURCE_CHANGED/);
  const changedPlan = plain(plan); changedPlan.root.active.C.lines[0].name='tampered';
  assert.throws(()=>assertCurrent(changedPlan,args.source,'before-install'),/CANDIDATE_CHANGED/);
  const collision = original(); collision.workflowScopes.C.saves[0].id=plan.root.versions.at(-1).id;
  await assert.rejects(prepare(input(collision)),/BASELINE_ID_COLLISION/);
  const settings = input(); settings.outstandingOperations=[{operationId:'unresolved'}];
  await assert.rejects(prepare(settings),/REQUIRE_RECONCILIATION/);
});


test('offline stdin entry emits a valid plan and rejects stale pins without returning private input',()=>{
  const script = require.resolve('../scripts/prepare-lines-only-candidate.cjs');
  const args = input();
  const invoke = () => spawnSync(process.execPath,[script],{input:JSON.stringify(args),encoding:'utf8'});
  const ok = invoke(); assert.equal(ok.status,0,ok.stderr); assert.equal(ok.stderr,'');
  const serialized = JSON.parse(ok.stdout); assert.equal(serialized.candidateDigest,digest(serialized.root));
  args.source.root.originalExtension.secret='synthetic-unreported';
  const stale = invoke(); assert.equal(stale.status,1); assert.equal(stale.stdout,'');
  assert.equal(stale.stderr.trim(),'MASTER_PAGE_SOURCE_CHANGED');
});
