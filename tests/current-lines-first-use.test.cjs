const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('../scripts/ipqc-ab-import-harness.cjs')();
const {currentLinesFirstUse} = load('lib/master-current-lines.ts');
const {createSharedDraft} = load('lib/shared-draft.ts');
const {normalizeMasterSnapshot} = load('lib/master-snapshot.ts');
const {createMasterPageApprovedHistory,legacyMasterPageId} = load('lib/master-page-approved-history.ts');
const plain = value => JSON.parse(JSON.stringify(value));
const evidence = [{action:'approve',actorId:'reviewer',actorName:'Reviewer',at:'2026-10-01T00:00:00Z'}];
function original() {
  const catalog = codes => {
    const lines = codes.map(code => ({id:'line-'+code,code,name:code,stages:Array.from({length:{A:6,B:5,C:11}[code]},(_,i)=>({
      ...(i % 2 ? {} : {id:code+'-id-'+i}),code:code+'-S'+i,name:'線 '+code+' '+i,extra:{kept:true},
    }))}));
    return {lines,products:codes.map(line=>({code:line+'1',name:'原件',line,category:'G',stages:[line+'-S0'],routeMode:'group'})),
      categoryGroups:codes.map(line=>({line,name:'G',defaultStages:[line+'-S0']})),unowned:{retained:true}};
  };
  const active={AB:catalog(['A','B']),C:catalog(['C']),PROCESS:{'A-S0':[{id:'template-0',presetKey:'machine-assembly'}]}};
  const versions=[],workflowScopes={};
  const dormant={__immutableBody:{key:'synthetic-archive',sha256:'0'.repeat(64)}};
  for(const [owner,snapshot] of Object.entries(active)) {
    const id='original-'+owner;
    versions.push({id,scope:owner,status:'approved',number:2,snapshot:structuredClone(snapshot),revision:1,
      creatorId:'maker',creatorName:'Maker',createdAt:'',updatedAt:'',history:evidence});
    versions.push({id:owner+'-retired',scope:owner,status:'superseded',number:1,snapshot:dormant,
      revision:1,creatorId:'maker',creatorName:'Maker',createdAt:'',updatedAt:'',history:evidence});
    const flow=createSharedDraft('master:'+owner,snapshot,id,'generation-'+owner);
    workflowScopes[owner]=flow;
    for(let i=0;i<(owner==='PROCESS'?15:16);i++)flow.saves.push({id:'archived-'+owner+'-'+i,content:dormant});
    flow.cases.push({id:'closed-'+owner,status:'returned',before:dormant,content:dormant});
    flow.receipts.past={result:{operationId:'past',savedId:flow.saves[0].id,caseId:null}};
  }
  return {active,versions,workflowScopes,retainedExtension:{original:true}};
}
const reject = fn => assert.throws(fn,e=>e.code==='MASTER_PAGE_CUTOVER_REQUIRED'&&e.status===409);
function sync(root,scope) {
  const body=root.active[scope], flow=root.workflowScopes[scope];
  root.versions.find(v=>v.id===flow.active.id).snapshot=structuredClone(body);
  flow.active.content=structuredClone(body);
  flow.working=structuredClone(body);
}
function openCatalog(root,status='pending') {
  const flow=root.workflowScopes.AB;
  flow.working.products[0].name='Independent original catalog edit';
  flow.saved={id:'current-save',revision:1,content:structuredClone(flow.working)};
  flow.saves.push(structuredClone(flow.saved));
  const row={id:'shared-'+flow.generation,scope:'AB',status:'draft',baseVersionId:flow.baseId,
    revision:flow.revision,snapshot:structuredClone(flow.working)};
  if(status==='pending'){
    flow.pendingId='pending-ab';
    flow.cases.push({id:flow.pendingId,status,savedId:flow.saved.id,baseId:flow.baseId,
      before:structuredClone(flow.active.content),content:structuredClone(flow.saved.content)});
    row.id=flow.pendingId;
    row.status=status;
  }
  root.versions.push(row);
}

