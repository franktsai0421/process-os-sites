const assert=require('node:assert/strict');
const test=require('node:test');
const fixture=require('../scripts/test-master-page-runtime.cjs');
for(const records of [false,true]){
 const family=records?'records':'inline';
 void test(family+' signed selected-line usage works without catalog mirrors, filters detail grants, never reads archived bodies or writes',async t=>{
  const f=await fixture(records);t.after(()=>f.close());
  const root=structuredClone(f.root);
  delete root.active.AB;delete root.active.C;delete root.workflowScopes.AB;delete root.workflowScopes.C;
  const lines=root.active.LINES;
  const free={id:'free-A',code:'AFREE',name:'Unused'};
  lines.AB.lines[0].stages.push(free,{id:'slot-A',code:'SLOT',name:'Explicit empty slot'},{id:'late-A',code:'LATE',name:'After detail cap'});
  root.active.PROCESS.SLOT=[];
  root.versions.find(v=>v.scope==='PROCESS').snapshot=root.active.PROCESS;
  root.active['AB.catalog'].products.push({id:'private-product',code:'P',name:'Product',category:'G',line:'A',stages:['A-1']});
  for(let i=0;i<105;i++)root.active['AB.catalog'].products.push({id:'private-'+i,code:'P'+i,name:'Product '+i,category:'G',line:'A',stages:['A-1']});
  root.active['AB.catalog'].products.push({id:'late-product',code:'LAST',name:'Last',category:'G',line:'A',stages:['LATE']});
  for(const v of root.versions)if(v.scope==='LINES'||v.scope==='AB.catalog')v.snapshot=root.active[v.scope];
  const old={id:'only-in-archive',code:'OLD',name:'old'};
  const historical=structuredClone(lines);historical.AB.lines[0].stages.push(old);
  root.versions.push({...root.versions.find(v=>v.scope==='LINES'),id:'shared-old',status:'superseded',snapshot:historical});
  const users=JSON.parse(f.values.platformUsers);users[0].accessOverrides['ab.view']=false;users[0].accessOverrides['templates.view']=false;
  await f.install({...f.values,platformUsers:JSON.stringify(users),masterDataControl:JSON.stringify(root)});
  const before=f.metrics(),reads=[];
  if(records){
   const envelope=JSON.parse(f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').get().values).__processRecords.values;
   const master=JSON.parse(await (await f.bucket.get(envelope.masterDataControl.key)).text());
   const oldBody=master.versions.find(v=>v.id==='shared-old').snapshot.__immutableBody.key;
   const get=f.bucket.get.bind(f.bucket);
   f.bucket.get=async key=>{reads.push(key);assert.notEqual(key,oldBody,'archived LINES body read');assert.notEqual(key,envelope.sentinel.key,'unrelated aggregate read');return get(key);};
  }
  const route=f.load('app/api/master/stage-usage/route.ts');
  async function read(query,who='reviewer'){
   const r=await route.GET(new Request(f.base+'/api/master/stage-usage?'+query,{headers:who?{cookie:f.cookies[who]}:{}}));
   assert.match(r.headers.get('cache-control'),/no-store/);return {status:r.status,body:await r.json()};
  }
  const summary=await read('revision=10&line=A');
  assert.equal(summary.status,200,JSON.stringify(summary));
  assert.deepEqual(summary.body.stages.map(r=>[r.code,r.inUse]),[['A-1',true],['AFREE',false],['SLOT',true],['LATE',true]]);
  assert.ok(!JSON.stringify(summary.body).includes('private-product'));
  const detail=await read('revision=10&line=A&stageId=stage-A');
  assert.equal(detail.status,200);assert.ok(detail.body.details.references.some(r=>r.recordId==='private-product'));
  assert.ok(detail.body.details.truncated);
  const slot=await read('revision=10&line=A&stageId=slot-A');
  assert.ok(slot.body.inUse);assert.ok(slot.body.details.references.some(r=>r.kind==='process-stage' && r.stage==='SLOT'));
  const hiddenSlot=await read('revision=10&line=A&stageId=slot-A','writer');
  assert.ok(hiddenSlot.body.inUse && hiddenSlot.body.details.hidden);assert.deepEqual(hiddenSlot.body.details.references,[]);
  const hidden=await read('revision=10&line=A&stageId=stage-A','writer');
  assert.equal(hidden.status,200);assert.ok(hidden.body.inUse);assert.ok(hidden.body.details.hidden);
  assert.deepEqual(hidden.body.details.references,[]);
  assert.equal((await read('revision=0&line=A')).status,409);
  assert.equal((await read('revision=10&line=A','')).status,403);
  assert.equal((await read('revision=10&line=C&stageId=stage-A')).status,404);
  assert.equal((await read('revision=10&line=A&stageId=stage-A&code=wrong')).status,404);
  if(records)assert.ok(reads.length);
  assert.deepEqual(f.metrics(),before);
 });
 void test(family+' missing authoritative PROCESS or catalog source cannot produce unused status or a deletion receipt',async t=>{
  const f=await fixture(records);t.after(()=>f.close());
  for(const owner of ['PROCESS','AB.catalog','C.catalog']){
   const root=structuredClone(f.root);
   delete root.active[owner];
   await f.install({...f.values,masterDataControl:JSON.stringify(root)});
   const res=await f.load('app/api/master/stage-usage/route.ts').GET(new Request(f.base+'/api/master/stage-usage?line=A&revision=10',{headers:{cookie:f.cookies.writer}}));
   assert.ok(res.status>=400);assert.equal((await res.json()).stages,undefined);
   if(owner!=='PROCESS'){
     assert.notEqual((await f.send('LINES')).status,200);continue;
   }
   const workflow=await f.begin('LINES');
   const target=workflow.workflow.working.AB.lines[0].stages[0],path=['AB','lines',{id:'line-A'},'stages',{id:target.id}];
   const before=await f.readRoot();
   const save=await f.send('LINES',{command:f.save(workflow,[{patches:[{op:'remove',path}],guards:[{path,value:target}]}])});
   assert.equal(save.status,409);assert.equal(save.body.error,'PROCESS_EFFECTIVE_BASELINE_CONFLICT');
   assert.deepEqual(await f.readRoot(),before);
  }
 });
 void test(family+' approved deletion permanently reserves code and identity; archived unapproved draft does not reserve its code',async t=>{
  const f=await fixture(records);t.after(()=>f.close());
  const root=structuredClone(f.root),lines=root.active.LINES;
  const free={id:'retired-key',code:'Free-X',name:'Old free stage'};
  lines.AB.lines[0].stages.push(free);root.versions.find(v=>v.scope==='LINES').snapshot=lines;
  const ghost=structuredClone(lines);ghost.C.lines[0].stages.push({id:'unapproved',code:'DRAFT-ONLY',name:'Unapproved'});
  root.versions.push({...root.versions.find(v=>v.scope==='LINES'),id:'shared-draft-never-approved',status:'superseded',snapshot:ghost});
  await f.install({...f.values,masterDataControl:JSON.stringify(root)});
  const p=['AB','lines',{id:'line-A'},'stages'],pc=['C','lines',{id:'line-C'},'stages'];
  const get=async()=>(await f.send('LINES')).body.control;
  const save=async batch=>f.send('LINES',{command:f.save(await get(),[batch])});
  const ok=r=>assert.equal(r.status,200,JSON.stringify(r.body));
  const insert=(path,id,code)=>save({patches:[{op:'insert',path,value:{id,code,name:'New stage'}}],guards:[]});
  async function accept(){
   let c=await get();ok(await f.send('LINES',{command:f.command(c,'submit',{reason:'Review',expectedRevision:c.workflow.revision,savedId:c.workflow.saved.id})}));
   c=await get();ok(await f.send('LINES',{command:f.command(c,'approve',{expectedRevision:c.workflow.revision,caseId:c.workflow.pendingId,contentIssuesConfirmed:true})},'reviewer'));
  }
  await f.begin('LINES');
  const path=[...p,{id:free.id}];ok(await save({patches:[{op:'remove',path}],guards:[{path,value:free}]}));
  await accept();await f.begin('LINES');
  ok(await insert(pc,'fresh-draft-only','DRAFT-ONLY'));await accept();await f.begin('LINES');
  const original=await f.readRoot();
  for(const [path,id,code,error] of [[p,'other','Free-X','STAGE_CODE_RESERVED'],[pc,'cross','fREE-x','STAGE_CODE_RESERVED'],[p,free.id,'NEW-CODE','ENTITY_ID_RESERVED']]){
   const r=await insert(path,id,code);assert.equal(r.status,409);assert.equal(r.body.error,error);
  }
  assert.deepEqual(await f.readRoot(),original);
 });
}

void test('disabled approved IPQC A/B/C binding survives unrelated editing; a new or reassigned binding stays invalid',async t=>{
 const f=await fixture(false);t.after(()=>f.close());
 const {submissionIssues,catalogFromMaster}=f.load('lib/ipqc-ab.ts');
 const {submitIpqcIssues}=f.load('lib/ipqc-c.ts');
 const {ipqcCMasterSource}=f.load('lib/ipqc-c-catalog.ts');
 const r=structuredClone(f.root);
 r.active.LINES.AB.lines.push({id:'line-B',code:'B',name:'Line B',stages:[{id:'stage-B',code:'B-1',name:'Stage B'}]});
 for(const line of ['A','B','C']){
  const scope=line==='C'?'C':'AB',catalog=r.active[scope+'.catalog'],definition=r.active.LINES[scope].lines.find(l=>l.code===line);
  const stage=definition.stages[0].code,product='product-'+line;
  definition.stages[0].active=false;
  catalog.products.push({id:product,code:product,line,name:'Product',category:'G',stages:[stage]});
 }
 for(const version of r.versions)if(['LINES','AB.catalog','C.catalog'].includes(version.scope))version.snapshot=r.active[version.scope];
 const raw=JSON.stringify(r),visibleAB=catalogFromMaster(raw),validAB=catalogFromMaster(raw,true);
 for(const line of ['A','B']){
  const product='product-'+line,stage=r.active.LINES.AB.lines.find(l=>l.code===line).stages[0].code;
  assert.equal(visibleAB.products.find(p=>p.code===product).stages.length,0);
  assert.ok(!visibleAB.stages.some(s=>s.code===stage));
  assert.equal(visibleAB.products.find(p=>p.code===product).inactiveStages,undefined);
  const prior={errors:[{id:'error',code:'e',line,group:'G',stageCode:stage}],items:[{id:'item',code:'i',errorId:'error',productCodes:[product],rules:[]}]};
  const content=structuredClone(prior);content.items[0].standard='Updated independent note';
  const invalid=(catalog=validAB)=>submissionIssues(content,catalog,line,'G',prior).some(i=>i.issueCode==='PRODUCT_ROUTE_INVALID');
  assert.equal(invalid(),false);assert.equal(invalid(visibleAB),true);
  content.items[0].id='new';assert.equal(invalid(),true);
  content.items[0].id='item';content.items[0].productCodes=['product-'+(line==='A'?'B':'A')];assert.equal(invalid(),true);
 }
 const stage=r.active.LINES.C.lines[0].stages[0].code,product='product-C';
 const visibleC=ipqcCMasterSource(raw),validC=ipqcCMasterSource(raw,true);
 assert.equal(visibleC.products.find(p=>p.code===product).stages.length,0);
 assert.equal(visibleC.products.find(p=>p.code===product).inactiveStages,undefined);
 const prior={snapshot:{errors:[{id:'e',code:'e',name:'Error',productCode:product,stageCode:stage}],
  items:[{id:'i',code:'i',errorId:'e',description:'old',frequency:'',standard:'Standard',stageCode:stage,productCode:product}]}};
 const content=structuredClone(prior);content.snapshot.items[0].description='Updated independent note';
 const invalid=(products=validC.products)=>submitIpqcIssues(content,prior,products).filter(i=>i.code==='PRODUCT_ROUTE_INVALID');
 assert.equal(invalid().length,0);assert.equal(invalid(visibleC.products).length,2);
 content.snapshot.items[0].errorId='other-error';assert.equal(invalid().length,1);
 content.snapshot.items[0].errorId='e';content.snapshot.errors[0].id='other';assert.equal(invalid().length,1);
});
