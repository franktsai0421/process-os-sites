const assert = require('node:assert/strict');
const test = require('node:test');
const fixture = require('../scripts/test-master-page-runtime.cjs');

const gates = ['lines.view','lines.create','lines.edit','lines.delete','lines.save',
  'lines.submit','lines.withdraw','lines.approve','lines.return','lines.exchange',
  'master.import','master.export','master.delete','approval.approve'];
const url = '?scope=LINES&caseMetadata=1';
function stateRow(f) {
  return f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
}
async function changeUser(f, update) {
  const state = await f.core.readState();
  const users = JSON.parse(state.values.platformUsers);
  update(users[0]);
  await f.install({...state.values, platformUsers:JSON.stringify(users)}, state.revision + 1);
}
async function route(f, query = url) {
  return f.route.GET(new Request(f.base + '/api/master/pages' + query, {headers:{cookie:f.cookies.writer}}));
}
async function denied(response, status) {
  assert.equal(response.status, status);
  const body = await response.json();
  assert.equal(body.error, status === 401 ? 'LOGIN_REQUIRED' : 'FORBIDDEN');
  assert.equal(body.control, undefined);
  assert.equal(body.permissions, undefined);
}

for (const records of [false,true]) {
  test('LINES phase agrees with authority and rejects changed credentials ' + records, async t => {
    const f = await fixture(records); t.after(() => f.close());
    for (const [i,mode] of ['normal','restricted','disabled','epoch','deleted'].entries()) {
      if (i) await changeUser(f,user => {
        if (mode === 'restricted') {
          user.accessOverrides['lines.create'] = false;
          user.accessOverrides['lines.approve'] = false;
        }
        user.enabled = mode !== 'disabled';
        user.authEpoch = mode === 'epoch' ? 2 : 1;
        if(mode === 'deleted')user.deletedAt = '2026-10-01';
      });
      const selected = await f.core.readState(),request = await f.request('LINES');
      const phase = await f.core.createLinesPagePermissionPhase(request,selected);
      for (const key of gates) assert.equal(phase.allowed(key),await f.core.can(request,selected,key),mode+' '+key);
      if(['disabled','epoch','deleted'].includes(mode)){
        assert.equal(phase.actor,null);assert.equal(await phase.current(),false);
        await denied(await route(f),403);
      }else{
        assert.equal(phase.actor.id,'writer');assert.equal(await phase.current(),true);
        request.headers.set('Cookie',f.cookies.reviewer);
        assert.equal(await phase.current(),false);
      }
    }
    for(const suffix of ['/api/master/workflow?scope=LINES','/api/master/pages?scope=AB',
      '/api/master/pages?scope=LINES&scope=C','/api/master/pages?scope=C','/api/ipqc-c']) {
      await assert.rejects(f.core.createLinesPagePermissionPhase(new Request(f.base+suffix),await f.core.readState()),/INVALID_PERMISSION_PHASE/);
    }
  });
}

test('HEAD uses the LINES read phase, including role and session fences', async t => {
  const f = await fixture(true);
  t.after(() => f.close());
  const request = new Request(f.base + '/api/master/pages' + url, {
    method: 'HEAD', headers: { cookie: f.cookies.writer },
  });
  const before = stateRow(f);
  const state = await f.core.readState();
  const phase = await f.core.createLinesPagePermissionPhase(request, state);
  assert.equal(phase.actor.id, 'writer');
  for (const key of gates) assert.equal(phase.allowed(key), await f.core.can(request, state, key));
  assert.equal(await phase.current(), true);
  assert.deepEqual(stateRow(f), before);
  await changeUser(f, user => { user.accessOverrides['lines.view'] = false; });
  assert.equal(await phase.current(), false);

  const updated = await f.core.createLinesPagePermissionPhase(request, await f.core.readState());
  assert.equal(updated.actor.id, 'writer');
  assert.equal(updated.allowed('lines.view'), false);
  f.revoke();
  assert.equal(await updated.current(), false);
  const refused = await f.core.createLinesPagePermissionPhase(request, await f.core.readState());
  assert.equal(refused.actor, null);
  assert.equal(await refused.current(), false);
});

test('denied initial view and expired session return no business content', async t => {
  for (const type of ['disabled','expired','revoked']){
    const f=await fixture(true);t.after(()=>f.close());
    if(type==='disabled')await changeUser(f,user=>{user.enabled=false;});
    if(type==='revoked')f.revoke();
    const savedNow=Date.now,master=JSON.parse(stateRow(f).values).__processRecords.values.masterDataControl,gets=[];
    const get=f.bucket.get.bind(f.bucket);f.bucket.get=async key=>{gets.push(key);return get(key);};
    if(type==='expired')Date.now=()=>savedNow()+9*60*60*1000;
    try{await denied(await route(f),403);assert(!gets.includes(master.key));}
    finally{Date.now=savedNow;}
  }
});

test('session revocation, expiry, authority removal and unrelated updates during records hydration', async t => {
  for(const kind of ['revoked','expired','disabled','role','unrelated']){
    const f=await fixture(true);t.after(()=>f.close());const savedNow=Date.now;
    const master=JSON.parse(stateRow(f).values).__processRecords.values.masterDataControl;
    const get=f.bucket.get.bind(f.bucket);let fired=false;
    f.bucket.get=async key=>{
      const value=await get(key);
      if(key===master.key&&!fired){
        fired=true;
        if(kind==='revoked')f.revoke();
        if(kind==='expired')Date.now=()=>savedNow()+9*60*60*1000;
        if(kind==='disabled')await changeUser(f,user=>{user.enabled=false;});
        if(kind==='role')await changeUser(f,user=>{user.accessOverrides['lines.view']=false;});
        if(kind==='unrelated'){
          const state=await f.core.readState();await f.install({...state.values,sentinel:JSON.stringify('unrelated concurrent value')},state.revision+1);
        }
      }
      return value;
    };
    try{
      const response=await route(f);assert(fired,kind);
      if(kind==='unrelated'){assert.equal(response.status,200);assert.equal((await response.json()).control.page,'LINES');}
      else await denied(response,403);
    }finally{Date.now=savedNow;}
  }
});

test('LINES rechecks after projection and after immutable encoding, before its CAS', async t=>{
  const read=await fixture(true);t.after(()=>read.close());
  const adapter=read.load('lib/master-page-workflow.ts').masterPageWorkflowAdapter('LINES');
  const parse=adapter.parse;let projected=false;
  adapter.parse=(...args)=>{const result=parse(...args);read.revoke();projected=true;return result;};
  const selected=read.load('lib/versioned-shared-workflow.ts').versionedWorkflowRoute(adapter);
  await denied(await selected.GET(await read.request('LINES',undefined,'writer','&caseMetadata=1')),403);
  assert(projected);
  const write=await fixture(true);t.after(()=>write.close());const control=await write.begin('LINES'),before=stateRow(write);
  const name=['AB','lines',{id:'line-A'},'name'],command=write.save(control,[{
    patches:[{op:'set',path:name,value:'Authorized before encode'}],guards:[{path:name,value:'A'}]
  }]);
  let encoded=false;write.putHook(()=>{encoded=true;write.revoke();});
  await denied(await write.route.POST(await write.request('LINES',{command},'writer','&caseMetadata=1')),401);
  assert(encoded);assert.deepEqual(stateRow(write),before);
});
