/* oxlint-disable typescript/no-require-imports -- Real Workers workflow kernel with fake in-memory storage. */
const test=require('node:test'),assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const fixture=require('../scripts/test-master-page-runtime.cjs');
const {permitsUnconfiguredRebuildCatalog,rebuildOwnerProject}=require('../lib/sites-rebuild-owner.mjs');
const origin='https://process-os-rebuild-draft.franktsai0421.chatgpt.site';
const digest=value=>createHash('sha256').update(value).digest('hex');
for(const records of [false,true])void test(`private AB, C, then PROCESS first drafts after LINES / ${records?'records':'inline'}: A/B/C Begin, Save, reopen, no approvals`,async t=>{
 const f=await fixture(records);t.after(()=>f.close());
 const platformUsers=JSON.stringify([{id:'frank',name:'Synthetic Frank',enabled:true,role:'admin',authEpoch:1}]);
 const unrelatedFixture=JSON.stringify({text:'Synthetic unrelated aggregate. '.repeat(10000)});
 await f.install({platformUsers,unrelatedQa:unrelatedFixture});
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
   const handler=versionedWorkflowRoute(masterWorkflowAdapter(scope,enabled&&['AB','C','PROCESS'].includes(scope)?{rebuildOwner:owner}:{}));
   const r=await handler[body?'POST':'GET'](new Request(origin+'/api/master/workflow?scope='+scope+'&caseMetadata=1',{method:body?'POST':'GET',headers:{cookie,'Content-Type':'application/json',...(csrf?{Origin:origin,'Sec-Fetch-Site':'same-origin'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
   return {status:r.status,body:await r.json()};
 }
 const first=await callAB();
 assert.equal(first.status,200,JSON.stringify(first));
 assert.equal(first.body.permissions.submit,false);
 assert.deepEqual(first.body.control.references.lines,frozen.content.AB.lines);
 assert.equal(first.body.control.activeVersionId,null);
 const enabledWrongScope=await callAB(undefined,'C');
 assert.equal(enabledWrongScope.body.error,'REBUILD_SAVED_AB_REQUIRED');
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
 const procNotYet=await callAB(undefined,'PROCESS');assert.equal(procNotYet.body.error,'REBUILD_SAVED_CATALOG_REQUIRED');
 const c=await callAB(undefined,'C');assert.equal(c.status,200,JSON.stringify(c));assert.deepEqual(c.body.control.references.lines,frozen.content.C.lines);
 const cBegun=await callAB({action:'begin-v1',begin:{operationId:randomUUID(),basis:beginBasis(c.body.control)}},'C');assert.equal(cBegun.status,200,JSON.stringify(cBegun));
 const cFlow=cBegun.body.control.workflow;
 const cInput={format:'c-rebuild-v1',sourceVersion:'V7',groups:[{line:'C',name:'QA C'}],products:Array.from({length:140},(_,i)=>({line:'C',category:'QA C',code:'QA-C-'+i,name:'Synthetic C '+i,stages:['C-QA-01'],...(i%2===0?{routeMode:'exception'}:{})}))};
 const cCmd={action:'save',operationId:randomUUID(),clientId:'QA-c-synthetic',sequence:1,generation:cFlow.generation,expectedRevision:cFlow.revision,moduleAction:'rebuild-c-v1',input:cInput};
 const rejectPrior=active();
 const duplicate=await callAB({command:{...cCmd,input:{...cInput,products:[{...cInput.products[0],code:input.products[0].code}]}}},'C');
 assert.equal(duplicate.body.error,'PRODUCT_CODE_USED_IN_OTHER_SCOPE');assert.deepEqual(active(),rejectPrior);
 const savedC=await callAB({command:cCmd},'C');assert.equal(savedC.status,200,JSON.stringify(savedC));
 const reopenC=await callAB(undefined,'C');assert.equal(reopenC.body.control.workflow.saved.content.products.length,140);
 assert.equal(reopenC.body.control.activeVersionId,null);
 assert.deepEqual((await callAB()).body.control.workflow.saved,reopen.body.control.workflow.saved);
 assert.deepEqual((await call()).body.control.workflow.saved,frozen);
 const firstProcess=await callAB(undefined,'PROCESS');
 assert.equal(firstProcess.status,200,JSON.stringify(firstProcess));
 assert.equal(firstProcess.body.permissions.submit,false);
 assert.deepEqual(firstProcess.body.control.references.lines.map(x=>x.code),['A','B','C']);
 const pBegin={action:'begin-v1',begin:{operationId:randomUUID(),basis:beginBasis(firstProcess.body.control)}};
 const pOpened=await callAB(pBegin,'PROCESS');assert.equal(pOpened.status,200,JSON.stringify(pOpened));
 const prog=pOpened.body.control.workflow,presets=['entry','manual','manual-inspection','machine-assembly','exit'];
 const equipment={id:'QA-EQUIPMENT',stageCode:'A-QA-01',line:'A',kind:'machine-assembly',name:'合成設備',nameVi:'Máy thử',number:'',machineType:'',purpose:'',purposeVi:'',note:'',source:{sheet:'QA',row:6,photoCode:'',stage:'A-QA-01',number:'',cells:{A:'文字'},duplicateRows:[12]}};
 const templ=presets.map((key,i)=>({id:'SYN-QAPROC-'+i,name:'Synthetic item '+i,presetKey:key,presetVersion:'20260911-5900',mode:'human',people:1,machineIds:[],...(key==='machine-assembly'?{equipment:[equipment]}:{})}));
 const manifest={format:'process-rebuild-stage-v1',sourceVersion:10,stage:'A-QA-01',templates:templ};
 const cmdStage={action:'save',operationId:randomUUID(),clientId:'QA-proc-synthetic',sequence:1,generation:prog.generation,expectedRevision:prog.revision,moduleAction:'rebuild-process-v10-stage',input:manifest};
 const procBefore=active();
 const invalidStage=await callAB({command:{...cmdStage,input:{...manifest,stage:'B-NOT-A-STAGE',templates:templ.map(t=>({...t,...(t.equipment?{equipment:[]}:{})}))}}},'PROCESS');
 assert.equal(invalidStage.body.error,'STAGE_INVALID');assert.deepEqual(active(),procBefore);
 assert.equal((await callAB({command:cmdStage},'PROCESS',true,false)).status,403);assert.deepEqual(active(),procBefore);
 assert.notEqual((await callAB({command:cmdStage},'PROCESS',false)).status,200);assert.deepEqual(active(),procBefore);
 const procSave=await callAB({command:cmdStage},'PROCESS');assert.equal(procSave.status,200,JSON.stringify(procSave));
 const procSaved=active();const replayStage=await callAB({command:cmdStage},'PROCESS');assert.equal(replayStage.body.unchanged,true);assert.deepEqual(active(),procSaved);
 const overwrite=await callAB({command:{...cmdStage,expectedRevision:procSave.body.receipt.revision,operationId:randomUUID(),sequence:2,input:{...manifest,templates:templ.map(t=>({...t,name:'Unintended replacement'}))}}},'PROCESS');
 assert.equal(overwrite.body.error,'REBUILD_PROCESS_STAGE_ALREADY_EXISTS');assert.deepEqual(active(),procSaved);
 const photoBytes=await require('sharp')({create:{width:1448,height:1086,channels:3,background:'#3e6582'}}).jpeg().toBuffer();
 const metadata=new Map(),put=f.bucket.put.bind(f.bucket),head=f.bucket.head.bind(f.bucket);
 f.bucket.put=async(key,value,options)=>{if(key.startsWith('private-rebuild-process/'))metadata.set(key,{...options,size:value.length});return put(key,value);};
 f.bucket.head=async key=>metadata.get(key)||head(key);
 const photoInput={format:'process-rebuild-photo-v1',sourceVersion:10,stage:manifest.stage,templateId:templ[3].id,equipmentId:equipment.id,index:0,name:'原照片.jpg',width:1448,height:1086,capture:photoBytes.toString('base64')};
 const photoCommand={...cmdStage,moduleAction:'rebuild-process-v10-photo',operationId:randomUUID(),sequence:2,expectedRevision:procSave.body.receipt.revision,input:photoInput};
 async function refuse(input,error){const denied=await callAB({command:{...photoCommand,operationId:randomUUID(),input}},'PROCESS');assert.equal(denied.body.error,error);assert.deepEqual(active(),procSaved);assert.equal(metadata.size,0);}
 await refuse({...photoInput,width:1248},'REBUILD_PROCESS_V10_INPUT_INVALID');
 await refuse({...photoInput,index:1},'REBUILD_PROCESS_PHOTO_ORDER_CONFLICT');
 await refuse({...photoInput,equipmentId:'WRONG'},'REBUILD_PROCESS_PHOTO_PARENT_MISSING');
 const storageBeforePhoto=JSON.parse(active().values).__processRecords;
 const unrelatedRef=storageBeforePhoto?.values?.unrelatedQa;
 const storageCalls=[],getUnobserved=f.bucket.get.bind(f.bucket);
 f.bucket.get=async key=>{storageCalls.push(key);return getUnobserved(key);};
 const photoSaved=await callAB({command:photoCommand},'PROCESS');assert.equal(photoSaved.status,200,JSON.stringify(photoSaved));
 f.bucket.get=getUnobserved;
 if(records){
  const after=JSON.parse(active().values).__processRecords;
  assert(unrelatedRef?.key);
  assert(!storageCalls.includes(unrelatedRef.key),'an unrelated aggregate must not be read for photo uploads');
  assert.deepEqual(after.values.unrelatedQa,unrelatedRef);
  assert.deepEqual(Object.fromEntries(Object.entries(after.values).filter(([k])=>k!=='masterDataControl')),
    Object.fromEntries(Object.entries(storageBeforePhoto.values).filter(([k])=>k!=='masterDataControl')));
 }
 const mediaId=createHash('sha256').update(photoBytes).digest('hex'),storageKey='private-rebuild-process/v10/jpeg/'+mediaId;
 assert.deepEqual(Buffer.from(await (await f.bucket.get(storageKey)).arrayBuffer()),photoBytes);
 assert.equal(metadata.get(storageKey).customMetadata.width,'1448');
 const link=(body)=>body.control.workflow.saved.content['A-QA-01'][3].equipment[0].mediaItems[0];
 assert.deepEqual(link(photoSaved.body),{src:'/api/master/rebuild-process-photo?id='+mediaId,name:'原照片.jpg',type:'image/jpeg'});
 const photoRevision=active(),photoReplay=await callAB({command:photoCommand},'PROCESS');
 assert.equal(photoReplay.body.unchanged,true);assert.deepEqual(active(),photoRevision);
 const linkTemplate=await callAB({command:{...photoCommand,operationId:randomUUID(),sequence:3,expectedRevision:photoSaved.body.receipt.revision,
   input:{...photoInput,equipmentId:null}}},'PROCESS');assert.equal(linkTemplate.status,200,JSON.stringify(linkTemplate));
 assert.equal(metadata.size,1);
 const latest=active();
 const batchPayload={format:'process-rebuild-photos-v1',sourceVersion:10,photos:[
   {...photoInput,index:1},{...photoInput,equipmentId:null,index:1}
 ]};
 const batchCommand={...photoCommand,operationId:randomUUID(),sequence:4,expectedRevision:linkTemplate.body.receipt.revision,input:batchPayload};
 const wrong=await callAB({command:{...batchCommand,input:{...batchPayload,photos:[batchPayload.photos[0],{...batchPayload.photos[1],index:3}]}}},'PROCESS');
 assert.equal(wrong.body.error,'REBUILD_PROCESS_PHOTO_ORDER_CONFLICT');assert.deepEqual(active(),latest);
 const dup=await callAB({command:{...batchCommand,input:{...batchPayload,photos:[...batchPayload.photos,batchPayload.photos[0]]}}},'PROCESS');
 assert.equal(dup.body.error,'REBUILD_PROCESS_V10_INPUT_INVALID');assert.deepEqual(active(),latest);
 const batchSaved=await callAB({command:batchCommand},'PROCESS');
 assert.equal(batchSaved.status,200,JSON.stringify(batchSaved));assert.equal(metadata.size,1);
 const batchSnapshot=batchSaved.body.control.workflow.saved.content['A-QA-01'][3];
 assert.equal(batchSnapshot.mediaItems.length,2);assert.equal(batchSnapshot.equipment[0].mediaItems.length,2);
 const compactBefore=active();
 const compactLink={stage:manifest.stage,templateId:templ[3].id,equipmentId:null,name:'原照片.jpg',assetId:mediaId};
 const compactPayload={format:'process-rebuild-photo-assets-v1',sourceVersion:10,assets:[],
   photos:Array.from({length:24},(_,i)=>({...compactLink,index:i+2}))};
 const compactCommand={...photoCommand,operationId:randomUUID(),sequence:5,expectedRevision:batchSaved.body.receipt.revision,input:compactPayload};
 const absent=await callAB({command:{...compactCommand,input:{...compactPayload,photos:[{...compactLink,index:2,assetId:'e'.repeat(64)}]}}},'PROCESS');
 assert.equal(absent.body.error,'REBUILD_PROCESS_PHOTO_NOT_PREVIOUSLY_STORED');assert.deepEqual(active(),compactBefore);
 const wrongAsset=await callAB({command:{...compactCommand,input:{...compactPayload,assets:[{id:'e'.repeat(64),width:1448,height:1086,capture:photoInput.capture}]}}},'PROCESS');
 assert.equal(wrongAsset.body.error,'REBUILD_PROCESS_V10_INPUT_INVALID');assert.deepEqual(active(),compactBefore);
 const compact=await callAB({command:compactCommand},'PROCESS');assert.equal(compact.status,200,JSON.stringify(compact));
 const savedTemplate=compact.body.control.workflow.saved.content['A-QA-01'][3];
 assert.equal(savedTemplate.mediaItems.length,26);assert.equal(new Set(savedTemplate.mediaItems.map(p=>p.src)).size,1);
 assert.equal(metadata.size,1);assert.ok(JSON.stringify(compactPayload).length<12000);
 const readProc=await callAB(undefined,'PROCESS');assert.equal(readProc.body.control.activeVersionId,null);
 assert.equal(readProc.body.control.workflow.saved.content['A-QA-01'].length,5);
 assert.deepEqual(link(readProc.body),link(photoSaved.body));
 assert.equal(readProc.body.control.workflow.saved.content['A-QA-01'][3].media,'/api/master/rebuild-process-photo?id='+mediaId);
 assert.equal(readProc.body.control.workflow.saved.content['A-QA-01'][3].equipment[0].source.cells.A,'文字');
 const disabledMedia=await f.load('app/api/master/rebuild-process-photo/route.ts').GET(new Request(origin+link(readProc.body).src,{headers:{cookie}}));
 assert.equal(disabledMedia.status,404);
 const beforeFence=active(),priorPhotoId=randomUUID(),view=readProc.body.control.workflow;
 const fenceCommand={action:'save',operationId:randomUUID(),clientId:'QA-proc-fence',sequence:1,generation:prog.generation,
   expectedRevision:view.revision,moduleAction:'rebuild-process-v10-seal-uncommitted',input:{priorOperationId:priorPhotoId,beforeRevision:view.revision}};
 const alreadyPresent=await callAB({command:{...fenceCommand,input:{...fenceCommand.input,priorOperationId:batchCommand.operationId}}},'PROCESS');
 assert.equal(alreadyPresent.body.error,'REBUILD_PROCESS_ORIGINAL_RECEIPT_AVAILABLE');assert.deepEqual(active(),beforeFence);
 assert.equal((await callAB({command:fenceCommand},'PROCESS',true,false)).status,403);assert.deepEqual(active(),beforeFence);
 if(records){
  const vm=require('node:vm'),fs=require('node:fs'),ts=require('typescript'),mod={exports:{}};
  const code=ts.transpileModule(fs.readFileSync('app/api/master/workflow/route.ts','utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const reads=[],get=f.env.STATE_ARCHIVE.get.bind(f.env.STATE_ARCHIVE);
  vm.runInNewContext(code,{module:mod,exports:mod.exports,Request,Response,Headers,URL,JSON,require(name){
    if(name==='cloudflare:workers')return {env:f.env};
    if(name.endsWith('/hosting.json'))return {project_id:rebuildOwnerProject};
    if(name.endsWith('.mjs'))return require('../'+name.slice(2));
    return f.load(name.slice(2)+'.ts');
  }});
  async function receipt(id,jar=cookie){
   const r=await mod.exports.GET(new Request(origin+'/api/master/workflow?scope=PROCESS&caseMetadata=1&operationId='+id+'&compact=1',{headers:{cookie:jar}}));
   return {status:r.status,body:await r.json()};
  }
  f.env.STATE_ARCHIVE.get=async key=>{reads.push(key);return get(key);};
  try{
   assert.deepEqual(await receipt(priorPhotoId),{status:404,body:{error:'OPERATION_NOT_FOUND'}});
   const got=await receipt(batchCommand.operationId);
   assert.equal(got.status,200,JSON.stringify(got));
   assert.deepEqual(got.body,{receipt:batchSaved.body.receipt});
   assert.equal((await receipt(batchCommand.operationId,'')).status,403);
   const refs=JSON.parse(beforeFence.values).__processRecords.values;
   const permitted=new Set(['masterDataControl','platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'].map(key=>refs[key]?.key).filter(Boolean));
   assert(reads.length>0&&reads.every(key=>permitted.has(key)),reads.join(','));
   assert.deepEqual(active(),beforeFence);
  }finally{f.env.STATE_ARCHIVE.get=get;}
 }
 const {action:_action,moduleAction:_moduleAction,...seal}=fenceCommand;
 const vm=require('node:vm'),fs=require('node:fs'),ts=require('typescript'),mod={exports:{}};
 const program=ts.transpileModule(fs.readFileSync('app/api/master/rebuild-process-receipt/route.ts','utf8'),
   {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 vm.runInNewContext(program,{module:mod,exports:mod.exports,Request,Response,Headers,URL,TextDecoder,JSON,require(name){
   if(name==='cloudflare:workers')return {env:f.env};
   if(name.endsWith('/hosting.json'))return {project_id:rebuildOwnerProject};
   if(name.endsWith('.mjs'))return require('../'+name.slice(2));
   return f.load(name.slice(2)+'.ts');
 }});
 async function sealViaRoute(query,jar=cookie){
  const res=await mod.exports.POST(new Request(origin+'/api/master/rebuild-process-receipt'+query,{method:'POST',
    headers:{cookie:jar,'Content-Type':'application/json',Origin:origin,'Sec-Fetch-Site':'same-origin'},body:JSON.stringify({seal})}));
  return {status:res.status,body:await res.json()};
 }
 assert.equal((await sealViaRoute('?compact=1','')).status,403);assert.deepEqual(active(),beforeFence);
 assert.equal((await sealViaRoute('?compact=0')).status,403);assert.deepEqual(active(),beforeFence);
 assert.equal((await sealViaRoute('?compact=1&scope=C')).status,403);assert.deepEqual(active(),beforeFence);
 const sealed=await sealViaRoute('?compact=1');assert.equal(sealed.status,200,JSON.stringify(sealed));
 assert.equal(sealed.body.receipt.unchanged,true);assert.equal(sealed.body.control,undefined);
 const sealedReadback=await callAB(undefined,'PROCESS');
 assert.deepEqual(sealedReadback.body.control.workflow.saved,view.saved);
 assert.equal(sealedReadback.body.control.workflow.rebuildPhotoFences[priorPhotoId].receiptId,fenceCommand.operationId);
 const sealedState=active(),late=await callAB({command:{...photoCommand,operationId:priorPhotoId,sequence:6,expectedRevision:view.revision,input:{...photoInput,index:2}}},'PROCESS');
 assert.equal(late.body.error,'REBUILD_PROCESS_OPERATION_FENCED');assert.deepEqual(active(),sealedState);
 assert.deepEqual((await callAB(undefined,'PROCESS')).body.control.workflow.saved,view.saved);
 const beforeSubmit=active();
 const procSubmit=await callAB({command:{action:'submit',operationId:randomUUID(),clientId:'QA-proc-synthetic',sequence:7,generation:prog.generation,
   expectedRevision:readProc.body.control.workflow.revision,savedId:readProc.body.control.workflow.saved.id,reason:'Test only'}},'PROCESS');
 assert.equal(procSubmit.status,403,JSON.stringify(procSubmit));assert.deepEqual(active(),beforeSubmit);
 assert.deepEqual((await callAB(undefined,'AB')).body.control.workflow.saved,reopen.body.control.workflow.saved);
 assert.deepEqual((await callAB(undefined,'C')).body.control.workflow.saved,reopenC.body.control.workflow.saved);
 assert.deepEqual((await call()).body.control.workflow.saved,frozen);
 assert.equal((await f.core.readState()).values.processMasterData,undefined);
 const merged=JSON.parse((await f.core.readState()).values.masterDataControl);
 assert.equal(merged.workflowScopes.C.active.id,null);assert.equal(merged.workflowScopes.PROCESS.active.id,null);
 assert(merged.versions.every(v=>v.status==='draft'));
});
