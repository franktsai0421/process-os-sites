import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {webcrypto} from 'node:crypto';
const root=process.env.PROCESS_RECOVERY_SOURCE||process.cwd(),source=fs.readFileSync(path.join(root,'public/process/shared-draft-client.js'),'utf8'),tick=()=>new Promise(r=>setImmediate(r));
const patch=(field,value)=>({op:'set',path:['items',{id:'synthetic'},field],value});
const ack=(c,extra={})=>({receipt:{operationId:c.operationId,generation:c.generation,revision:1,savedId:null,caseId:null,unchanged:false,...extra}}),response=(body,status=200)=>Response.json(body,{status});
function fixture(send){const memory=new Map(),calls=[],sync={identity:{id:'A'},requiresReload:false},window={ProcessSync:sync};vm.runInNewContext(source,{window,document:{documentElement:{lang:'zh'}},fetch:async(url,options)=>{calls.push({url,options});return send(url,options);},crypto:webcrypto,AbortController,setTimeout,clearTimeout,sessionStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}});const create=channel=>window.createSharedDraftClient({endpoint:'/api/process-authoring/workflow?caseMetadata=1'+(channel?'&channel=canvas':''),actorId:'A',headers:()=>({})});return{memory,calls,sync,window,main:create(false),canvas:create(true)};}
for(const invalid of ['missing','wrong-id','wrong-generation','revision','savedId','caseId','unchanged'])void test('invalid '+invalid+' receipt retains exact unknown bytes and cannot unblock Save',async()=>{
 let command,phase='lost';const f=fixture((_url,o)=>{if(o.body){command=JSON.parse(o.body).command;throw Error('lost');}if(phase==='lost')return response({error:'UNAVAILABLE'},503);const result=ack(command);if(invalid==='missing')delete result.receipt;else if(invalid==='wrong-id')result.receipt.operationId='another';else if(invalid==='wrong-generation')result.receipt.generation='another';else if(invalid==='revision')result.receipt.revision='1';else delete result.receipt[invalid];return response(result);});
 await assert.rejects(f.main.command('g','apply',{patches:[patch('name','local')]}),/RESULT_UNKNOWN/);const bytes=[...f.memory];phase='invalid';await assert.rejects(f.main.resolveUnknown(),/INVALID_OPERATION_RECEIPT/);assert.deepEqual([...f.memory],bytes);assert(f.main.hasUnknown());assert(f.main.hasSyncFailures());await assert.rejects(f.main.command('g','save'));assert.equal(f.calls.filter(c=>c.options.body).length,1);
});
for(const status of [403,404,503])void test('receipt '+status+' preserves sent operation without replay',async()=>{const f=fixture((_u,o)=>{if(o.body)throw Error('lost');return response({error:'LOOKUP_FAILED'},status);});await assert.rejects(f.main.command('g','apply',{patches:[patch('name','retained')]}),/RESULT_UNKNOWN/);const bytes=[...f.memory];await assert.rejects(f.main.resolveUnknown(),e=>e.status===status);assert.deepEqual([...f.memory],bytes);assert(f.main.hasUnknown());assert.equal(f.calls.filter(c=>c.options.body).length,1);});
void test('malformed successful POST is not ACK; valid bound receipt recovers the one operation',async()=>{let c;const f=fixture((_u,o)=>o.body?(c=JSON.parse(o.body).command,response({ok:true})):response(ack(c)));const result=await f.main.command('g','apply',{patches:[patch('name','local')]});assert.equal(result.recovered,true);assert(!f.main.hasUnknown());assert(!f.main.hasSyncFailures());assert.deepEqual(f.calls.map(c=>c.options.method),['POST','GET']);});
void test('review actions may rotate generation; Begin remains control-only',async()=>{const f=fixture((_u,o)=>{const body=JSON.parse(o.body);return response(body.action==='begin'?{control:{workflow:{generation:'new'}}}:ack(body.command,{generation:'rotated'}));});await f.main.begin();for(const action of ['approve','return','withdraw'])await f.main.command('g',action,{caseId:'case'});assert(!f.main.hasUnknown());assert.equal(f.calls.length,4);});
void test('two endpoint unknowns recover independently; only matching explicit cancellation discards newly blocked form',async()=>{
 const held=new Map();let ready=false;const f=fixture((u,o)=>{if(o.body){const c=JSON.parse(o.body).command;held.set(c.operationId,c);throw Error('lost');}const id=new URL('https://fixture.invalid'+u).searchParams.get('operationId');return ready?response(ack(held.get(id))):response({error:'UNAVAILABLE'},503);});
 await assert.rejects(f.canvas.command('g','apply',{patches:[patch('x',30)]}),/RESULT_UNKNOWN/);assert(!f.main.hasUnknown());await assert.rejects(f.main.command('g','apply',{patches:[patch('name','first')]}),/RESULT_UNKNOWN/);const originals=[...f.memory];
 await assert.rejects(f.main.command('g','apply',{patches:[patch('name','second')]}),e=>e.message==='PREVIOUS_OPERATION_UNKNOWN'&&e.notSent===true);assert.equal(f.calls.filter(c=>c.options.body).length,2);assert.deepEqual([...f.memory],originals);assert.equal(f.main.discardRejected([patch('name','').path]),false);
 ready=true;await f.canvas.resolveUnknown();assert(f.main.hasUnknown());await f.main.resolveUnknown();assert(!f.window.sharedDraftAccountState().unknown);assert(f.window.sharedDraftAccountState().failed);assert.equal(f.main.discardRejected([patch('other','').path]),false);assert.equal(f.main.discardRejected([patch('name','').path]),true);assert(!f.window.sharedDraftAccountState().failed);await f.main.flush();
});
void test('late duplicate old receipt retires only its captured operation, never a newer unknown',async()=>{
 const held=new Map(),lookups=[];let mode='initial';const f=fixture((u,o)=>{if(o.body){const c=JSON.parse(o.body).command;held.set(c.operationId,c);throw Error('lost');}const id=new URL('https://fixture.invalid'+u).searchParams.get('operationId');if(mode==='defer')return new Promise(resolve=>lookups.push(()=>resolve(response(ack(held.get(id))))));return response({error:'UNAVAILABLE'},503);});
 await assert.rejects(f.main.command('g','apply',{patches:[patch('name','first')]}),/RESULT_UNKNOWN/);mode='defer';const a=f.main.resolveUnknown(),b=f.main.resolveUnknown();await tick();assert.equal(lookups.length,2);lookups[0]();await a;mode='initial';await assert.rejects(f.main.command('g','apply',{patches:[patch('name','new')]}),/RESULT_UNKNOWN/);const bytes=[...f.memory];lookups[1]();await b;assert.deepEqual([...f.memory],bytes);assert(f.main.hasUnknown());assert(f.main.hasSyncFailures());assert.equal(f.calls.filter(c=>c.options.body).length,2);
});

