const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const test = require('node:test');
const fixture = require('../scripts/test-master-page-runtime.cjs');

function originalRoot(f) {
  const {createSharedDraft} = f.load('lib/shared-draft.ts');
  function catalog(lines) {
    return {
      products: lines.map(line => ({
        id: 'product-' + line, code: line + '1', name: 'Product ' + line,
        category: 'Original', line, stages: [line + '-USE'],
      })),
      lines: lines.map(code => ({
        id: 'line-' + code, code, name: code,
        stages: ['USE', 'OLD', 'FREE'].map(suffix => ({
          id: code + '-' + suffix + '-id', code: code + '-' + suffix, name: code + ' ' + suffix,
        })),
      })), categoryGroups: [], extension: {retained: true},
    };
  }
  const active = {AB: catalog(['A', 'B']), C: catalog(['C']), PROCESS: {}};
  const versions = Object.entries(active).map(([scope, snapshot]) => ({
    id: 'v-' + scope, scope, number: 1, status: 'approved', revision: 1, snapshot: structuredClone(snapshot),
    creatorId: 'original', creatorName: 'Original', createdAt: '', updatedAt: '', history: [],
  }));
  const workflowScopes = Object.fromEntries(Object.keys(active).map(scope => [scope,
    createSharedDraft('master:' + scope, active[scope], 'v-' + scope, 'original-generation-' + scope)]));
  const archived = structuredClone(active.AB);
  archived.lines[0].stages[0].name = 'Historically different topology';
  workflowScopes.AB.saves.push({id: 'original-save', revision: 1, actor: {id: 'writer', name: 'Writer'},
    at: '2026-10-29T00:00:00Z', content: archived, contributors: {}});
  return JSON.parse(JSON.stringify({active, versions, workflowScopes, extension: {preserved: true}}));
}

const originalScopes = new Set(['AB', 'C', 'PROCESS']);
const plain = value => JSON.parse(JSON.stringify(value));
const statePointer = f => f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();

async function prepared(f, root) {
  const {prepare} = require('../scripts/prepare-lines-only-candidate.cjs');
  const {stableDraftJSON} = f.load('lib/shared-draft.ts');
  const revision = 10;
  const pins = {revision, rootDigest: createHash('sha256').update(stableDraftJSON(root)).digest('hex'),
    versions: Object.fromEntries([...originalScopes].map(scope => [scope, root.workflowScopes[scope].active.id]))};
  const candidate = await prepare({source: {revision, root}, pins, outstandingOperations: []});
  assert.equal(candidate.root.linesDraftLayout, 'lines-v1');
  assert.equal(candidate.root.pageDraftLayout, undefined);
  return candidate.root;
}

function install(f, root, extra = {}) {
  return f.install({...f.values, masterDataControl: JSON.stringify(root), ...extra}, 10);
}

async function get(f, endpoint, query = {}, who = 'writer', body) {
  const route = f.load('app/api/' + endpoint + '/route.ts');
  const url = f.base + '/api/' + endpoint + '?' + new URLSearchParams(query);
  const method = body ? 'POST' : 'GET';
  const response = await route[method](new Request(url, {method, headers: {
    Cookie: f.cookies[who] || '', Origin: f.base, 'Content-Type': 'application/json',
  }, ...(body ? {body: JSON.stringify(body)} : {})}));
  return {status: response.status, body: await response.json()};
}

const legacy = (f, scope, body, who = 'writer') => get(f, 'master/workflow', {scope}, who, body);
function ok(result) {
  assert.equal(result.status, 200, result.body?.error || JSON.stringify(result.body));
  return result.body;
}

async function control(f, scope) {
  const result = scope === 'LINES' ? await f.send('LINES') : await legacy(f, scope);
  return ok(result).control;
}

async function send(f, scope, command, who = 'writer') {
  return scope === 'LINES' ? f.send('LINES', {command}, who) : legacy(f, scope, {command}, who);
}

async function review(f, scope, action, who = 'writer') {
  const c = await control(f, scope);
  return send(f, scope, f.command(c, action, {
    expectedRevision: c.workflow.revision, reason: 'Isolated mixed-owner verification',
    ...(action === 'submit' ? {savedId: c.workflow.saved.id} : {caseId: c.workflow.pendingId}),
  }), who);
}

