import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import * as policy from '../public/process/delivery-purpose.mjs';
const source=fs.readFileSync('public/process/shared-state.js','utf8');
const reply=(view='dashboard',id='actor')=>({revision:10,values:{platformUsers:JSON.stringify([{id,role:'staff'}]),dispatchBoard:'{"A":[]}'},identity:{id,role:'staff'},serverProtected:true,deliveryProjection:true,writableKeys:['dispatchBoard'],catalog:{format:'PROCESS_RUNTIME_CATALOG_V1',imported:{products:[]},routing:{lines:[]},lineC:{}},destination:{view,dataTab:null,module:view,system:'process',key:view}});
async function fixture(){class Storage{constructor(){this.items=new Map();}getItem(k){return this.items.get(k)??null;}setItem(k,v){this.items.set(k,String(v));}removeItem(k){this.items.delete(k);}}const pending=[],calls=[],events=[],window={ProcessDeliveryPurpose:policy,addEventListener(){},dispatchEvent:e=>events.push(e.type)},localStorage=new Storage(),sessionStorage=new Storage();let first=true;
 vm.runInNewContext(source,{Storage,localStorage,sessionStorage,window,fetch:(u,o)=>{calls.push({u,o});if(first){first=false;return Promise.resolve(Response.json(reply()));}return new Promise(resolve=>pending.push(resolve));},AbortSignal,URLSearchParams,location:{search:''},CustomEvent:class{constructor(type){this.type=type;}},console,document:{documentElement:{lang:'zh'}},setTimeout:()=>1,clearTimeout(){}});await window.ProcessSync.ready;return{api:window.ProcessSync,pending,calls,events,localStorage};}
void test('staged projection stays private until guarded commit, then changes generation once',async()=>{const f=await fixture(),owner=f.api.captureDelivery(),p=f.api.prepareDestination({view:'player',system:'process',role:'admin'});assert.equal(f.api.destination.view,'dashboard');assert(!f.calls.at(-1).u.includes('role'));f.pending[0](Response.json(reply('player')));const h=await p;assert.equal(f.api.destination.view,'dashboard');assert.equal(f.api.isCurrentDelivery(owner),true);f.api.commitDestination(h);assert.equal(f.api.destination.view,'player');assert.equal(f.api.isCurrentDelivery(owner),false);assert.throws(()=>f.api.commitDestination(h),/DELIVERY_SUPERSEDED/);});
void test('target forbidden403 retains source/session and never invalidates identity',async()=>{const f=await fixture(),p=f.api.prepareDestination({view:'player'});f.pending[0](Response.json({error:'DESTINATION_FORBIDDEN'},{status:403}));await assert.rejects(p,e=>e.status===403);assert.equal(f.api.identity.id,'actor');assert.equal(f.api.destination.view,'dashboard');assert.equal(f.api.requiresReload,false);assert(!f.events.includes('process-delivery-invalidated'));});
void test('session401 invalidates sensitive source and requires normal relogin',async()=>{const f=await fixture(),p=f.api.prepareDestination({view:'player'});f.pending[0](Response.json({error:'LOGIN_REQUIRED'},{status:401}));await assert.rejects(p,e=>e.status===401);assert.equal(f.api.identity,null);assert.equal(f.api.destination,null);assert.equal(f.api.requiresReload,true);assert(f.events.includes('process-delivery-invalidated'));});
void test('new unsaved write while preparing cannot be discarded by commit',async()=>{const f=await fixture(),p=f.api.prepareDestination({view:'player'});f.pending[0](Response.json(reply('player')));const h=await p;f.localStorage.setItem('dispatchBoard','{"A":["UNSAVED"]}');assert.throws(()=>f.api.commitDestination(h),/UNSAVED_CHANGES/);assert.equal(f.api.destination.view,'dashboard');assert.equal(f.localStorage.getItem('dispatchBoard'),'{"A":["UNSAVED"]}');});
void test('same-id identity generation change refuses earlier handle',async()=>{const f=await fixture(),p=f.api.prepareDestination({view:'player'});f.pending[0](Response.json(reply('player')));const h=await p;f.api.setPlatformIdentity({id:'actor',role:'staff'});assert.throws(()=>f.api.commitDestination(h),/DELIVERY_SUPERSEDED/);assert.equal(f.api.requiresReload,true);});
void test('abort before commit preserves source and never installs prepared data',async()=>{const f=await fixture(),c=new AbortController(),p=f.api.prepareDestination({view:'player'},c.signal);f.pending[0](Response.json(reply('player')));const h=await p;c.abort();assert.throws(()=>f.api.commitDestination(h),/DELIVERY_SUPERSEDED/);assert.equal(f.api.destination.view,'dashboard');});
void test('old refresh completing after a target commit cannot replace new projection',async()=>{const f=await fixture(),refresh=f.api.refresh(),p=f.api.prepareDestination({view:'player'});f.pending[1](Response.json(reply('player')));f.api.commitDestination(await p);f.pending[0](Response.json(reply('dashboard')));await refresh;assert.equal(f.api.destination.view,'player');});
void test('malformed projection and409 preserve source without invented retry',async()=>{for(const bad of ['malformed','revision']){const f=await fixture(),p=f.api.prepareDestination({view:'player'});const body=reply('player');body.catalog=null;f.pending[0](bad==='malformed'?Response.json(body):Response.json({error:'BOOTSTRAP_REVISION_CHANGED'},{status:409}));await assert.rejects(p);assert.equal(f.calls.length,2);assert.equal(f.api.destination.view,'dashboard');assert.equal(f.api.identity.id,'actor');}});