test('current approvals derive one stable formal baseline; 47 saves and all old bodies/owners keep identity',()=>{
  const root=original(), initial=JSON.stringify(root), next=currentLinesFirstUse(root), baseline=next.versions.at(-1);
  assert.equal(JSON.stringify(root),initial); assert.equal(next.linesDraftLayout,'lines-v1');
  assert.deepEqual(Object.keys(next.active.LINES),['AB','C']);
  assert.deepEqual(plain([...next.active.LINES.AB.lines,...next.active.LINES.C.lines].map(l=>[l.code,l.stages.length])),[['A',6],['B',5],['C',11]]);
  assert.equal(baseline.snapshot.C.lines[0].stages[0].id,'C-id-0');
  assert.equal(baseline.snapshot.C.lines[0].stages[1].id,'stage:C-S1');
  assert.equal(baseline.linesHistoryMode,'current-only');assert.match(baseline.id,/^page-baseline:LINES:[a-f0-9]{64}$/);
  assert.deepEqual(plain(baseline.history),[]);assert.equal(baseline.creatorId,'');assert.equal(baseline.createdAt,'');
  assert.deepEqual(plain(baseline.sourceVersions),[{scope:'AB',versionId:'original-AB'},{scope:'C',versionId:'original-C'}]);
  assert.equal(next.workflowScopes,root.workflowScopes);assert.equal(next.retainedExtension,root.retainedExtension);
  assert.equal(Object.values(next.workflowScopes).reduce((n,f)=>n+f.saves.length,0),47);
  for(const scope of Object.keys(root.active))assert.equal(next.active[scope],root.active[scope]);
  root.versions.forEach((v,i)=>assert.equal(next.versions[i],v));
  next.active.LINES.AB.lines[0].stages[1].extra.kept=false;
  assert.equal(root.active.AB.lines[0].stages[1].extra.kept,true);
  assert.equal(baseline.snapshot.AB.lines[0].stages[1].extra.kept,true);
  assert.equal(currentLinesFirstUse(JSON.parse(initial)).versions.at(-1).id,baseline.id);
  root.active.C.lines[0].stages[1].name+='!'; sync(root,'C');
  assert.notEqual(currentLinesFirstUse(root).versions.at(-1).id,baseline.id);
});

test('absent original workflows and exact legacy Begin normalization both prove current originals',()=>{
  const root=original();delete root.workflowScopes;
  assert.equal(currentLinesFirstUse(root).versions.length,7);
  root.versions.push({...root.versions[0],id:'other-approved'});
  reject(()=>currentLinesFirstUse(root));
  const native=original();
  for(const [scope,flow] of Object.entries(native.workflowScopes)){
    flow.active.content=normalizeMasterSnapshot(native.active[scope],scope);
    flow.working=structuredClone(flow.active.content);
  }
  assert.equal(currentLinesFirstUse(native).versions.length,7);
  native.workflowScopes.PROCESS.active.content['A-S0'][0].equipment.push({id:'non-native'});
  reject(()=>currentLinesFirstUse(native));
});

test('an existing current review must agree with its original approved version, reviewer stamp and exact fixed case body',()=>{
  const root=original(), version=root.versions[0], flow=root.workflowScopes.AB;
  const at='2026-10-01T00:00:00Z';
  version.createdAt=at;version.baseVersionId='AB-retired';
  flow.cases.push({id:version.id,baseId:version.baseVersionId,status:'approved',actor:{id:version.creatorId,name:'Maker'},
    savedId:flow.saves[0].id,at,result:{actor:{id:'reviewer',name:'Reviewer'},at},
    before:flow.saves[0].content,content:structuredClone(version.snapshot)});
  assert.equal(currentLinesFirstUse(root).versions.length,7);
  const review=flow.cases.at(-1);
  review.content.lines[0].name='contradictory case body';
  reject(()=>currentLinesFirstUse(root));
  review.content=version.snapshot;review.result.actor.id='';
  reject(()=>currentLinesFirstUse(root));
});

test('closed archive payloads may be opaque; their contents are never enumerated',()=>{
  const root=original();
  const opaque=new Proxy({__immutableBody:{fake:'opaque'}},{ownKeys(){throw Error('archive scanned');}});
  for(const flow of Object.values(root.workflowScopes)){
    for(const s of flow.saves)s.content=opaque;
    for(const c of flow.cases)c.before=c.content=opaque;
  }
  for(const v of root.versions)if(v.status==='superseded')v.snapshot=opaque;
  currentLinesFirstUse(root);
});

test('catalog-only current working, saved or pending stays with the original writer; open topology and linked reviews block',()=>{
  for(const status of ['draft','pending']){
    const root=original();openCatalog(root,status);
    assert.equal(currentLinesFirstUse(root).workflowScopes.AB,root.workflowScopes.AB);
  }
  const tests=[
    r=>{r.workflowScopes.AB.working.lines[1].stages[0].name='changed';},
    r=>{r.workflowScopes.C.cases[0].status='pending';},
    r=>{r.workflowScopes.AB.cases.at(-1).linkedProcess={scope:'PROCESS'};},
    r=>{r.workflowScopes.AB.cases.at(-1).before.lines[0].name='wrong';},
    r=>{r.workflowScopes.AB.saved.content={__immutableBody:{}};},
    r=>{r.versions.at(-1).snapshot={__immutableBody:{}};},
    r=>{r.workflowScopes.PROCESS.working['A-S0'][0].name='open';},
    r=>{r.versions.push({...r.versions[0],id:'older-open-AB',status:'pending-test'});},
  ];
  for(const change of tests){const r=original();openCatalog(r);change(r);reject(()=>currentLinesFirstUse(r));}
});