const set = (path, current, value) => ({patches: [{op: 'set', path, value}], guards: [{path, value: current}]});
const add = (path, value) => ({patches: [{op: 'insert', path, value}], guards: []});
const del = (path, value) => ({patches: [{op: 'remove', path}], guards: [{path, value}]});
async function save(f, scope, batches) {
  return send(f, scope, f.save(await control(f, scope), batches));
}
const stages = line => [line === 'C' ? 'C' : 'AB', 'lines', {id: 'line-' + line}, 'stages'];
function oldLink(f, scope, line, source = 'active') {
  return get(f, 'master/stage-reference', {scope, kind: 'product-route', stage: line + '-USE',
    source: 'master:' + source + ':' + scope, recordId: 'product-' + line});
}

for (const records of [false, true]) {
  const family = records ? 'records' : 'inline';
  test(family + ' original AB/C and PROCESS owners coexist with independently approved LINES', async t => {
    const f = await fixture(records); t.after(() => f.close());
    const original = originalRoot(f);
    await install(f, original);
    assert.equal((await f.send('LINES')).body.error, 'MASTER_PAGE_CUTOVER_REQUIRED');
    const old = ok(await oldLink(f, 'AB', 'A')).record;
    const candidate = await prepared(f, original);
    await install(f, candidate);
    for (const scope of ['AB', 'C']) {
      assert.equal((await f.send(scope)).body.error, 'MASTER_PAGE_CUTOVER_REQUIRED');
      ok(await legacy(f, scope, {action:'begin'}));
      const line = scope === 'AB' ? 'A' : 'C';
      const name = ['products', {id:'product-' + line}, 'name'];
      ok(await save(f, scope, [set(name, 'Product ' + line, 'Catalog before ' + line)]));
    }
    const before = await f.readRoot();
    const baselineNotice=ok(await get(f,'effective-versions')).effective;
    await f.begin('LINES');
    const rename = set([...stages('C'), {id: 'C-USE-id'}, 'name'], 'C USE', 'Approved C label');
    const unused = original.active.AB.lines[0].stages.find(s => s.code === 'A-OLD');
    const additions = ['A', 'B', 'C'].map(line => add(stages(line), {
      id: line + '-NEW-id', code: line + '-NEW', name: 'New ' + line,
    }));
    ok(await save(f, 'LINES', [rename, del([...stages('A'), {id: unused.id}], unused), ...additions]));
    const newRoutes = line => set(['products', {id:'product-' + line}, 'stages'], [line + '-USE'], [line + '-USE', line + '-NEW']);
    const beforeApprovePointer = statePointer(f);
    assert.equal((await save(f,'AB',[newRoutes('A')])).body.error, 'PRODUCT_ROUTE_INVALID');
    assert.deepEqual(statePointer(f), beforeApprovePointer);
    ok(await review(f, 'LINES', 'submit'));
    assert.equal((await control(f, 'C')).references.lines[0].stages[0].name, 'C USE');
    ok(await review(f, 'LINES', 'withdraw'));
    ok(await review(f, 'LINES', 'submit'));
    ok(await review(f, 'LINES', 'approve', 'reviewer'));
    const approved = await f.readRoot();
    const afterNotice=ok(await get(f,'effective-versions')).effective;
    assert.equal(afterNotice['master:LINES'],approved.workflowScopes.LINES.active.id,
      'LINES independent approval should change the notification version without changing AB, C or PROCESS');
    assert.notEqual(afterNotice['master:LINES'],baselineNotice['master:LINES']);
    assert.deepEqual(Object.fromEntries(Object.entries(afterNotice).filter(([key])=>key!=='master:LINES')),
      Object.fromEntries(Object.entries(baselineNotice).filter(([key])=>key!=='master:LINES')));
    const oldFlow = before.workflowScopes.AB;
    const refreshed = ok(await get(f,'master/workflow',{scope:'AB',since:oldFlow.generation+':'+oldFlow.revision}));
    assert.notEqual(refreshed.unchanged,true);
    assert.ok(refreshed.control.references.lines[0].stages.some(row=>row.id==='A-NEW-id'));
    const known = ok(await get(f,'master/workflow',{scope:'AB',since:'state:'+refreshed.revision}));
    assert.equal(known.unchanged,true);
    assert.deepEqual(approved.versions.filter(v => originalScopes.has(v.scope)), before.versions.filter(v => originalScopes.has(v.scope)));
    for (const scope of originalScopes) {
      assert.deepEqual(approved.active[scope], before.active[scope]);
      assert.deepEqual(approved.workflowScopes[scope], before.workflowScopes[scope]);
    }
    assert.deepEqual(approved.active.LINES.C.lines[0].stages[0], {...original.active.C.lines[0].stages[0], name:'Approved C label'});
    assert.deepEqual(ok(await oldLink(f, 'AB', 'A')).record, old);
    for (const scope of ['AB','C']) {
      const c = await control(f,scope);
      for (const line of c.references.lines) {
        assert.ok(line.stages.some(row => row.id === line.code + '-NEW-id'));
        assert.deepEqual(line.stages.map(row => row.code.split('-')[0]), line.stages.map(() => line.code));
      }
      const lines = scope === 'AB' ? ['A','B'] : ['C'];
      ok(await save(f,scope,lines.map(newRoutes)));
      ok(await review(f,scope,'submit'));
      ok(await review(f,scope,'approve','reviewer'));
    }
    const afterCatalogs = await f.readRoot();
    assert.deepEqual(afterCatalogs.active.LINES, approved.active.LINES);
    assert.deepEqual(afterCatalogs.workflowScopes.LINES, approved.workflowScopes.LINES);
    assert.deepEqual(afterCatalogs.versions.filter(v => v.scope === 'LINES'), approved.versions.filter(v => v.scope === 'LINES'));
    assert.deepEqual(afterCatalogs.active.AB.lines, original.active.AB.lines);
    assert.deepEqual(afterCatalogs.active.C.lines, original.active.C.lines);
    assert.deepEqual(afterCatalogs.workflowScopes.AB.saves.find(s => s.id === 'original-save'), original.workflowScopes.AB.saves[0]);
    for (const scope of originalScopes) assert.deepEqual(afterCatalogs.versions.find(v => v.id === 'v-' + scope).snapshot, original.active[scope]);
    assert.equal(ok(await oldLink(f,'AB','A')).record.id, old.id);
    ok(await legacy(f,'AB',{action:'begin'}));
    const wrong = set(['products',{id:'product-A'},'stages'],['A-USE','A-NEW'],['A-OLD']);
    assert.equal((await save(f,'AB',[wrong])).body.error,'PRODUCT_ROUTE_INVALID');
    const topology = set(['lines',{id:'line-A'},'name'],'A','Borrowed edit');
    const ab = await control(f,'AB');
    const beforeDenied = statePointer(f);
    for(const denied of [
      await send(f,'AB',f.command(ab,'apply',topology)),
      await save(f,'AB',[topology]),
      await send(f,'AB',f.command(ab,'restore',{restoreSaveId:'original-save',expectedRevision:ab.workflow.revision})),
    ]) assert.ok([409,422].includes(denied.status),JSON.stringify(denied));
    assert.deepEqual(statePointer(f),beforeDenied);
    ok(await legacy(f,'PROCESS',{action:'begin'}));
    const templates = f.load('lib/master-stage-link.ts').stageDefaultTemplates('A-NEW');
    ok(await save(f,'PROCESS',[{patches:[{op:'set',path:['A-NEW'],value:templates}],guards:[{path:['A-NEW']}]}]));
    assert.equal((await f.readRoot()).active.PROCESS['A-NEW'],undefined);
    ok(await review(f,'PROCESS','submit'));
    ok(await review(f,'PROCESS','approve','reviewer'));
    assert.deepEqual((await f.readRoot()).active.PROCESS['A-NEW'],plain(templates));
    assert.deepEqual((await f.readRoot()).active.LINES, approved.active.LINES);
  });

  test(family + ' LINES removal rechecks original catalog references on competing signed submission', async t => {
    const f = await fixture(records); t.after(() => f.close());
    const original = originalRoot(f);
    await install(f,await prepared(f,original));
    await f.begin('LINES');
    ok(await legacy(f,'AB',{action:'begin'}));
    const free = original.active.AB.lines[0].stages.find(s=>s.code==='A-FREE');
    ok(await save(f,'LINES',[del([...stages('A'),{id:free.id}],free)]));
    ok(await review(f,'LINES','submit'));
    let peerCase;
    const before = await f.readRoot();
    f.hook(async () => {
      ok(await save(f,'AB',[set(['products',{id:'product-A'},'stages'],['A-USE'],['A-USE','A-FREE'])]));
      ok(await review(f,'AB','submit'));
      peerCase=(await control(f,'AB')).workflow.pendingId;
    });
    const approval = await review(f,'LINES','approve','reviewer');
    assert.ok(peerCase);
    assert.equal(approval.status,409,JSON.stringify(approval));
    assert.equal(approval.body.error,'STAGE_IN_USE');
    const after=await f.readRoot();
    assert.deepEqual(after.active.LINES,before.active.LINES);
    assert.equal(after.workflowScopes.LINES.pendingId,before.workflowScopes.LINES.pendingId);
    assert.equal(after.workflowScopes.AB.pendingId,peerCase);
    assert.equal(after.workflowScopes.AB.cases.find(c=>c.id===peerCase).content.products[0].stages.includes('A-FREE'),true);
    assert.deepEqual(after.active.AB,before.active.AB);
    assert.equal(after.workflowScopes.LINES.cases.at(-1).status,'pending');
  });

  test(family + ' occupied stage refusal preserves PROCESS templates, referenced rows and role boundaries', async t => {
    const f=await fixture(records);t.after(()=>f.close());
    const root=originalRoot(f);
    const templates=f.load('lib/master-stage-link.ts').stageDefaultTemplates('B-FREE');
    root.active.PROCESS={'B-FREE':plain(templates)};
    root.versions.find(v=>v.scope==='PROCESS').snapshot=plain(root.active.PROCESS);
    root.workflowScopes.PROCESS=f.load('lib/shared-draft.ts').createSharedDraft('master:PROCESS',root.active.PROCESS,'v-PROCESS','original-process');
    const candidate=await prepared(f,root);
    const users=JSON.parse(f.values.platformUsers);
    users.find(u=>u.id==='writer').accessOverrides['lines.edit']=false;
    users.find(u=>u.id==='writer').accessOverrides['lines.save']=false;
    await install(f,candidate,{platformUsers:JSON.stringify(users)});
    const unsigned = await get(f,'master/pages',{scope:'LINES'},'unsigned');
    assert.ok([401,403].includes(unsigned.status));
    assert.equal(unsigned.body.control,undefined);
    const c=await f.send('LINES',{action:'begin'},'reviewer');ok(c);
    const bFree=root.active.AB.lines[1].stages.find(s=>s.code==='B-FREE');
    const batch=del([...stages('B'),{id:bFree.id}],bFree);
    const before=statePointer(f);
    const attempt=f.save(await control(f,'LINES'),[batch]);
    assert.equal((await send(f,'LINES',attempt,'writer')).status,403);
    assert.deepEqual(statePointer(f),before);
    const blocked=await send(f,'LINES',attempt,'reviewer');
    assert.equal(blocked.status,409,JSON.stringify(blocked));
    assert.deepEqual(statePointer(f),before);
    for(const line of ['A','B','C']){
      const section=line==='C'?'C':'AB';
      const stage=root.active[section].lines.find(l=>l.code===line).stages[0];
      const blocked=await send(f,'LINES',f.save(await control(f,'LINES'),[del([...stages(line),{id:stage.id}],stage)]),'reviewer');
      assert.equal(blocked.body.error,'STAGE_IN_USE');
      assert.ok(blocked.body.details.total>0);
      assert.equal(ok(await oldLink(f,section,line)).record.id,'product-'+line);
      assert.deepEqual(statePointer(f),before);
    }
  });
}