void test('navigation identity evidence crosses only verified same-session commits, never arbitrary same-id objects',async()=>{
 const f=await fixture(),original=f.api.identity,epoch=f.api.identityGeneration();
 assert.equal(f.api.isNavigationIdentityCurrent({...original},epoch),false);
 for(const view of ['player','dashboard']){const next=f.api.prepareDestination({view});f.pending.at(-1)(Response.json(reply(view)));const handle=await next;assert.equal(f.api.identity===original,view==='player');f.api.commitDestination(handle);assert.equal(f.api.isNavigationIdentityCurrent(original,epoch),true);}
 const verified=f.api.identity;f.api.identity={...verified};assert.equal(f.api.isNavigationIdentityCurrent(original,epoch),false);f.api.identity=verified;
 f.api.setPlatformIdentity({id:'actor',role:'staff'});assert.equal(f.api.isNavigationIdentityCurrent(original,epoch),false);
});
void test('denied, malformed and aborted targets cannot grant navigation identity evidence',async()=>{
 for(const kind of ['denied','malformed','abort']){const f=await fixture(),original=f.api.identity,epoch=f.api.identityGeneration(),controller=new AbortController(),next=f.api.prepareDestination({view:'player'},controller.signal),body=reply('player'),candidate=body.identity;
  if(kind==='malformed')body.catalog=null;f.pending.at(-1)(Response.json(kind==='denied'?{error:'FORBIDDEN'}:body,{status:kind==='denied'?403:200}));
  if(kind==='abort'){const handle=await next;controller.abort();assert.throws(()=>f.api.commitDestination(handle));}else await assert.rejects(next);
  assert.equal(f.api.identity,original);assert.equal(f.api.isNavigationIdentityCurrent(candidate,epoch),false);
 }
});
void test('verified current refresh keeps navigation lineage, logout and foreign actor do not',async()=>{
 const f=await fixture(),original=f.api.identity,epoch=f.api.identityGeneration(),refresh=f.api.refresh();f.pending.at(-1)(Response.json(reply()));await refresh;assert.notEqual(f.api.identity,original);assert.equal(f.api.isNavigationIdentityCurrent(original,epoch),true);
 const foreign=f.api.prepareDestination({view:'player'});f.pending.at(-1)(Response.json(reply('player','B')));await assert.rejects(foreign);assert.equal(f.api.isNavigationIdentityCurrent(original,epoch),false);
});

void test('a restored route refreshes just the approved current catalog and keeps newer selection through a late entry read',async()=>{
 const f=await fixture(),identity=f.api.identity,destination=f.api.destination,owner=f.api.captureDelivery(),writes=f.api.writableKeys;
 const older=f.api.refresh(),first=f.api.refreshApprovedCatalog(11),second=f.api.refreshApprovedCatalog(11);
 const newest=reply();newest.revision=13;newest.catalog.routing.lines=[{code:'C',stages:[{code:'C-RESTORED'}]}];newest.values.dispatchBoard='{"C":["NEW"]}';
 f.pending[2](Response.json(newest));await second;
 assert.equal(f.api.identity,identity);assert.equal(f.api.destination,destination);assert.equal(f.api.isCurrentDelivery(owner),true);assert.equal(f.api.revision,10);assert.equal(f.api.writableKeys,writes);assert.equal(f.localStorage.getItem('dispatchBoard'),'{"A":[]}');
 const stale=reply();stale.revision=12;f.pending[1](Response.json(stale));await first;f.pending[0](Response.json(reply()));await older;
 assert.equal(f.api.catalogRevision,13);assert.equal(f.api.catalog.routing.lines[0].stages[0].code,'C-RESTORED');
 assert.equal(f.calls.length,4);assert(f.calls.every(call=>!call.o.method||call.o.method==='GET'));
});
void test('a catalog refresh refuses stale, foreign-destination and revoked deliveries',async()=>{
 for(const fault of ['old','other-destination','changed-page','identity']){
  const f=await fixture(),before=f.api.catalog,p=f.api.refreshApprovedCatalog(11);
  if(fault==='changed-page'){const navigation=f.api.prepareDestination({view:'player'});f.pending[1](Response.json(reply('player')));f.api.commitDestination(await navigation);}
  const result=fault==='other-destination'?reply('player'):fault==='identity'?reply('dashboard','other'):reply();result.revision=fault==='old'?10:11;
  f.pending[0](Response.json(result));await assert.rejects(p);
  if(fault==='old'||fault==='other-destination')assert.equal(f.api.catalog,before);
  if(fault==='changed-page')assert.equal(f.api.destination.view,'player');
  if(fault==='identity')assert.equal(f.api.requiresReload,true);
 }
});
