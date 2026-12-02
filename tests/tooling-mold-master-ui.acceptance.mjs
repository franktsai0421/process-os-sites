// Native Chromium rendering of shipped ToolingUI. All routes intercepted
// using synthetic snapshots; no connection to any hosted site.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {toolingIsolatedSnapshot} from '../scripts/tooling-isolated-fixture.mjs';
import {chromium} from 'playwright';
import {projectMolds} from '../lib/mold-tooling-projection.mjs';

const origin='https://master-fixture.invalid';
const holder='Đơn vị mẫu · TT';
const mold={id:'sample-1',code:'DCX-001',assetCode:'FIXTURE-001',nameZh:'隔離樣品',nameVi:'Khuôn mẫu',quantity:3,pieces:[1,2,3].map(i=>({pieceId:'legacy-'+i,pieceCode:'UIT-'+i,inactive:false,inboundDate:'2025-03-12',lastCalibrationDate:'2026-09-12',validUntil:'2026-11-20'})),enabled:true,archived:false,categoryId:'group',inboundDate:'2025-03-12',inboundDateLost:false,frequencyMonths:1,inspectionFrequency:'monthly',unit:'PCS',location:{kind:'internal',holderId:'unit'},notes:'',inactiveReason:'',archiveReason:'',manufacturerId:'',specification:'',photos:[],iqcIds:[]};
const snapshot={tools:[mold],categories:[{id:'group',code:'DCX',nameVi:'Nhóm mẫu'}],custodians:[{id:'unit',nameVi:holder,nameZh:'不可顯示的翻譯'}],suppliers:[{id:'unit',nameVi:'Nhà cung cấp mẫu'}],manufacturers:[],transfers:[]};
const assets=new URL('../public/process/',import.meta.url);
const read=filename=>readFileSync(new URL(filename,assets),'utf8');
const auth={view:true,edit:true,save:true,submit:true};
const binary=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browserOptions={headless:true,...(binary&&{executablePath:binary}),args:['--no-sandbox']};
async function ui(browser,{lang='zh',feature=true,width=1280,mode='approved'}={}){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 const snap=feature?snapshot:{...snapshot,tools:snapshot.tools.map(({pieces,...tool})=>tool)};
 const published={id:'approved',number:1,status:'approved',snapshot:snap};
 const control={schemaVersion:1,reservedCodes:{},activeVersionId:published.id,versions:[published,{...published,id:'shared-synthetic',number:2,status:'draft'}],workflow:{scope:'tooling',active:{id:published.id,content:snap},generation:'synthetic',revision:0,pendingId:null,working:snap,saves:[],cases:[],saved:null}};
 const errors=[],requests=[],styles=['styles.css','tooling.css','version-draft-ui.css'];
 const simple='<!doctype html><html lang="'+lang+'"><meta name="viewport" content="width=device-width,initial-scale=1"><head>'+styles.map(css=>'<link rel="stylesheet" href="/process/'+css+'">').join('')+'</head><body><main id="data-content" data-active-tab="quality-mold-equipment"></main></body></html>';
 const facts=projectMolds(snapshot).map((r,i)=>({id:r.id,toolId:r.toolId,mark:r.pieceMark,locked:mode!=='pending'&&i<2,open:mode==='pending'?i<2:i===0,status:mode==='pending'?'expired':['failed','retired','expired'][i],currentlyFailed:mode!=='pending'&&i===0,dates:{calibratedAt:r.calibratedAt,expiresAt:r.expiresAt}}));
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  requests.push(url.pathname+url.search);
  if(url.pathname==='/process/')return route.fulfill({contentType:'text/html; charset=utf-8',body:simple});
  if(url.pathname.startsWith('/process/')&&styles.includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/css; charset=utf-8',body:read(url.pathname.split('/').at(-1))});
  if(url.pathname==='/api/tooling/checks')return route.fulfill({json:{stateRevision:4,activeVersionId:'approved',generation:'synthetic',revision:0,savedId:null,sourceAvailable:true,iqcVersionId:'synthetic-iqc',working:[]}});
  if(url.pathname==='/api/mold-inspection'&&url.searchParams.get('view')==='tooling')return route.fulfill({json:{revision:4,masterVersionId:mode==='stale'?'stale':'approved',items:facts}});
  return route.abort();
 });
 await context.addInitScript(({control,auth,feature})=>{
  window.ProcessSync={features:{moldInspection:feature},identity:{id:'editor'},identityGeneration:()=>1,captureDelivery:()=>1,isCurrentDelivery:i=>i===1};
  window.hasPermission=k=>k==='tooling.view';window.bindDataInner=()=>{};
  window.createSharedDraftClient=()=>({read:async()=>({revision:4,control,permissions:auth}),isRuntimeCurrent:()=>true,isBeginRuntimeCurrent:()=>true,hasUnknown:()=>false,hasSyncFailures:()=>false,permission:k=>auth[k]===true,approvedHistory:async()=>({}),approvedVersion:async()=>({}),watchApprovedAccess:()=>()=>{},discardRejected(){}});
 },{control,auth,feature});
 const p=await context.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
 await p.goto(origin+'/process/?system=quality&view=data&dataTab=quality-mold-equipment');
 for(const filename of ['version-draft-ui.js','tooling.js'])await p.addScriptTag({content:read(filename)});
 await p.evaluate(()=>window.ToolingUI.mount(document.getElementById('data-content')));
 return {p,context,errors,requests};
}