for (const records of [false,true]) {
  const family=records?'records':'inline';
  test(family+' original linked case stays with its original writer and locks PROCESS',async t=>{
    const f=await fixture(records);t.after(()=>f.close());
    const original=originalRoot(f);
    await install(f,original);
    ok(await legacy(f,'AB',{action:'begin'}));
    const batch=add(['lines',{id:'line-A'},'stages'],{id:'legacy-extra',code:'A-PRIOR',name:'Original pending stage'});
    ok(await save(f,'AB',[batch]));
    ok(await review(f,'AB','submit'));
    const pending=await f.readRoot(),caseId=pending.workflowScopes.AB.pendingId;
    assert.ok(pending.workflowScopes.AB.cases.find(c=>c.id===caseId).linkedProcess);
    const held=statePointer(f);
    await assert.rejects(prepared(f,pending));
    assert.equal((await f.send('LINES')).body.error,'MASTER_PAGE_CUTOVER_REQUIRED');
    const lock=await legacy(f,'PROCESS',{action:'begin'});
    assert.equal(lock.status,409);
    assert.equal(lock.body.error,'LINKED_PROCESS_CASE_PENDING');
    assert.deepEqual(statePointer(f),held);
    ok(await review(f,'AB','withdraw'));
    const after=await f.readRoot();
    assert.equal(after.workflowScopes.AB.cases.find(c=>c.id===caseId).status,'withdrawn');
    assert.ok(after.workflowScopes.AB.saved.content.lines[0].stages.some(s=>s.id==='legacy-extra'));
    assert.deepEqual(after.active.PROCESS,original.active.PROCESS);
    await assert.rejects(prepared(f,after));
  });

  test(family+' concurrent PROCESS template submission prevents pending LINES deletion at approval',async t=>{
    const f=await fixture(records);t.after(()=>f.close());
    const original=originalRoot(f);
    await install(f,await prepared(f,original));
    ok(await legacy(f,'PROCESS',{action:'begin'}));
    await f.begin('LINES');
    const chosen=original.active.C.lines[0].stages.find(s=>s.code==='C-FREE');
    ok(await save(f,'LINES',[del([...stages('C'),{id:chosen.id}],chosen)]));
    ok(await review(f,'LINES','submit'));
    const before=await f.readRoot();
    let peerId;
    f.hook(async()=>{
      const templates=f.load('lib/master-stage-link.ts').stageDefaultTemplates(chosen.code);
      ok(await save(f,'PROCESS',[{patches:[{op:'set',path:[chosen.code],value:templates}],guards:[{path:[chosen.code]}]}]));
      ok(await review(f,'PROCESS','submit'));
      peerId=(await control(f,'PROCESS')).workflow.pendingId;
    });
    const result=await review(f,'LINES','approve','reviewer');
    assert.ok(peerId);
    assert.equal(result.status,409,result.body.error);
    assert.equal(result.body.error,'STAGE_IN_USE');
    const after=await f.readRoot();
    assert.deepEqual(after.active.LINES,before.active.LINES);
    assert.equal(after.workflowScopes.LINES.pendingId,before.workflowScopes.LINES.pendingId);
    assert.equal(after.workflowScopes.PROCESS.pendingId,peerId);
    assert.deepEqual(after.active.PROCESS,before.active.PROCESS);
  });

  test(family+' existing approved attachments survive adoption while original private drafts stay excluded',async t=>{
    const f=await fixture(records);t.after(()=>f.close());
    const root=originalRoot(f);
    const mediaId=createHash('sha256').update('public synthetic photo').digest('hex');
    const draftId=createHash('sha256').update('private synthetic photo').digest('hex');
    const canonicalId=createHash('sha256').update('public canonical input').digest('hex');
    const canonicalVersion=createHash('sha256').update('public canonical webp').digest('hex');
    const publicMedia='/api/state-media?id='+mediaId,privateMedia='/api/state-media?id='+draftId;
    const canonical='/api/canonical-assets?id='+canonicalId+'&version='+canonicalVersion+'#asset-'+canonicalId;
    for(const body of [root.active.AB,root.versions[0].snapshot,root.workflowScopes.AB.active.content,root.workflowScopes.AB.working]){
      body.products[0].images=[publicMedia,canonical];
    }
    root.workflowScopes.AB.saves[0].content.products[0].images=[privateMedia];
    const candidate=await prepared(f,root);
    const oldGet=f.bucket.get.bind(f.bucket), reads=[];
    f.bucket.get=async key=>{
      reads.push(key);
      if(key==='delivery/media/'+mediaId||key==='delivery/media/'+draftId)return {size:1,body:new Uint8Array([1])};
      if(key==='canonical-images/'+canonicalId+'/'+canonicalVersion+'.webp')return {
        size:1,body:new Uint8Array([1]),customMetadata:{sourceSha256:canonicalId,webSha256:canonicalVersion}};
      return oldGet(key);
    };
    async function status(endpoint,query,who='writer'){
      const res=await f.load('app/api/'+endpoint+'/route.ts').GET(new Request(f.base+'/api/'+endpoint+'?'+new URLSearchParams(query),
        {headers:{Cookie:f.cookies[who]}}));
      return res.status;
    }
    for(const [name,model] of [['original',root],['lines-only',candidate]]){
      await install(f,model);
      const held=statePointer(f);
      assert.equal(await status('state-media',{id:mediaId}),200,name+' approved photo');
      assert.equal(await status('canonical-assets',{id:canonicalId,version:canonicalVersion}),200,name+' canonical photo');
      assert.equal(await status('state-media',{id:draftId}),403,name+' private archive');
      assert.deepEqual(statePointer(f),held);
    }
    const users=JSON.parse(f.values.platformUsers);
    const restricted=users.find(user=>user.id==='reviewer');
    restricted.accessOverrides=Object.fromEntries(Object.keys(restricted.accessOverrides).map(key=>[key,key==='ab.view']));
    await install(f,candidate,{platformUsers:JSON.stringify(users)});
    let blockedObjects=[];
    if(records){
      const envelope=JSON.parse(statePointer(f).values).__processRecords;
      const raw=JSON.parse(await f.records.readImmutableRecord(f.bucket,envelope.values.masterDataControl));
      blockedObjects=[raw.active.C.__immutableBody.key,raw.workflowScopes.AB.saves[0].content.__immutableBody.key];
    }
    reads.length=0;
    assert.equal(await status('state-media',{id:mediaId},'reviewer'),200);
    assert.equal(await status('canonical-assets',{id:canonicalId,version:canonicalVersion},'reviewer'),200);
    assert.equal(await status('state-media',{id:draftId},'reviewer'),403);
    for(const key of [...blockedObjects,'delivery/media/'+draftId])assert.ok(!reads.includes(key),key);
    const corrupted=structuredClone(candidate);
    corrupted.workflowScopes.AB.active.id='missing-approval';
    await install(f,corrupted,{platformUsers:JSON.stringify(users)});
    reads.length=0;
    assert.equal(await status('state-media',{id:mediaId},'reviewer'),503);
    assert.equal(await status('canonical-assets',{id:canonicalId,version:canonicalVersion},'reviewer'),503);
    for(const key of ['delivery/media/'+mediaId,'canonical-images/'+canonicalId+'/'+canonicalVersion+'.webp'])assert.ok(!reads.includes(key));
  });
}

