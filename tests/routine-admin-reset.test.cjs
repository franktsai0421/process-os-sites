const {test}=require('node:test'),assert=require('node:assert/strict'),fixture=require('../scripts/fqc-apply-fixture.cjs'),a=require('../scripts/routine-reset-authority-fixture.cjs');
async function setup(t){
 const f=await fixture();t.after(()=>f.close());
 await f.mutate(v=>{const u=JSON.parse(v.platformUsers)[0];u.authMode='platform';u.accessOverrides={...u.accessOverrides,'routine.view':true,'routine.edit':true,'routine.settings':true,'routine.delete':true,'iqc.view':true};v.platformUsers=JSON.stringify(['frank','admin-two','staff','disabled'].map(id=>({...u,id,name:id==='staff'?'ADMIN FRANK':id,role:id==='staff'?'staff':'admin',enabled:id!=='disabled'})));const q=JSON.parse(v.qualityMasterControl);q.libraries.fqc.versions[0].createdAt=q.libraries.fqc.versions[0].updatedAt='2026-01-01T00:00:00+07:00';v.qualityMasterControl=JSON.stringify(q);v.routineFqcEnabled='1';v.routineFqcControl=JSON.stringify(f.load('lib/routine-fqc.ts').emptyRoutine());v.routineIqcControl=JSON.stringify(f.load('lib/routine-iqc-workflow.ts').readRoutineIqc({revision:0,values:{}}));});
 const {siteOwnerIdSha256,...old}=JSON.parse(a.enable(f));const config={...old,version:2,authorization:'application-admin'};f.env.PROCESS_ROUTINE_RESET_ACTIVATION=JSON.stringify(config);
 const cookie=async(id,demo=false)=>f.core.sessionCookie(new Request(a.origin),await f.core.demoSession(new Request(a.origin),id,demo,1)).split(';')[0];
 async function call(scope,id,body,overrides={}){const method=body?'POST':'GET';const r=await f.load('app/api/routine-reset/route.ts')[method](new Request((overrides.urlOrigin||a.origin)+'/api/routine-reset?scope='+scope+(body?'':'&capability=1'),{method,headers:{origin:a.origin,'content-type':'application/json',cookie:id?await cookie(id):'',...overrides.headers},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,body:await r.json()};}
 return {f,config,cookie,call};
}
for(const scope of ['fqc','iqc'])for(const actor of ['frank','admin-two'])test(scope+' '+actor+' reset uses app Admin without Sites enrollment and preserves other module',async t=>{
 const s=await setup(t),before=await s.f.core.readState(),peer=scope==='fqc'?'routineIqcControl':'routineFqcControl';
 const cap=await s.call(scope,actor);assert.equal(cap.status,200);assert.equal(cap.body.available,true);assert.equal(cap.body.actorId,actor);
 const b={id:crypto.randomUUID(),scope,confirm:'RESET '+scope.toUpperCase(),irreversibleAck:true,reason:'synthetic Admin test',pendingCount:0,revision:before.revision};
 assert.equal((await s.call(scope,actor,b)).status,200);const after=await s.f.core.readState();assert.equal(after.values[peer],before.values[peer]);for(const[k,v]of Object.entries(before.values))if(k!==(scope==='fqc'?'routineFqcControl':'routineIqcControl'))assert.equal(after.values[k],v);
 const raw=JSON.parse(after.values[scope==='fqc'?'routineFqcControl':'routineIqcControl']);assert.equal(raw.resetLedger.entries.at(-1).actorId,actor);
});
test('non-Admin, anonymous, disabled and forged role/name denied for direct POST',async t=>{const s=await setup(t),before=await s.f.core.readState();for(const id of ['staff','disabled','']){const b={id:crypto.randomUUID(),scope:'fqc',confirm:'RESET FQC',irreversibleAck:true,reason:'synthetic',pendingCount:0,revision:before.revision};assert.equal((await s.call('fqc',id,b,{headers:{'x-process-admin-id':'frank','oai-authenticated-user-id':'frank','x-role':'admin'}})).status,403);}assert.deepEqual(await s.f.core.readState(),before);});
test('Admin activation fails closed for target, lineage, expiry, scope, missing module permission and CSRF',async t=>{const s=await setup(t),before=await s.f.core.readState();for(const patch of [{projectId:'other'},{dbTarget:'f'.repeat(64)},{transferId:'other'},{expiresAt:'2000-01-01Z'},{authorization:'anyone'},{scopes:{fqc:false,iqc:true}}]){s.f.env.PROCESS_ROUTINE_RESET_ACTIVATION=JSON.stringify({...s.config,...patch});assert.equal((await s.call('fqc','admin-two')).body.available,false);}s.f.env.PROCESS_ROUTINE_RESET_ACTIVATION=JSON.stringify(s.config);const b={id:crypto.randomUUID(),scope:'fqc',confirm:'RESET FQC',irreversibleAck:true,reason:'synthetic',pendingCount:0,revision:before.revision};for(const options of [{urlOrigin:'https://other.invalid'},{headers:{origin:'https://other.invalid'}},{headers:{'sec-fetch-site':'cross-site'}},{headers:{'content-type':'text/plain'}}])assert.equal((await s.call('fqc','admin-two',b,options)).status,403);assert.deepEqual(await s.f.core.readState(),before);await s.f.mutate(v=>{const users=JSON.parse(v.platformUsers);users.find(u=>u.id==='admin-two').accessOverrides['routine.delete']=false;v.platformUsers=JSON.stringify(users);});assert.equal((await s.call('fqc','admin-two')).status,403);});
for(const lane of ['fqc','iqc'])test(lane+' second Admin can set date; named staff cannot',async t=>{const s=await setup(t);const route=s.f.load('app/api/routine-'+lane+'/route.ts');async function send(id){const st=await s.f.core.readState();const command={action:'configure',operationId:crypto.randomUUID(),expectedRevision:0,...(lane==='fqc'?{startDate:'2026-11-23',calendarVersion:2}:{start:'2026-11-23',scope:'routine-iqc-only',confirm:'START IQC',startAck:true,reason:'synthetic',expectedStateRevision:st.revision})};return route.POST(new Request(a.origin+'/api/routine-'+lane,{method:'POST',headers:{cookie:await s.cookie(id),origin:a.origin,'content-type':'application/json'},body:JSON.stringify(command)}));}assert.equal((await send('staff')).status,403);const r=await send('admin-two');assert.equal(r.status,200,await r.text());});

test('whole-page configure also requires current app Admin',async t=>{const s=await setup(t),page=require('../scripts/test-routine-whole-page.cjs').fixture();page.root.jobs=[];await s.f.mutate(v=>v.routineFqcControl=JSON.stringify(page.root));const route=s.f.load('app/api/routine-fqc/page/route.ts');const command=page.command('save',{moduleAction:'domain-v1',input:{action:'configure',startDate:'2026-11-23'}});async function send(id){return route.POST(new Request(a.origin+'/api/routine-fqc/page',{method:'POST',headers:{cookie:await s.cookie(id),origin:a.origin,'content-type':'application/json'},body:JSON.stringify({command})}));}assert.equal((await send('staff')).status,403);const r=await send('admin-two');assert.equal(r.status,200,await r.text());});
test('late role revocation cannot commit Admin Reset',async t=>{const s=await setup(t),before=await s.f.core.readState();let changed=false;s.f.hooks.put=async()=>{if(changed)return;changed=true;delete s.f.hooks.put;await s.f.mutate(v=>{const users=JSON.parse(v.platformUsers);users.find(u=>u.id==='admin-two').role='staff';v.platformUsers=JSON.stringify(users);});};const r=await s.call('iqc','admin-two',{id:crypto.randomUUID(),scope:'iqc',confirm:'RESET IQC',irreversibleAck:true,reason:'synthetic race',pendingCount:0,revision:before.revision});assert.equal(r.status,409);const after=await s.f.core.readState();assert.equal(after.values.routineIqcControl,before.values.routineIqcControl);});

for(const scope of ['fqc','iqc'])test(scope+' expiry is a read-only explanation for an otherwise authorized Admin',async t=>{
 const {f,config,call}=await setup(t);
 const before=await f.core.readState();
 const expired={...config,expiresAt:new Date(Date.now()-1000).toISOString()};
 const set=patch=>{f.env.PROCESS_ROUTINE_RESET_ACTIVATION=JSON.stringify({...expired,...patch});};
 const unavailable={available:false};
 set({});
 assert.deepEqual((await call(scope,'admin-two')).body,{...unavailable,reason:'ACTIVATION_EXPIRED'});
 for(const user of ['staff','disabled',''])assert.deepEqual((await call(scope,user)).body,unavailable);
 const body={id:crypto.randomUUID(),scope,confirm:'RESET '+scope.toUpperCase(),irreversibleAck:true,reason:'Synthetic',pendingCount:0,revision:before.revision};
 assert.deepEqual(await call(scope,'admin-two',body),{status:403,body:{error:'RESET_UNAVAILABLE'}});
 for(const patch of [{dbTarget:'e'.repeat(64)},{programCommit:'d'.repeat(40)},{scopes:{...config.scopes,[scope]:false}},{expiresAt:'invalid'}]){
  set(patch);assert.deepEqual((await call(scope,'admin-two')).body,unavailable);
 }
 set({});assert.deepEqual((await call(scope,'admin-two',undefined,{urlOrigin:'https://other.invalid'})).body,unavailable);
 assert.deepEqual(await f.core.readState(),before);
 await f.mutate(values=>{
  const users=JSON.parse(values.platformUsers);
  users.find(user=>user.id==='admin-two').accessOverrides['routine.delete']=false;
  values.platformUsers=JSON.stringify(users);
 });
 assert.deepEqual((await call(scope,'admin-two')).body,unavailable);
});
