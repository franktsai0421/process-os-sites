import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=name=>fs.readFileSync(new URL('../public/process/'+name,import.meta.url),'utf8');
const part=(text,start,end)=>text.slice(text.indexOf(start),text.indexOf(end,text.indexOf(start)));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};

function masterTabFixture(tab,{registered=false,selected,projected=true,master=false}={}){
 const state={view:'data',masterScope:'AB',...(selected?{dataTab:selected}:{})},content={dataset:{},textContent:'',innerHTML:''},calls=[];
 const catalog={products:[],lines:[],categoryGroups:[]},control={active:master?{AB:catalog,C:catalog}:{},versions:[]};
 const box={state,control,URL,location:{href:'https://fixture.invalid/process/?view=data&dataTab='+tab},document:{documentElement:{lang:'zh',dataset:{}},querySelector:selector=>selector==='#data-content'?content:null},hasPermission:()=>false,history:{pushState(){throw Error('UNEXPECTED_HISTORY_WRITE');}},fetch(){throw Error('UNEXPECTED_READ');},localStorage:{setItem(){throw Error('UNEXPECTED_STORAGE_WRITE');}},bindData:null,bindTabButtons:()=>calls.push('tabs'),bindMaster:()=>calls.push('master'),sharedLoaded:new Set(),sharedLoading:new Set()};
 box.window=box;box.MutationObserver=class{observe(){}};box.ProcessSync={deliveryProjection:projected};if(registered)box.ProcessDualSystem={renderQualityDataTab:value=>calls.push(['quality',value])};
 vm.createContext(box);vm.runInContext(source('master-admin-ui.js'),box,{filename:'master-admin-ui.js'});
 const admin=box.MasterAdminUI.install({state,control,versions:()=>[],draft:()=>null,pending:()=>null,shared:{flow:()=>null,permissions:()=>({}),routeLines:()=>[]}});box.masterView=admin.masterView;
 const text=source('master-data.js');for(const [start,end]of [['  function selectDataTab(','  function bindTabButtons('],['  bindData = function () {',"  window.addEventListener('popstate'"]]){
  const offset=text.indexOf(start);assert(offset>=0&&text.indexOf(end,offset)>offset);vm.runInContext(part(text,start,end),box,{filename:'master-data.js',lineOffset:text.slice(0,offset).split('\n').length-1});
 }
 return{box,state,content,calls,control};
}
for(const tab of ['AB','C','line-admin'])void test('owned master destination '+tab+' keeps URL and page owner together',()=>{
 const f=masterTabFixture('AB',{master:true});f.control.pageDraftLayout='page-v1';const writes=[],mounts=[];
 f.box.history={state:{retained:true},pushState(state,unused,url){writes.push({state,url:String(url)});}};
 f.box.ProcessMasterPages={mount(element,options){mounts.push({element,page:options.page});}};
 f.box.selectDataTab(tab,true);assert.equal(mounts.length,1);assert.equal(mounts[0].element,f.content);assert.equal(mounts[0].page,tab==='line-admin'?'LINES':tab);assert.equal(f.content.dataset.activeTab,tab);assert.equal(f.state.dataTab,tab);
 assert.equal(writes.length,tab==='AB'?0:1);if(writes.length){assert.equal(new URL(writes[0].url).searchParams.get('dataTab'),tab);assert.equal(writes[0].state.retained,true);assert.equal(writes[0].state.dataTab,tab);}
});
for(const tab of ['AB','C','line-admin'])void test('LINES-only layout keeps native catalog entry for '+tab,()=>{
 const f=masterTabFixture(tab,{master:true}),mounts=[];f.control.linesDraftLayout='lines-v1';
 f.box.ProcessMasterPages={mount(element,options){assert.equal(element,f.content);mounts.push(options.page);}};
 f.box.selectDataTab(tab,false);
 assert.equal(f.state.dataTab,tab);assert.equal(f.content.dataset.activeTab,tab);
 if(tab==='line-admin')assert.deepEqual(mounts,['LINES']);
 else{assert.deepEqual(mounts,[]);assert(f.calls.includes('master'));assert.match(f.content.innerHTML,/master-organized/);}
});
for(const tab of ['quality-fqc','quality-iqc','quality-ipqc-ab','quality-ipqc-c','quality-mold-equipment','quality-routine-equipment','quality-routine-reports'])void test('cold destination '+tab+' never falls back to an absent master scope',()=>{
 for(const registered of [false,true]){
  const f=masterTabFixture(tab,{registered}),before=JSON.stringify(f.control);f.box.bindData();
  assert.equal(f.state.dataTab,tab);assert.equal(JSON.stringify(f.control),before);assert.equal(f.content.innerHTML,'');
  assert.deepEqual(f.calls,registered?[['quality',tab]]:[]);assert.equal(f.content.textContent,registered?'':'…');
  assert.equal(f.box.document.documentElement.dataset.processDestinationReadyGeneration,undefined);
 }
});
void test('cold destination keeps an installed quality tab ahead of an old display URL',()=>{const f=masterTabFixture('AB',{registered:true,selected:'quality-iqc'});f.box.bindData();assert.deepEqual(f.calls,[['quality','quality-iqc']]);assert.equal(f.state.dataTab,'quality-iqc');});
for(const tab of ['AB','C'])void test('cold destination retains actual authorized '+tab+' master renderer',()=>{const f=masterTabFixture(tab,{master:true});f.box.bindData();assert.equal(f.state.dataTab,tab);assert.equal(f.state.masterScope,tab);assert.match(f.content.innerHTML,/master-organized/);assert.deepEqual(f.calls,['master','tabs']);});
void test('legacy nonprojected quality intent retains existing master fallback',()=>{const f=masterTabFixture('quality-iqc',{projected:false,master:true});f.box.bindData();assert.equal(f.state.dataTab,'AB');assert.match(f.content.innerHTML,/master-organized/);assert.deepEqual(f.calls,['master','tabs']);});
const iqcSource=source('iqc-master.js'),iqcLoad=part(iqcSource,'  async function load(owner) {','  async function post(');
const iqcAdmission=part(iqcSource,'  const completeSnapshot=','  async function hydrateVersion('),iqcSelected=part(iqcSource,'  const selected =','  const active =');
assert(iqcAdmission.includes('function validateIqcPayload(')&&iqcSelected.includes('control?.versions.find'),'actual admission and selection source required');
// IQC now admits one complete fresh response, not two independent reads.
// Execute the shipped load body with explicit deferred client closure ports;
// the full shared transport is exercised by the dedicated IQC race suites.
function iqcLoadFixture(){
 let epoch=1;const response=deferred(),events=[],actor={id:'synthetic'},options=[];
 const box={control:null,revision:null,loadSequence:0,readDenied:null,navigationError:null,activeDeferredId:'',historyDisplayEpoch:0,approvedHistoryView:null,ui:{versionId:''},identity:()=>actor,
  window:{ProcessSync:{captureDelivery:()=>epoch,isCurrentDelivery:owner=>owner===epoch}},
  transport:()=>({read:(token,opt)=>{assert.equal(token,undefined);assert.equal(opt.requireAcceptedAccess,true);assert.equal(opt.isCurrent(),true);events.push('combined');options.push(opt);return response.promise;}}),
  denyRead:error=>{box.readDenied=error;}};
 vm.createContext(box);vm.runInContext(part(iqcSource,'  const historyAllowsMutation=','  const guardWorking=')+iqcSelected+iqcAdmission+iqcLoad,box);return{box,response,events,options,invalidate:()=>{epoch++;}};
}
const iqcFull=()=>({revision:9,permissions:Object.fromEntries(['view','edit','save','submit','withdraw','approve','return','history','delete'].map(key=>[key,true])),control:{schemaVersion:1,versions:[],issues:[],reservedErrorCodes:[],reservedCheckNos:[]}});
for(const kind of ['delivery','entry-owner'])void test('actual IQC load rejects old '+kind+' without installing model',async()=>{
 const f=iqcLoadFixture();let current=true;const owner={assert(){if(!current)throw Error('DELIVERY_SUPERSEDED');}},promise=f.box.load(owner),rejected=assert.rejects(promise,/DELIVERY_SUPERSEDED/);
 assert.deepEqual(f.events,['combined']);assert.equal(f.box.control,null);assert.equal(f.box.revision,null);
 if(kind==='delivery')f.invalidate();else current=false;assert.equal(f.options[0].isCurrent(),false);f.response.resolve(iqcFull());
 await rejected;assert.equal(f.box.control,null);assert.equal(f.box.revision,null);assert.deepEqual(f.events,['combined']);
});
void test('actual IQC waits for one complete combined response before adoption',async()=>{
 const f=iqcLoadFixture(),promise=f.box.load(),full=iqcFull();assert.deepEqual(f.events,['combined']);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.box.control,null);assert.equal(f.box.revision,null);
 f.response.resolve(full);await promise;assert.equal(f.box.revision,9);assert.deepEqual(f.box.control,full.control);assert.deepEqual(f.events,['combined']);
});
for(const missing of ['control','permissions'])void test('actual IQC combined response missing '+missing+' cannot install model',async()=>{
 const f=iqcLoadFixture(),promise=f.box.load(),rejected=assert.rejects(promise,/IQC/),full=iqcFull();delete full[missing];f.response.resolve(full);
 await rejected;assert.equal(f.box.control,null);assert.equal(f.box.revision,null);assert(f.box.readDenied);assert.deepEqual(f.events,['combined']);
});
for(const change of ['history-display','history-permission'])void test('actual IQC in-flight load cannot adopt after '+change,async()=>{
 const f=iqcLoadFixture(),promise=f.box.load(),rejected=assert.rejects(promise,/DELIVERY_SUPERSEDED/);
 assert.deepEqual(f.events,['combined']);if(change==='history-display')f.box.historyDisplayEpoch++;else f.box.approvedHistoryView={blocked:true};
 assert.equal(f.options[0].isCurrent(),false);f.response.resolve(iqcFull());await rejected;
 assert.equal(f.box.control,null);assert.equal(f.box.revision,null);
});
const accountSource=source('user-access.js');
const accountRequest=part(accountSource,' async function requestValue(','\n function expireSession()');
const accountSend=part(accountSource,' async function send(','\n function paint()');
assert(accountRequest.startsWith(' async function requestValue(')&&accountRequest.includes('finally{clearTimeout(timer);')&&accountRequest.includes("options.signal?.removeEventListener('abort',stop)"));
assert(accountSend.includes('writeEpoch++')&&accountSend.includes('finally{writing--;}'));
function accountBox(response){const box={writing:0,writeUncertain:false,writeEpoch:0,AbortController,setTimeout,clearTimeout,model:{actor:{id:'frank'},revision:1},modelStamp:{id:'frank'},identityStamp:()=>({id:'frank'}),sameIdentity:()=>true,fetch:async()=>response,window:{ProcessSync:{platformHeaders:()=>({})}},emitIdentity(){},calls:0};const fetch=box.fetch;box.fetch=async(...args)=>{box.calls++;return fetch(...args);};vm.createContext(box);vm.runInContext(accountRequest+accountSend,box);return box;}
for(const kind of ['network','body','500'])void test('actual account '+kind+' lost acknowledgement stays guarded and cannot replay',async()=>{
 const box=accountBox({ok:kind==='body',status:kind==='500'?500:200,json:async()=>{if(kind==='body')throw Error('lost body');return{error:'SERVER_FAILURE'};}});
 if(kind==='network')box.fetch=async()=>{box.calls++;throw Error('offline');};
 await assert.rejects(box.send({action:'update'}));assert.equal(box.writing,0);assert.equal(box.writeUncertain,true);assert.equal(box.calls,1);
 await assert.rejects(box.send({action:'update'}),/WRITE_RESULT_UNKNOWN/);assert.equal(box.calls,1);
});
void test('actual account definite 4xx rejection releases departure guard without retry',async()=>{const box=accountBox({ok:false,status:403,json:async()=>({error:'FORBIDDEN'})});await assert.rejects(box.send({}),/FORBIDDEN/);assert.equal(box.writeUncertain,false);assert.equal(box.calls,1);});
void test('actual account acknowledged write releases departure guard',async()=>{const box=accountBox({ok:true,status:200,json:async()=>({actor:{id:'frank'},revision:2})});await box.send({});assert.equal(box.writeUncertain,false);assert.equal(box.model.revision,2);assert.equal(box.calls,1);});
void test('actual account request uses native abort signal and advances write epoch with finally cleanup',async()=>{
 const box=accountBox({ok:true,status:200,json:async()=>({actor:{id:'frank'},revision:2})}),calls=[];
 box.fetch=async(url,options)=>{calls.push({url,options});return{ok:true,status:200,json:async()=>({actor:{id:'frank'},revision:2})};};
 await box.send({action:'update'});
 assert.equal(box.writing,0);assert.equal(box.writeEpoch,1);assert.equal(box.writeUncertain,false);assert.equal(calls.length,1);
 assert.equal(calls[0].url,'/api/user-access');assert.equal(calls[0].options.method,'POST');assert(calls[0].options.signal instanceof AbortSignal);assert.equal(calls[0].options.signal.aborted,false);
 assert.deepEqual(JSON.parse(calls[0].options.body),{action:'update',baseRevision:1});
});
void test('actual role refresh removes deleted custom names and old built-in overrides',()=>{
 const text=source('permission-controls.js'),refresh=part(text,'  function refresh(){','  refresh();');
 const values={processCustomRoles:[],processRoleTemplateOverrides:{}};
 const box={roleNames:{staff:'OLD',custom_removed:'REMOVED'},builtInRoleNames:{admin:'ADMIN',staff:'STAFF'},customTemplates:[{id:'custom_removed'}],roleOverrides:{staff:{name:'OLD'}},templates:{},builtInTemplates:{admin:{views:[]},staff:{views:[]}},readStore:(key,fallback)=>values[key]||fallback};
 vm.createContext(box);vm.runInContext(refresh,box);box.refresh();assert.deepEqual(box.roleNames,{admin:'ADMIN',staff:'STAFF'});assert.equal(box.customTemplates.length,0);assert.deepEqual(box.roleOverrides,{});
});
void test('actual form tracker only guards explicitly supplied editing scope and acknowledges saved input',()=>{
 const listeners={},box={window:{},document:{addEventListener:(name,fn)=>listeners[name]=fn}};vm.createContext(box);vm.runInContext(source('navigation-forms.js'),box);
 const input={type:'text',tagName:'INPUT',value:'old',defaultValue:'old',isConnected:true,matches:()=>true};const scope={querySelectorAll:()=>[input]},api=box.window.ProcessNavigationForms;
 listeners.focusin({target:input});input.value='new';listeners.input({target:input});
 assert.equal(api.dirty(),false,'search/filter DOM is not implicitly a business form');assert.equal(api.dirty(scope),true);api.acknowledge(scope);assert.equal(api.dirty(scope),false);
 listeners.compositionstart({target:input});assert.equal(api.composing(),true);listeners.compositionend({target:input});assert.equal(api.composing(),false);
 input.type='file';input.files=[{name:'original.png',size:33,lastModified:1}];assert.equal(api.dirty(scope),true);
});
for(const outcome of ['resolve','reject'])void test('actual BOM stale run '+outcome+' cannot clear new operation busy/error or repaint',async()=>{
 const text=source('bom-workspace.js'),run=part(text,' async function run(fn){',' function selectionAllowed()');let delivery=1;const old=deferred(),fresh=deferred(),events=[];
 const box={busy:false,runSequence:0,readEpoch:0,error:'',lastErrorCode:'',window:{ProcessSync:{captureDelivery:()=>delivery,isCurrentDelivery:owner=>owner===delivery},VersionDraftUI:{updateSync(){}}},document:{querySelector:()=>null,querySelectorAll:()=>[]},paint:()=>events.push('paint'),renderReview:()=>events.push('review'),errorText:e=>e.message,permission:()=>true};vm.createContext(box);vm.runInContext(run,box);
 const first=box.run(()=>old.promise);delivery++;box.runSequence++;box.busy=false;const second=box.run(()=>fresh.promise);
 if(outcome==='reject')old.reject(Error('old-read'));else old.resolve();await first;
 assert.equal(box.busy,true);assert.equal(box.error,'');assert.deepEqual(events,[]);fresh.resolve();await second;assert.equal(box.busy,false);assert.deepEqual(events,['paint','review']);
});
for(const outcome of ['resolve','reject'])void test('actual FQC approval '+outcome+' after delivery change cannot set new error or toast',async()=>{
 const text=source('fqc-master.js'),bind=part(text,'  function bindReview(panel) {','  function refreshReviewUI(panel)');let epoch=1;const read=deferred(),events=[],panel={isConnected:true,querySelector:()=>null};
 const box={sharedStateCurrent:()=>false,reviewReadSequence:0,reviewHTML:()=>'<p>Loading</p>',library:()=>({}),currentReadOwner:predicate=>{const owner=epoch;return()=>epoch===owner&&predicate();},loadShared:()=>read.promise,navigationError:null,refreshReviewUI:()=>events.push('render'),toast:()=>events.push('toast'),displayDraftError:e=>e.message};vm.createContext(box);vm.runInContext(bind,box);const pending=box.bindReview(panel);epoch++;if(outcome==='resolve')read.resolve({});else read.reject(Error('DELIVERY_SUPERSEDED'));await pending;assert.equal(box.navigationError,null);assert.deepEqual(events,[]);
});
void test('actual account malformed successful ACK stays guarded and describes no-resubmit recovery',async()=>{const box=accountBox({ok:true,status:200,json:async()=>({revision:2})});await assert.rejects(box.send({}),/WRITE_RESULT_UNKNOWN_RELOAD_REQUIRED/);assert.equal(box.writeUncertain,true);assert.equal(box.calls,1);});
void test('changed persistent-navigation executable references have coherent new cache versions',()=>{
 const expected={
  'page-draft-merge.js':'20261114-lines-flow-review1',
  'master-page-editor.js':'20261203-lines-stage-review1',
  'master-reference-viewer.js':'20261030-pr5152-integrated1',
  'editor-line-selection.js':'20261110-process-integration2',
  'app.js':'20261203-lines-stage-review1',
  'approval-tabs.js':'20261025-navigation2',
  'bom-workspace.js':'20261105-bom-atomic1',
  'bootstrap.js':'20261120-routine-result-route1',
  'canvas-local.js':'20261127-canvas-recovery',
  'canvas-recovery-store.js':'20261127-canvas-recovery',
  'delivery-navigation.js':'20261201-test-mold',
  'dual-system.js':'20261110-feedback-shell1',
  'effective-version-notice.js':'20261109-explicit-checks1',
  'fqc-master.js':'20261202-fqc-entry',
  'ipqc-ab.js':'20261203-lines-stage-review1',
  'ipqc-c.js':'20261203-lines-stage-review1',
  'iqc-master.js':'20261202-equipment-catalog',
  'master-data.js':'20261203-lines-stage-review1',
  'master-shared-client.js':'20261203-lines-stage-review1',
  'permission-controls.js':'20261029-dispatch-rights1',
  'process-authoring-v3.js':'20261127-canvas-recovery',
  'quality-review-overview.js':'20261101-quality-review-admission1',
  'routine-equipment.js':'20261201-equipment-review',
  'routine-reset.js':'20261130-reset-status',
  'piece-calibration.js':'20261130-report-evidence',
  'piece-calibration.css':'20261130-report-evidence',
  'routine-fqc-page.js':'20261130-item-period',
  'routine-fqc.js':'20261202-fqc-entry',
  'routine-iqc.js':'20261201-test-mold',
  'access-event-reporter.js':'20261106-access-offline3',
  'shared-draft-client.js':'20261203-lines-stage-review1',
  'shared-state.js':'20261203-lines-stage-review1',
  'tooling.js':'20261201-test-mold',
  'user-access.js':'20261115-account-outcome1',
  'navigation-forms.js':'20261025-navigation2',
  'process-ipqc.js':'20261115-ipqc-frequency1',
  'data-safety-ui.js':'20261110-account-priority-candidate',
  'process-equipment.js':'20261126-draft-equipment',
  'process-editor.js':'20261125-machine-reference2',
  'master-review.js':'20261203-lines-stage-review1',
  'process-ipqc.css':'20261114-ipqc-assignment2',
  'process-equipment.css':'20261125-usage-index1',
  'photo-viewer.css':'20261029-photo2',
  'version-draft-ui.js':'20261119-routine-integration1',
  'version-workflow.js':'20261030-access-fusion1',
  'i18n.js':'20261029-photo1',
  'user-access.css':'20261110-account-progress2',
  'user-access-initial-read.js':'20261029-users-load2',
  'web-feedback-entry.js':'20261110-permission-alignment1',
 };
 const html=source('index.html'),references=[...html.matchAll(/(?:data-process-src|src|href)="([^"]+)"/g)].map(match=>match[1]);
 for(const [file,version] of Object.entries(expected))assert.deepEqual(references.filter(value=>value.split('?')[0]===file),[`${file}?v=${version}`],file);
 const ordered=['access-event-reporter.js','shared-draft-client.js','master-shared-client.js','web-feedback-entry.js'];
 for(let i=1;i<ordered.length;i++)assert(references.indexOf(`${ordered[i-1]}?v=${expected[ordered[i-1]]}`)<references.indexOf(`${ordered[i]}?v=${expected[ordered[i]]}`),'reporter and recovery clients remain available before feedback entry');
 assert(source('delivery-navigation.js').includes("navigation-lifecycle.mjs?v=20261104-draft-integration1"));
});