for (const records of [false, true]) {
  test((records?'records':'inline')+' LINES history retains original topology links and excludes later catalog-only approvals',async t=>{
    const f=await fixture(records);
    t.after(()=>f.close());
    const original=originalRoot(f);
    for(const part of ['AB','C']){
      const prior=structuredClone(original.versions.find(v=>v.scope===part));
      prior.id='historical-'+part;prior.status='superseded';
      prior.snapshot.lines[0].name='Historically approved '+part;
      prior.history=[{action:'approved',actorId:'past-reviewer',actorName:'Past reviewer',at:'2026-10-20T00:00:00Z'}];
      original.versions.push(prior);
    }
    const candidate=await prepared(f,original);
    await install(f,candidate);
    const metadata=()=>f.send('LINES',null,'writer','&approvedOnly=1&uiHistory=1');
    const version=id=>f.send('LINES',null,'writer','&approvedOnly=1&versionId='+encodeURIComponent(id));
    const alias=(part,id)=>'legacy-master-page:'+JSON.stringify(['LINES',part,id]);
    const before=ok(await metadata()).versions.rows;
    for(const part of ['AB','C'])assert(before.some(v=>v.id===alias(part,'historical-'+part)));
    const baseline=candidate.versions.find(v=>v.scope==='LINES');
    assert.deepEqual(plain(baseline.legacyTopologyHistory.AB),['v-AB','historical-AB']);
    assert(!JSON.stringify(ok(await f.send('LINES')).control).includes('legacyTopologyHistory'));
    const catalogApprovals={};
    for(const part of ['AB','C']){
      const line=part==='AB'?'A':'C';
      ok(await legacy(f,part,{action:'begin'}));
      ok(await save(f,part,[set(['products',{id:'product-'+line},'name'],'Product '+line,'Catalog only')]));
      ok(await review(f,part,'submit'));
      ok(await review(f,part,'approve','reviewer'));
      catalogApprovals[part]=(await control(f,part)).activeVersionId;
    }
    await f.begin('LINES');
    ok(await save(f,'LINES',[set([...stages('C'),{id:'C-USE-id'},'name'],'C USE','A new approved label')]));
    ok(await review(f,'LINES','submit'));
    ok(await review(f,'LINES','approve','reviewer'));
    const root=await f.readRoot(),stored=root.versions.find(v=>v.id===baseline.id);
    assert.equal(stored.status,'superseded');
    assert.deepEqual(plain(stored.legacyTopologyHistory),plain(baseline.legacyTopologyHistory));
    const items=ok(await metadata()).versions.rows;
    assert(items.some(v=>v.id===root.workflowScopes.LINES.active.id));
    for(const part of ['AB','C']){
      assert.equal(items.some(v=>v.sourceVersionId===catalogApprovals[part]),false);
      assert.equal((await version(alias(part,catalogApprovals[part]))).status,404);
      const historic=ok(await version(alias(part,'historical-'+part))).version;
      assert.equal(historic.snapshot[part].lines[0].name,'Historically approved '+part);
      const native=ok(await get(f,'master/workflow',{scope:part,versionId:catalogApprovals[part]},'writer'));
      assert.equal(native.version.id,catalogApprovals[part]);
    }
    for(const change of [
      (b)=>{delete b.legacyTopologyHistory;},
      (b)=>{b.legacyTopologyHistory.AB.push(catalogApprovals.AB);},
      (b,r)=>{r.versions.push({...b,id:'page-baseline:LINES:'+ '0'.repeat(64)});},
    ]){
      const corrupt=structuredClone(root);
      change(corrupt.versions.find(v=>v.id===baseline.id),corrupt);
      await install(f,corrupt);
      const denied=await metadata();
      assert.equal(denied.status,409);
      assert.equal(denied.body.error,'MASTER_LINES_HISTORY_PROVENANCE_INVALID');
    }
  });
}