test('ambiguous storage owners, pointers, IDs, topology, and routes refuse without mutating',()=>{
  const tests=[
    r=>{r.pageDraftLayout='unknown';},r=>{r.page={};},r=>{r.active.LINES={};},
    r=>{r.workflowScopes['AB.lines']={};},r=>{r.versions[1].scope='other';},
    r=>{r.workflowScopes.C.cases[0].id='original-C';},r=>{r.workflowScopes.C.active.id='original-AB';},r=>{r.workflowScopes.PROCESS.scope='master:AB';},
    r=>{r.versions[2].snapshot.lines[0].name='mismatch';},
    r=>{r.versions[1].id=r.versions[0].id;},
    r=>{r.active.AB.lines[0].stages.pop();sync(r,'AB');},
    r=>{r.active.AB.lines[1].stages.pop();sync(r,'AB');},
    r=>{r.active.C.lines[0].stages.pop();sync(r,'C');},
    r=>{r.active.C.lines[0].stages[0].code='A-S0';sync(r,'C');},
    r=>{r.active.C.lines[0].stages[0].id='';sync(r,'C');},
    r=>{r.active.C.lines[0].stages[0].id='stage:C-S1';sync(r,'C');},
    r=>{r.active.AB.products[0].stages=['C-S0'];sync(r,'AB');},
    r=>{r.active.C.categoryGroups[0].defaultStages=['A-S0'];sync(r,'C');},
    r=>{r.active.AB.products[0].stages=['A-S1'];sync(r,'AB');},
    r=>{r.active.PROCESS.orphan=[];sync(r,'PROCESS');},
    r=>{r.active.PROCESS={'__immutableBody':{key:'not-open'}};sync(r,'PROCESS');},
    r=>{r.active.C.lines[0].extra={nested:{__liveContent:{}}};sync(r,'C');},
    r=>{r.workflowScopes.C.receipts.invalid={};},
  ];
  for(const change of tests){
    const r=original();change(r);const before=JSON.stringify(r);
    reject(()=>currentLinesFirstUse(r));assert.equal(JSON.stringify(r),before);
  }
});

test('derived id cannot shadow any original version, case, save or operation',()=>{
  const r=original(), id=currentLinesFirstUse(r).versions.at(-1).id;
  for(const change of [
    o=>o.versions[1].id=id,
    o=>o.workflowScopes.AB.saves[0].id=id,
    o=>o.workflowScopes.C.cases[0].id=id,
    o=>o.workflowScopes.PROCESS.receipts[id]={result:{operationId:id}},
    o=>o.workflowScopes.PROCESS.receipts.past.result.caseId=id,
  ]) {const clone=structuredClone(r);change(clone);reject(()=>currentLinesFirstUse(clone));}
});

test('current-only LINES history excludes original AB/C approvals, while later independent LINES approval remains readable',async()=>{
  const root=currentLinesFirstUse(original()),baseline=root.versions.at(-1);
  const api=createMasterPageApprovedHistory('LINES',()=>root);
  assert.equal(api.metadata().length,0);
  const alias=legacyMasterPageId('LINES','AB','original-AB');
  assert.equal(await api.version(alias),null);
  root.workflowScopes.LINES=createSharedDraft('master:LINES',baseline.snapshot,baseline.id,'new-flow');
  assert.equal(api.metadata().length,0);
  baseline.status='superseded';
  const later={...root.versions[0],id:'later-review',scope:'LINES',snapshot:root.active.LINES,
    baseVersionId:baseline.id,createdAt:'2026-12-03T00:00:00Z'};
  root.versions.push(later,{...later,id:'event-without-case'});
  root.workflowScopes.LINES.cases.push({id:later.id,status:'approved',savedId:'fixed-lines-save',baseId:baseline.id,
    at:later.createdAt,actor:{id:later.creatorId,name:'Maker'},result:{actor:{id:'independent',name:'Reviewer'},at:later.createdAt},
    before:baseline.snapshot,content:root.active.LINES});
  root.workflowScopes.LINES.active.id='later-review';
  assert.deepEqual(plain(api.metadata().map(v=>v.id)),['later-review']);
  assert.equal((await api.version('later-review')).approvalEvidence.kind,'approved-case');
  assert.equal(await api.version('event-without-case'),null);
  for(const tamper of [
    b=>{b.sourceTopologyDigest='1'.repeat(64);},b=>{b.linesHistoryMode='unknown';},
    b=>{delete b.linesHistoryMode;},b=>{b.legacyTopologyHistory={};},b=>{b.sourceVersions[0].versionId='missing';},
  ]) {
    const r=plain(root);tamper(r.versions.find(v=>v.id===baseline.id));
    assert.throws(()=>createMasterPageApprovedHistory('LINES',()=>r).metadata(),e=>e.code==='MASTER_LINES_HISTORY_PROVENANCE_INVALID');
  }
});