test('mold statuses, approved dates and custody appear correctly in desktop and narrow master list/detail in both languages',async()=>{
 const browser=await chromium.launch(browserOptions);
 try{
  for(const lang of ['zh','vi'])for(const width of [320,390,1280]){
   const f=await ui(browser,{lang,width}),{p}=f;
   try{
    const row=p.locator('[data-mold-master-row="sample-1"]');
    await row.locator('[data-mold-alert="failed"]').waitFor();
    assert.match(await row.locator('[data-mold-alert="failed"]').innerText(),lang==='zh'?/目前不合格.*UIT-1/s:/Hiện không đạt.*UIT-1/s);
    assert.match(await row.locator('[data-mold-alert="retired"]').innerText(),lang==='zh'?/已報廢.*UIT-2/s:/Đã thanh lý.*UIT-2/s);
    assert.match(await row.locator('[data-col="quantity"]').innerText(),/2 PCS/);
    assert.match(await row.locator('[data-col="location"]').innerText(),new RegExp(holder));
    assert.doesNotMatch(await row.locator('[data-col="location"]').innerText(),/不可顯示|Nhà cung cấp mẫu/);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await row.locator('[data-tool-edit]').click();
    const d=p.locator('dialog.tooling-dialog[open]');
    await d.locator('[data-tool-pieces] [data-piece-row="legacy-1"] .tooling-piece-alert').waitFor();
    assert.equal(await d.locator('[data-piece-count]').textContent(),'2');
    assert.equal(await d.locator(':text-is("停用此件"), :text-is("Ngưng dùng chiếc này")').count(),0);
    assert.equal(await d.locator('[name="enabled"]').isDisabled(),true);
    assert.equal(await d.locator('[data-piece-row="legacy-1"] [data-piece-key="validUntil"]').evaluate(el=>el.readOnly),true);
    assert.equal(await d.locator('[data-piece-row="legacy-3"] [data-piece-key="validUntil"]').evaluate(el=>el.readOnly),false);
    await d.locator('[data-tool-pieces] details>summary').click();
    await d.locator('[data-piece-row="legacy-2"]').waitFor();
    assert.match(await d.locator('[data-piece-row="legacy-2"] .tooling-piece-alert').innerText(),lang==='zh'?/已報廢/:/Đã thanh lý/);
    assert.equal(await d.locator('form').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await d.locator('[data-piece-add]').click();
    assert.equal(await d.locator('[data-tool-pieces] [data-piece-row]').count(),4);
    assert.match(await d.locator('[data-piece-count]').textContent(),lang==='zh'?/已核准 2.*草稿 3/:/Đã duyệt 2.*Dự thảo 3/);
    assert.equal(await d.locator('[data-piece-action]').count(),1);
    await d.locator('[data-piece-action]').click();
    assert.equal(await d.locator('[data-tool-pieces] [data-piece-row]').count(),3);
    await d.locator('[data-editor-close]').click();assert.deepEqual(f.errors,[]);
    assert.deepEqual(f.requests.filter(s=>s.startsWith('/api/mold-inspection?')),['/api/mold-inspection?view=tooling','/api/mold-inspection?view=tooling&toolId=sample-1']);
   }finally{await f.context.close();}
  }
 }finally{await browser.close();}
});

test('default-off, stale projection, and pending evidence never claim approved mold state',async()=>{
 const browser=await chromium.launch(browserOptions);
 try{
  for(const mode of ['pending','stale','off']){
   const f=await ui(browser,{mode,feature:mode!=='off',lang:'vi'}),{p}=f;
   try{
    const row=p.locator('[data-mold-master-row]');
    if(mode==='off'){
     assert.equal(await row.count(),0);await p.locator('[data-tool-edit]').click();
     const d=p.locator('dialog.tooling-dialog[open]');
     assert.equal(await d.locator('input[name="quantity"]').inputValue(),'3');
     assert.equal(await d.locator('[name="enabled"]').isDisabled(),false);
     assert(!f.requests.some(x=>x.startsWith('/api/mold-inspection')));
    }else{
     await (mode==='pending'?row.locator('[data-col="quantity"]').getByText('3 PCS'):row.getByText('Chưa tải được trạng thái kiểm tra')).waitFor();
     assert.equal(await row.locator('[data-mold-alert]').count(),0);
     if(mode==='stale'){
      await row.locator('[data-tool-edit]').click();const d=p.locator('dialog.tooling-dialog[open]');
      await d.locator('[data-piece-retry]').waitFor();
      assert.equal(await d.locator('[data-piece-row="legacy-1"] [data-piece-key="validUntil"]').evaluate(el=>el.readOnly),true);
     }
    }
   }finally{await f.context.close();}
  }
 }finally{await browser.close();}
});

const source = read('tooling.js');
const end = source.lastIndexOf('})();');
assert.ok(end > 0);
const field = (group, id, key) => [group, {id}, key];
const set = (path, value) => ({op: 'set', path, value});
const insert = (group, value) => ({op: 'insert', path: [group], value});
const remove = (group, id) => ({op: 'remove', path: [group, {id}]});

// Exercise the shipped form staging and Save diff with only the editable session supplied.
function fixture() {
  const server = toolingIsolatedSnapshot(2);
  server.tools[0].pieces = [{pieceId: 'legacy-1', inactive: false, pieceCode: 'SYN-1',
    inboundDate: '2026-01-02', lastCalibrationDate: '2026-02-03', validUntil: '2026-08-03'}];
  const workflow = {working: server, generation: 'draft-1', revision: 2, pendingId: null, cases: []};
  const currentControl = {versions: [{id: 'draft', status: 'draft'}], workflow};
  const transport = {permission: () => true, hasUnknown: () => false};
  const window = {addEventListener() {}, ProcessSync: {identity: {id: 'editor'}},
    VersionDraftUI: {createDeparture: options => options, updateSync() {}, confirmReview: async () => ({reason: 'Synthetic reason'})}};
  const document = {documentElement: {lang: 'zh'}, addEventListener() {}};
  const context = {window, document, AbortController, transportFixture: transport, currentControl};
  const setup = `
    actor = window.ProcessSync.identity.id;
    control = currentControl;
    client = transportFixture;
    window.stage = stageChanges;
    window.changes = localChanges;
    window.contents = content;
    window.fetchControl = read;
    window.prepareSave = prepareLocalSave;
    window.review = reviewAction;
    window.revision = () => flow().revision;
  `;
  vm.runInNewContext(source.slice(0, end) + setup + source.slice(end), context);
  return {server, workflow, window, transport, response: {revision: 8, permissions: {...auth}, control: currentControl},
    stage: window.stage, changes: () => structuredClone(window.changes()),
    contents: () => structuredClone(window.contents()), dirty: () => !!window.ToolingUI.navigation.departure.local()};
}

test('staging across forms preserves piece IDs, dates, references and original field guards in Save order', () => {
  const f = fixture(), original = structuredClone(f.server), tool = original.tools[0];
  const pieces = field('tools', tool.id, 'pieces'), photos = field('tools', tool.id, 'photos');
  const iqc = field('tools', tool.id, 'iqcIds'), holder = field('custodians', original.custodians[0].id, 'nameVi');
  const changedPiece = {...tool.pieces[0], validUntil: '2026-09-03'};
  const photo = {id: 'a'.repeat(64), name: 'Synthetic photo'};
  const move = {...original.transfers[0], id: 'synthetic-draft-move'};
  const firstForm = [set(pieces, [{...changedPiece}]), set(photos, [{...photo}]), set(iqc, ['SYN-IQC-1'])];
  f.stage({patches: firstForm});
  // Form controls can still mutate their input objects after Apply.
  firstForm[0].value[0].pieceId = 'changed-after-apply';
  firstForm[1].value[0].name = 'discarded form';
  f.stage({patches: [insert('transfers', {...move, createdById: 'unused'}), set(holder, 'Synthetic holder'),
    set(iqc, ['SYN-IQC-2'])], guards: [{path: iqc, value: ['SYN-IQC-1']}]});
  assert.equal(f.dirty(), true);
  assert.deepEqual(f.server, original);
  assert.deepEqual(f.contents().tools[0].pieces, [changedPiece]);
  assert.deepEqual(f.changes(), {
    patches: [set(holder, 'Synthetic holder'), set(photos, [photo]), set(iqc, ['SYN-IQC-2']),
      set(pieces, [changedPiece]), insert('transfers', move)],
    guards: [{path: holder, value: original.custodians[0].nameVi}, {path: photos, value: tool.photos},
      {path: iqc, value: tool.iqcIds}, {path: pieces, value: tool.pieces}],
  });
  f.server.tools[0].pieces[0].pieceCode = 'peer changed server object';
  assert.deepEqual(f.changes().guards.at(-1).value, tool.pieces);
  assert.deepEqual(f.contents().tools[0].pieces, [changedPiece]);
});

test('a rejected mixed batch, stale generation or pending lock preserves the entire local draft', () => {
  const f = fixture(), toolId = f.server.tools[0].id, notes = field('tools', toolId, 'notes');
  f.stage({patches: [set(notes, 'keep')]});
  const previous = f.contents(), changes = f.changes();
  const patches = [set(notes, 'partial'), remove('tools', 'missing')];
  assert.throws(() => f.stage({patches}), /ENTITY_REMOVED_OR_AMBIGUOUS/);
  assert.throws(() => f.stage({patches, guards: [{path: notes, value: 'stale'}]}), /DEPENDENCY_CHANGED_RECONFIRM/);
  f.workflow.generation = 'replacement';
  assert.throws(() => f.stage({patches}), /STALE_GENERATION/);
  f.workflow.pendingId = 'pending';
  assert.throws(() => f.stage({patches}), /FORBIDDEN/);
  assert.deepEqual(f.contents(), previous);
  assert.deepEqual(f.changes(), changes);
  assert.equal(f.server.tools[0].notes, '');
});

test('removing and reinserting the same ID preserves its original guards and reverting clears the draft', () => {
  const f = fixture(), supplier = f.server.suppliers.at(-1), id = supplier.id;
  const name = field('suppliers', id, 'nameVi');
  f.stage({patches: [remove('suppliers', id)]});
  assert.deepEqual(f.changes(), {patches: [remove('suppliers', id)], guards: [{path: ['suppliers', {id}], value: supplier}]});
  f.stage({patches: [insert('suppliers', {...supplier, nameVi: 'Replacement'})]});
  assert.deepEqual(f.changes(), {patches: [set(name, 'Replacement')], guards: [{path: name, value: supplier.nameVi}]});
  f.stage({patches: [set(name, supplier.nameVi), insert('transfers', {id: 'temporary'}), remove('transfers', 'temporary')]});
  assert.equal(f.dirty(), false);
  assert.deepEqual(f.changes(), {patches: [], guards: []});
  assert.deepEqual(f.contents(), f.server);
});

test('Save compares the paired revision, accepts current permissions and rebases on a changed full read', async () => {
  const f = fixture(), reader = f.transport, requests = [];
  let reply = f.response;
  reader.read = async (token, options) => { requests.push({token, options}); return reply; };
  await f.window.fetchControl();
  const notes = field('tools', f.server.tools[0].id, 'notes');
  f.stage({patches: [set(notes, 'my draft')]});
  reply = {revision: 8, unchanged: true, permissions: {...auth}};
  assert.deepEqual(structuredClone((await f.window.prepareSave()).guards), [{path: notes, value: ''}]);
  assert.equal(requests.at(-1).token, 'state:8');
  assert.equal(requests.at(-1).options.requireAcceptedAccess, true);
  assert.equal(requests.at(-1).options.isCurrent(), true);

  reply = {...reply, permissions: {...auth, save: false}};
  await assert.rejects(f.window.prepareSave(), /PENDING_OR_PERMISSION_LOCKED|FORBIDDEN/);
  reply = structuredClone(f.response);
  reply.revision = 9;
  reply.control.workflow.revision++;
  reply.control.workflow.working.tools[0].notes = 'my draft';
  const converged = await f.window.prepareSave();
  assert.deepEqual(structuredClone(converged.patches), []);
  assert.equal(converged.expectedRevision, reply.control.workflow.revision);
});

test('Save cannot adopt another revision or an identity that changes during the conditional read', async () => {
  const f = fixture(), reads = [];
  f.transport.read = async () => f.response;
  await f.window.fetchControl();
  const notes = field('tools', f.server.tools[0].id, 'notes');
  f.stage({patches: [set(notes, 'synthetic local')]});
  const newer = structuredClone(f.response);
  newer.revision = 9;
  newer.control.workflow.revision++;
  newer.control.workflow.working.tools[0].notes = 'synthetic local';
  f.transport.read = async token => {
    reads.push(token);
    return token ? {unchanged: true, revision: 9, permissions: {...auth}} : newer;
  };
  const save = await f.window.prepareSave();
  assert.deepEqual(reads, ['state:8', undefined]);
  assert.equal(save.expectedRevision, newer.control.workflow.revision);
  assert.deepEqual(structuredClone(save.patches), []);
  f.window.ProcessSync.identity = {id: 'editor'};
  reads.length = 0;
  await f.window.prepareSave();
  assert.deepEqual(reads, [undefined], 'a replaced identity must first read the full state');
  f.transport.read = async (_token, options) => {
    f.window.ProcessSync.identity = {id: 'other-editor'};
    assert.equal(options.isCurrent(), false);
    return {unchanged: true, revision: 8, permissions: {...auth}};
  };
  await assert.rejects(f.window.prepareSave());
});

test('review commands adopt a transport-verified readback or fetch the current control', async () => {
  for (const [action, kind] of [['approve', 'verified'], ['withdraw', 'receipt-only'], ['return', 'unverified'], ['approve', 'missing-receipt']]) {
    const f = fixture(), receipt = {operationId: 'synthetic-review-op', action};
    f.workflow.cases = [{id: 'case', actor: {id: 'writer'}}];
    f.response.control.versions.push({id: 'case', number: 2, status: 'pending'});
    f.transport.read = async () => f.response;
    await f.window.fetchControl();
    const current = structuredClone(f.response);
    current.revision++;
    current.control.workflow.revision++;
    const ack = kind === 'missing-receipt' ? {} : {receipt};
    if (kind !== 'receipt-only') ack.control = f.response.control;
    const proof = kind === 'verified';
    const commands = [], proofs = [], fallbacks = [];
    f.transport.command = async (_generation, requested, options) => {commands.push([requested, options.caseId]); return ack;};
    f.transport.verifiedReadback = (result, id) => {
      assert.equal(result, ack);
      proofs.push(id);
      return proof ? current : null;
    };
    f.transport.read = async token => {fallbacks.push(token); return current;};
    await f.window.review(action, 'case');
    assert.deepEqual(commands, [[action, 'case']]);
    if (proof) assert.deepEqual(proofs, [receipt.operationId]);
    assert.deepEqual(fallbacks, proof ? [] : [undefined], kind);
    assert.equal(f.window.revision(), current.control.workflow.revision);
  }
});

test('an unknown operation still checks its original receipt and keeps editing locked after an inconclusive lookup', async () => {
  const f = fixture(), calls = [];
  f.transport.hasUnknown = () => true;
  f.transport.resolveUnknown = async () => {
    calls.push('original receipt');
    throw Object.assign(Error('OPERATION_NOT_FOUND'), {status: 404});
  };
  f.transport.verifiedReadback = () => { throw Error('Unrelated ACK used for recovery'); };
  f.transport.read = async () => { calls.push('current state'); return f.response; };
  await f.window.fetchControl({receipt: {operationId: 'unrelated'}, control: {}});
  assert.deepEqual(calls, ['original receipt', 'current state']);
  assert.throws(() => f.stage({patches: []}), /FORBIDDEN/);
});