for(const records of [false,true]){
  const family=records?'records':'inline';
  test(family+' notification exposes only the current approved LINES ID to eligible existing readers',async t=>{
    const f=await fixture(records);t.after(()=>f.close());
    const original=originalRoot(f),candidate=await prepared(f,original);
    const users=JSON.parse(f.values.platformUsers),reviewer=users.find(user=>user.id==='reviewer');
    reviewer.accessOverrides=Object.fromEntries(Object.keys(reviewer.accessOverrides).map(key=>[key,key==='iqc.view']));
    const roles={platformUsers:JSON.stringify(users)};
    await install(f,original,roles);
    const read=who=>get(f,'effective-versions',{},who);
    assert.equal(ok(await read('writer')).effective['master:LINES'],undefined);
    await install(f,candidate,roles);
    const baseline=candidate.versions.find(row=>row.scope==='LINES').id;
    const denied=ok(await read('reviewer'));
    assert.equal(denied.effective['master:LINES'],undefined);
    assert.equal(denied.effective['master:AB'],'v-AB');
    assert.equal((await read('unsigned')).status,403);
    await f.begin('LINES');
    ok(await save(f,'LINES',[set([...stages('A'),{id:'A-USE-id'},'name'],'A USE','New A name')]));
    const first=await review(f,'LINES','submit');ok(first);
    const privateCaseId=first.body.control.workflow.pendingId;
    const requests=[],nativeGet=f.bucket.get.bind(f.bucket);
    let storedBodyKeys=new Set();
    if(records){
      const ref=JSON.parse(statePointer(f).values).__processRecords.values.masterDataControl;
      const compact=JSON.parse(await f.records.readImmutableRecord(f.bucket,ref));
      const collect=value=>{
        if(!value||typeof value!=='object')return;
        if(value.__immutableBody)storedBodyKeys.add(value.__immutableBody.key);
        else Object.values(value).forEach(collect);
      };
      collect(compact);
      assert.ok(storedBodyKeys.size>5);
    }
    f.bucket.get=async key=>{requests.push(key);return nativeGet(key);};
    const held=statePointer(f);
    const pendingNotice=ok(await read('writer')).effective;
    assert.equal(pendingNotice['master:LINES'],baseline);
    assert.ok(!Object.values(pendingNotice).includes(privateCaseId));
    assert.ok(requests.every(key=>!storedBodyKeys.has(key)));
    assert.deepEqual(statePointer(f),held);
    ok(await review(f,'LINES','withdraw'));
    assert.equal(ok(await read('writer')).effective['master:LINES'],baseline);
    const bad=structuredClone(await f.readRoot());
    bad.versions.push({...bad.versions.find(row=>row.id===baseline),scope:'C',status:'returned'});
    await install(f,bad,roles);
    const invalid=await read('writer');
    assert.ok(invalid.status===503||invalid.status===200&&invalid.body.effective['master:LINES']===undefined);
    assert.equal((await read('reviewer')).status,200);
  });
}
