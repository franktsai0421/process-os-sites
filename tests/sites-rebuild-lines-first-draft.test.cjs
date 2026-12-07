/* oxlint-disable typescript/no-require-imports -- Real Workers workflow kernel with fake in-memory storage. */
const test=require('node:test'),assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const fixture=require('../scripts/test-master-page-runtime.cjs');
const {permitsUnconfiguredRebuildCatalog,rebuildOwnerProject}=require('../lib/sites-rebuild-owner.mjs');
const origin='https://process-os-rebuild-draft.franktsai0421.chatgpt.site';
const digest=value=>createHash('sha256').update(value).digest('hex');
for(const records of [false,true])void test(`private LINES first draft / ${records?'records':'inline'}: A/B/C Begin, Save, reopen, no approvals`,async t=>{
 const f=await fixture(records);t.after(()=>f.close());
 const platformUsers=JSON.stringify([{id:'frank',name:'Synthetic Frank',enabled:true,role:'admin',authEpoch:1}]);
 await f.install({platformUsers});
 f.db.exec('CREATE TABLE process_owner_bootstrap(id INTEGER PRIMARY KEY,project_id TEXT,target TEXT,manifest_sha TEXT,owner_id TEXT)');
 const row=[rebuildOwnerProject,digest(rebuildOwnerProject+'|'+origin),digest('owner-only-empty-rebuild-v1'),'frank'];
 f.db.prepare('INSERT INTO process_owner_bootstrap VALUES(1,?,?,?,?)').run(...row);
 const cookie='process_demo='+await f.core.demoSession(new Request(origin),'frank',false,1);
 const {masterPageWorkflowAdapter}=f.load('lib/master-page-workflow.ts'),{versionedWorkflowRoute}=f.load('lib/versioned-shared-workflow.ts'),{beginBasis}=f.load('lib/workflow-begin.ts');
 async function call(body,{enabled=true,csrf=true,jar=cookie}={}){
  const handler=versionedWorkflowRoute(masterPageWorkflowAdapter('LINES',false,enabled?actor=>permitsUnconfiguredRebuildCatalog(f.env,{project_id:rebuildOwnerProject},actor,f.env.DB):undefined));
  const request=new Request(origin+'/api/master/pages?scope=LINES&caseMetadata=1',{method:body?'POST':'GET',headers:{cookie:jar,'Content-Type':'application/json',...(csrf?{Origin:origin,'Sec-Fetch-Site':'same-origin'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const res=await handler[body?'POST':'GET'](request);return {status:res.status,body:await res.json()};
 }
 const active=()=>f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
 const before=active(),stats=f.metrics();
 assert.equal((await call(undefined,{enabled:false})).body.error,'MASTER_PAGE_CUTOVER_REQUIRED');
 assert.equal((await call(undefined,{jar:''})).status,403);
 f.db.prepare('UPDATE process_owner_bootstrap SET manifest_sha=?').run('unverified');
 assert.equal((await call()).body.error,'MASTER_PAGE_CUTOVER_REQUIRED');
 f.db.prepare('UPDATE process_owner_bootstrap SET manifest_sha=?').run(row[2]);
 const empty=await call();
 assert.equal(empty.status,200,JSON.stringify(empty));assert.equal(empty.body.control.rebuildFirstUse,true);
 assert.equal(empty.body.control.activeVersionId,null);assert.deepEqual(empty.body.control.versions,[]);assert.equal(empty.body.permissions.submit,false);
 assert.deepEqual(active(),before);assert.deepEqual(f.metrics(),stats);
 const begin={action:'begin-v1',begin:{operationId:randomUUID(),basis:beginBasis(empty.body.control)}};
 assert.equal((await call(begin,{csrf:false})).status,403);
 const begun=await call(begin);assert.equal(begun.status,200,JSON.stringify(begun));
 assert.equal(begun.body.control.activeVersionId,null);assert.equal(begun.body.control.versions.length,1);assert.equal(begun.body.control.versions[0].status,'draft');
 const replayBefore=active(),replayed=await call(begin);assert.equal(replayed.status,200,JSON.stringify(replayed));assert.equal(replayed.body.unchanged,true);assert.deepEqual(active(),replayBefore);
 const patches=['A','B','C'].map(code=>({op:'insert',path:[code==='C'?'C':'AB','lines'],value:{id:'qa-line-'+code,code,name:'QA 線別 · Chuyền '+code,
   stages:[{id:'qa-stage-'+code,code:code+'-QA-01',name:'QA 品質檢查 · Kiểm tra '+code,active:true}]}}));
 const basis=begun.body.control.workflow,command={action:'save',operationId:randomUUID(),clientId:'QA-synthetic-LINES',sequence:1,generation:basis.generation,
   expectedRevision:basis.revision,moduleAction:'save-local-v1',patches,input:{batches:[{patches,guards:[]}]}};
 assert.equal((await call({command},{csrf:false})).status,403);
 const saved=await call({command});assert.equal(saved.status,200,JSON.stringify(saved));
 const reopened=await call(),frozen=reopened.body.control.workflow.saved;
 assert.equal(reopened.status,200,JSON.stringify(reopened));assert.deepEqual(frozen.content.AB.lines,patches.slice(0,2).map(p=>p.value));
 assert.deepEqual(frozen.content.C.lines,[patches[2].value]);
 const beforeSubmit=active();
 const submit=await call({command:{action:'submit',operationId:randomUUID(),clientId:'QA-synthetic-LINES',sequence:2,generation:basis.generation,
   expectedRevision:reopened.body.control.workflow.revision,savedId:frozen.id,reason:'Synthetic verification'}});
 assert([403,409].includes(submit.status),JSON.stringify(submit));assert.deepEqual(active(),beforeSubmit);
 const root=JSON.parse((await f.core.readState()).values.masterDataControl);
 assert.deepEqual(root.active.LINES,{AB:{lines:[]},C:{lines:[]}});assert(root.versions.every(v=>v.status==='draft'));
 assert.equal(root.linesDraftLayout,undefined);assert.equal(root.pageDraftLayout,undefined);
 await f.install({platformUsers,masterDataControl:JSON.stringify({active:{},versions:[]})},250);
 assert.equal((await call()).body.error,'MASTER_PAGE_CUTOVER_REQUIRED');
});