// FQC must not auto-save legacy shared working during departure.
void test('FQC departure never auto-saves legacy shared working',()=>{
 const text=source('fqc-master.js'),expression=part(text,'requiresSave:()=>','saveForDeparture:').slice('requiresSave:'.length).replace(/,$/,'');
 const flow={unsaved:true},box={hostElement:{isConnected:true},control:{libraries:{fqc:{workflow:flow}}},window:{sharedDraftNeedsSave:value=>!!value?.unsaved}};
 vm.createContext(box);const check=vm.runInContext(expression,box);assert.equal(check(),false);flow.unsaved=false;assert.equal(check(),false);flow.unsaved=true;box.hostElement.isConnected=false;assert.equal(check(),false);
});

void test('authoring departure cannot publish local canvas positions or connections',async()=>{
 const text=source('process-authoring-v3.js'),start=text.indexOf('canSaveForDeparture:'),end=text.indexOf(',canLeave:',start),declaration=text.slice(start,end);
 let dirty=true,changed=false,saves=0;
 const box={busy:false,localFailure:false,editorChanged:()=>changed,modalOpen:()=>false,host:{ProcessCanvasLocal:{dirty:()=>dirty},ProcessEditorV2:{interacting:()=>false}},action:async name=>{assert.equal(name,'save');saves++;}};
 vm.createContext(box);const adapter=vm.runInContext('({'+declaration+'})',box);
 assert.equal(adapter.canSaveForDeparture(),false);await adapter.saveForDeparture();assert.equal(saves,0);
 dirty=false;changed=true;assert.equal(adapter.canSaveForDeparture(),false);await adapter.saveForDeparture();assert.equal(saves,0);
 changed=false;assert.equal(adapter.canSaveForDeparture(),true);await adapter.saveForDeparture();assert.equal(saves,1);
});

void test('line-admin departure never auto-saves legacy shared AB/C working',()=>{
 const text=source('master-data.js'),declaration=part(text,'      requiresSave(){','      async saveForDeparture(){').trim().replace(/,$/,'');
 const flow={working:{name:'changed'},saved:{content:{name:'saved'}},active:{content:{name:'active'}}},box={state:{view:'data',dataTab:'line-admin',masterScope:'C'},shared:{flow:scope=>{assert.equal(scope,'C');return flow;}}};
 vm.createContext(box);const adapter=vm.runInContext('({'+declaration+'})',box);assert.equal(adapter.requiresSave(),false);flow.saved.content=flow.working;assert.equal(adapter.requiresSave(),false);box.state.view='editor';assert.equal(adapter.requiresSave(),false);
});
