/* oxlint-disable typescript/no-require-imports -- Real Workers workflow kernel with fake in-memory storage. */
const test=require('node:test'),assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const fixture=require('../scripts/test-master-page-runtime.cjs');
const {permitsUnconfiguredRebuildCatalog,rebuildOwnerProject}=require('../lib/sites-rebuild-owner.mjs');
const origin='https://process-os-rebuild-draft.franktsai0421.chatgpt.site';
const digest=value=>createHash('sha256').update(value).digest('hex');
for(const records of [false,true])void test(`private AB first draft after LINES / ${records?'records':'inline'}: A/B/C Begin, Save, reopen, no approvals`,async t=>{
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

 const {masterWorkflowAdapter}=f.load('lib/master-workflow.ts');
 async function callAB(body,scope='AB',enabled=true,csrf=true){
   const owner=actor=>permitsUnconfiguredRebuildCatalog(f.env,{project_id:rebuildOwnerProject},actor,f.env.DB);
   const handler=versionedWorkflowRoute(masterWorkflowAdapter(scope,enabled&&scope==='AB'?{rebuildOwner:owner}:{}));
   const r=await handler[body?'POST':'GET'](new Request(origin+'/api/master/workflow?scope='+scope+'&caseMetadata=1',{method:body?'POST':'GET',headers:{cookie,'Content-Type':'application/json',...(csrf?{Origin:origin,'Sec-Fetch-Site':'same-origin'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
   return {status:r.status,body:await r.json()};
 }
 const first=await callAB();
 assert.equal(first.status,200,JSON.stringify(first));
 assert.equal(first.body.permissions.submit,false);
 assert.deepEqual(first.body.control.references.lines,frozen.content.AB.lines);
 assert.equal(first.body.control.activeVersionId,null);
 const enabledWrongScope=await callAB(undefined,'C');
 assert.notEqual(enabledWrongScope.status,200);
 const open={action:'begin-v1',begin:{operationId:randomUUID(),basis:beginBasis(first.body.control)}};
 assert.equal((await callAB(open,'AB',true,false)).status,409);
 const b=await callAB(open);
 assert.equal(b.status,200,JSON.stringify(b));
 const gen=b.body.control.workflow;
 const input={format:'ab-rebuild-v1',sourceVersion:'V9',groups:[{line:'A',name:'QA GROUP',defaultStages:['A-QA-01']},{line:'B',name:'QA OTHER'}],
   products:Array.from({length:387},(_,i)=>({line:'A',category:'QA GROUP',code:'QA-FAKE-'+i,name:'Synthetic '+i,stages:['A-QA-01'],routeMode:'group'}))};
 input.products.push({line:'B',category:'QA OTHER',code:'QA-TAIL',name:'Synthetic exception',stages:['B-QA-01'],routeMode:'exception'});
 const cmd={action:'save',operationId:randomUUID(),clientId:'QA-ab-synthetic',sequence:1,generation:gen.generation,expectedRevision:gen.revision,moduleAction:'rebuild-ab-v1',input};
 const prior=active();
 const invalid=await callAB({command:{...cmd,input:{...input,products:[{...input.products[0],stages:['B-QA-01']}]}}});
 assert.equal(invalid.status,422,JSON.stringify(invalid));assert.deepEqual(active(),prior);
 const write=await callAB({command:cmd});assert.equal(write.status,200,JSON.stringify(write));
 const reopen=await callAB();
 assert.equal(reopen.status,200,JSON.stringify(reopen));
 assert.equal(reopen.body.control.workflow.saved.content.products.length,388);
 assert.equal(reopen.body.control.workflow.saved.content.categoryGroups.length,2);
 assert.equal(reopen.body.control.activeVersionId,null);assert.deepEqual(reopen.body.control.workflow.saved.content.lines,[]);
 assert.deepEqual((await call()).body.control.workflow.saved,frozen);
 const notAllowed=active();
 assert.equal((await callAB({command:{...cmd,operationId:randomUUID(),expectedRevision:reopen.body.control.workflow.revision,sequence:2}})).status,409);
 assert.equal((await callAB({command:{...cmd,action:'submit',operationId:randomUUID(),expectedRevision:reopen.body.control.workflow.revision,savedId:reopen.body.control.workflow.saved.id,sequence:2}})).status,403);
 assert.deepEqual(active(),notAllowed);
 const merged=JSON.parse((await f.core.readState()).values.masterDataControl);
 assert.equal(merged.workflowScopes.C,undefined);assert.equal(merged.workflowScopes.PROCESS,undefined);
 assert(merged.versions.every(v=>v.status==='draft'));
});