// Fake-clock latency tolerance, not wall-clock/network performance. Production
// transport and AbortSignal run unchanged; no real timeouts or business server.
function deadlineFixture(endpoint){
 let now=0,next=0;const timers=new Map(),memory=new Map(),calls=[],sync={identity:{id:'A'},requiresReload:false},window={ProcessSync:sync};
 const setTimer=(fn,ms)=>{const id=++next;timers.set(id,{at:now+ms,fn});return id;};
 const fetch=(url,options)=>new Promise((resolve,reject)=>{const call={url,options,at:now,settled:false,aborted:false};calls.push(call);const abort=()=>{call.aborted=true;if(call.settled)return;call.settled=true;reject(Object.assign(Error('deadline'),{name:'AbortError'}));};options.signal.addEventListener('abort',abort,{once:true});call.respond=(body,status=200)=>{if(call.settled)return false;call.settled=true;options.signal.removeEventListener('abort',abort);resolve(response(body,status));return true;};if(options.signal.aborted)abort();});
 vm.runInNewContext(source,{window,document:{documentElement:{lang:'zh'}},fetch,crypto:webcrypto,AbortController,setTimeout:setTimer,clearTimeout:id=>timers.delete(id),sessionStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}});
 const client=window.createSharedDraftClient({endpoint,actorId:'A',headers:()=>({})});
 async function advance(ms){const until=now+ms;while(true){const due=[...timers].filter(([,t])=>t.at<=until).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!due)break;now=due[1].at;timers.delete(due[0]);due[1].fn();await tick();}now=until;await tick();}
 return{client,memory,calls,sync,advance,now:()=>now,command:()=>JSON.parse(calls[0].options.body).command};
}
const observe=promise=>{const result={settled:false};result.done=promise.then(value=>Object.assign(result,{settled:true,value}),error=>Object.assign(result,{settled:true,error}));return result;};
for(const endpoint of ['/api/process-authoring/workflow?caseMetadata=1','/api/process-authoring/workflow?channel=canvas&caseMetadata=1'])for(const delay of [15001,44999])void test('authoring bound ACK at '+delay+'ms survives original15s deadline '+endpoint,async()=>{
 const f=deadlineFixture(endpoint),result=observe(f.client.command('g','apply',{patches:[patch('x',32)]}));await tick();const command=f.command(),stored=[...f.memory];await f.advance(delay);assert.equal(f.calls[0].aborted,false);assert.equal(result.settled,false);assert.deepEqual([...f.memory],stored);assert.equal(f.calls.length,1);f.calls[0].respond(ack(command));await result.done;assert.equal(result.error,undefined);assert.equal(result.value.receipt.operationId,command.operationId);assert(!f.client.hasUnknown());assert.equal(f.memory.size,0);assert.equal(f.calls.length,1);
});
void test('authoring45s abort retains command; receipt404 and late response never auto repeat or falsely ACK',async()=>{
 const f=deadlineFixture('/api/process-authoring/workflow?caseMetadata=1&channel=canvas'),result=observe(f.client.command('g','apply',{patches:[patch('x',40)]}));await tick();const command=f.command(),stored=[...f.memory];await f.advance(44999);assert.equal(f.calls.length,1);assert.equal(result.settled,false);await f.advance(1);assert.equal(f.calls[0].aborted,true);assert.deepEqual(f.calls.map(c=>c.options.method),['POST','GET']);assert(new URL('https://fixture.invalid'+f.calls[1].url).searchParams.get('operationId')===command.operationId);assert.deepEqual([...f.memory],stored);f.calls[1].respond({error:'OPERATION_NOT_FOUND'},404);await result.done;assert.match(result.error.message,/RESULT_UNKNOWN/);assert(f.client.hasUnknown());assert.deepEqual([...f.memory],stored);assert.equal(f.calls[0].respond(ack(command,{operationId:'late-wrong-id'})),false);assert.deepEqual([...f.memory],stored);await assert.rejects(f.client.command('g','apply',{patches:[patch('x',41)]}),/PREVIOUS_OPERATION_UNKNOWN/);assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);assert.deepEqual([...f.memory],stored);
});
void test('authoring deadline may recover only through matching receipt, never another POST',async()=>{
 const f=deadlineFixture('/api/process-authoring/workflow'),result=observe(f.client.command('g','apply',{patches:[patch('x',44)]}));await tick();const command=f.command();await f.advance(45000);assert.equal(f.calls[0].aborted,true);await f.advance(5000);assert.equal(result.settled,false);f.calls[1].respond(ack(command));await result.done;assert.equal(result.error,undefined);assert.equal(result.value.recovered,true);assert(!f.client.hasUnknown());assert.equal(f.memory.size,0);assert.deepEqual(f.calls.map(c=>c.options.method),['POST','GET']);
});
for(const invalid of ['operationId','generation'])void test('delayed wrong '+invalid+'200 at20s remains unknown after failed lookup',async()=>{
 const f=deadlineFixture('/api/process-authoring/workflow?channel=canvas'),result=observe(f.client.command('g','apply',{patches:[patch('x',45)]}));await tick();const command=f.command(),stored=[...f.memory];await f.advance(20000);assert.equal(f.calls[0].aborted,false);f.calls[0].respond(ack(command,{[invalid]:'wrong'}));await tick();assert.deepEqual(f.calls.map(c=>c.options.method),['POST','GET']);f.calls[1].respond({error:'UNAVAILABLE'},503);await result.done;assert.match(result.error.message,/RESULT_UNKNOWN/);assert(f.client.hasUnknown());assert.deepEqual([...f.memory],stored);assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
});
void test('actor change during extended authoring wait cannot ACK the original unknown',async()=>{
 const f=deadlineFixture('/api/process-authoring/workflow'),result=observe(f.client.command('g','apply',{patches:[patch('x',48)]}));await tick();const command=f.command(),stored=[...f.memory];await f.advance(20000);f.sync.identity={id:'B'};f.calls[0].respond(ack(command));await result.done;assert.match(result.error.message,/ACCOUNT_CHANGED/);assert(f.client.hasUnknown());assert.deepEqual([...f.memory],stored);assert.equal(f.calls.length,1);
});
for(const endpoint of ['/api/quality-master/workflow','/api/iqc/workflow','/api/ipqc-ab/workflow','/api/ipqc-c/workflow','/api/tooling/workflow','/api/routine-equipment/workflow','/api/master-data/workflow','/api/bom/workflow','/api/process-authoring/workflow-extra','https://fixture.invalid/api/process-authoring/workflow','//fixture.invalid/api/process-authoring/workflow'])void test('other or noncanonical endpoint keeps15s mutation deadline '+endpoint,async()=>{
 const f=deadlineFixture(endpoint),result=observe(f.client.command('g','apply',{patches:[patch('name','retained')]}));await tick();const stored=[...f.memory];await f.advance(14999);assert.equal(f.calls[0].aborted,false);await f.advance(1);assert.equal(f.calls[0].aborted,true);assert.deepEqual(f.calls.map(c=>c.options.method),['POST','GET']);f.calls[1].respond({error:'OPERATION_NOT_FOUND'},404);await result.done;assert.match(result.error.message,/RESULT_UNKNOWN/);assert.deepEqual([...f.memory],stored);assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
});
for(const endpoint of ['/api/process-authoring/workflow?channel=canvas','/api/iqc/workflow'])void test('GET deadline remains45s '+endpoint,async()=>{
 const f=deadlineFixture(endpoint),result=observe(f.client.read());await tick();await f.advance(44999);assert.equal(f.calls[0].aborted,false);assert.equal(result.settled,false);await f.advance(1);await result.done;assert.equal(result.error.name,'AbortError');assert.deepEqual(f.calls.map(c=>c.options.method),['GET']);assert.equal(f.memory.size,0);assert(!f.client.hasUnknown());
});
void test('changed integrated client, modules and stylesheets cache tags are explicitly versioned',()=>{
 const html=fs.readFileSync(path.join(root,'public/process/index.html'),'utf8');
 const references=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match=>match[1]);
 const versions={
  'process-editor.js':'20261125-machine-reference2',
  'version-draft-ui.js':'20261119-routine-integration1',
  'version-draft-ui.css':'20261112-quality-integration1',
  'canvas-approved-history.js':'20261110-account-pages1',
  'page-draft-merge.js':'20261114-lines-flow-review1',
  'master-page-transfer.js':'20261203-lines-stage-review1',
  'master-page-approved-history.js':'20261203-lines-stage-review1',
  'master-page-editor.js':'20261203-lines-stage-review1',
  'local-draft-recovery.js':'20261103-fqc-generation1',
  'shared-draft-client.js':'20261203-lines-stage-review1',
  'process-authoring-v3.js':'20261127-canvas-recovery',
  'process-ipqc.js':'20261115-ipqc-frequency1',
  'effective-version-notice.js':'20261109-explicit-checks1',
  'fqc-master.js':'20261202-fqc-entry',
  'iqc-master.js':'20261202-equipment-catalog',
  'ipqc-c.js':'20261203-lines-stage-review1',
  'fqc-master.css':'20261126-full-item-code1',
  'tooling.js':'20261201-test-mold',
  'tooling.css':'20261201-test-mold',
  'ipqc-ab.js':'20261203-lines-stage-review1',
  'routine-equipment.js':'20261201-equipment-review',
  'process-equipment.js':'20261126-draft-equipment',
  'app.js':'20261203-lines-stage-review1',
  'bom-workspace.js':'20261105-bom-atomic1',
  'master-admin-ui.js':'20261203-lines-stage-review1',
  'master-shared-client.js':'20261203-lines-stage-review1',
  'master-data.js':'20261203-lines-stage-review1',
 };
 for(const [asset,version]of Object.entries(versions))assert.deepEqual(references.filter(value=>value.split('?')[0]===asset),[asset+'?v='+version]);
});
for(const action of ['save','begin'])void test('authoring '+action+' retains its original response contract during30s tolerance',async()=>{
 const f=deadlineFixture('/api/process-authoring/workflow?caseMetadata=1'),result=observe(action==='begin'?f.client.begin():f.client.command('g','save'));await tick();const body=JSON.parse(f.calls[0].options.body);await f.advance(30000);assert.equal(f.calls[0].aborted,false);assert.equal(result.settled,false);f.calls[0].respond(action==='begin'?{control:{workflow:{generation:'new'}}}:ack(body.command,{savedId:'saved'}));await result.done;assert.equal(result.error,undefined);assert.equal(action==='begin'?result.value.control.workflow.generation:result.value.receipt.savedId,action==='begin'?'new':'saved');assert.equal(f.calls.length,1);assert.equal(f.memory.size,0);
});
for(const action of ['submit','withdraw','approve','return'])void test('authoring '+action+' waits beyond45s and aborts only at180s without replay',async()=>{
 const f=deadlineFixture('/api/process-authoring/workflow?caseMetadata=1'),result=observe(f.client.command('g',action,{caseId:'case',savedId:'saved',expectedRevision:1}));await tick();
 if(action==='submit'){f.calls[0].respond({permissions:{submit:true},otherReviewerAvailable:true});await tick();}
 const call=f.calls.find(c=>c.options.method==='POST'),command=JSON.parse(call.options.body).command,stored=[...f.memory];
 await f.advance(179999);assert.equal(call.aborted,false);assert.equal(result.settled,false);assert.deepEqual([...f.memory],stored);
 await f.advance(1);assert.equal(call.aborted,true);const lookup=f.calls.at(-1);assert.equal(lookup.options.method,'GET');assert(lookup.url.includes('operationId='+command.operationId));assert(lookup.url.includes('accessEvent=1'));
 lookup.respond({error:'OPERATION_NOT_FOUND'},404);await result.done;assert.match(result.error.message,/RESULT_UNKNOWN/);assert.equal(f.client.operationInfo().operationId,command.operationId);assert.deepEqual([...f.memory],stored);
 const inquiry=observe(f.client.retryUnknown());await tick();f.calls.at(-1).respond({...ack(command,{generation:'rotated'}),operationAction:action});await inquiry.done;assert.equal(inquiry.error,undefined);assert(!f.client.hasUnknown());assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
});
