/* Isolated official Tooling handlers; no remote services or real mold records. */
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const fixture=require('../scripts/tooling-local-save-fixture.cjs');
const cmd=(action,generation,details={})=>({command:{action,generation,operationId:randomUUID(),clientId:randomUUID(),sequence:1,...details}});
const save=(generation,id,fields)=>{
 const paths=Object.keys(fields).map(k=>['tools',{id},k]);
 return cmd('save',generation,{moduleAction:'save-local-v1',patches:paths.map(path=>({op:'set',path,value:fields[path[2]][1]})),guards:paths.map(path=>({path,value:fields[path[2]][0]}))});
};
const piece=(n=1,older=false)=>({pieceId:'legacy-'+n,inactive:false,pieceCode:'FIX-'+n,inboundDate:'2026-01-01',lastCalibrationDate:'2026-10-01',validUntil:older?'2026-11-30':'2026-12-01'});
const round=(id)=>({schema:1,plans:[{id:'synthetic-plan',pieces:[{id,stage:'initial'}]}],docs:[],retired:[],audit:[]});
const begin=async f=>{const x=await f.call({action:'begin'});assert.equal(x.status,200,JSON.stringify(x.body));return x.body.control.workflow.generation;};
const seed=async(f,configure)=>f.mutate(v=>{const c=JSON.parse(v.toolingMasterControl);configure(c.versions[0].snapshot.tools,v);v.toolingMasterControl=JSON.stringify(c);});
const review=async(f,g,action,caseId)=>{
 await f.rights('editor',{submit:true});await f.rights('other',{approve:true,return:true});
 return f.call(cmd(action,g,{caseId}), 'other');
};

test('flag off keeps old authorized tooling actions and rejects new mold structures',async()=>{
 const f=await fixture();try{
  const g=await begin(f);
  assert.equal((await f.call(save(g,'one',{quantity:[1,2]}))).status,200,'legacy qty edit survives feature off');
  const out=await f.call(save(g,'one',{pieces:[undefined,[piece(1),{...piece(2),pieceId:randomUUID()}]]}));
  assert.equal(out.status,409,JSON.stringify(out.body));assert.equal(out.body.error,'TOOLING_MOLD_DISABLED');
  assert.equal((await f.call(save(g,'one',{enabled:[true,false],inactiveReason:['','Legacy handling']}))).status,200,'legacy manual state still available while off');
  assert.equal((await f.read()).workflow.active.content.tools[0].quantity,1);
  assert.equal(Object.hasOwn((await f.read()).workflow.working.tools[0],'pieces'),false);
 }finally{f.close();}
});

test('mold editor updates authorized per-piece data only and refuses direct stop/dates/deletion surrounding real save and review',async()=>{
 const f=await fixture();try{
  f.env.MOLD_INSPECTION_ENABLED='1';
  await seed(f,(tools,v)=>{tools[0].pieces=[piece()];v.moldInspectionLedger=JSON.stringify(round('one:legacy-1'));});
  const g=await begin(f),prior=await f.read();
  for(const fields of [
   {enabled:[true,false],inactiveReason:['','Must use review']},{archived:[false,true],archiveReason:['','Must use review']},
   {pieces:[[piece()],[{...piece(),inactive:true}]],quantity:[1,0]},
  ]){
   const x=await f.call(save(g,'one',fields));assert.equal(x.status,409,JSON.stringify(x.body));assert.equal(x.body.error,'TOOLING_USE_INSPECTION');
  }
  const locked=await f.call(save(g,'one',{pieces:[[piece()],[piece(1,true)]]}));
  assert.equal(locked.status,409,JSON.stringify(locked.body));assert.equal(locked.body.error,'TOOLING_PIECE_DATES_LOCKED');
  const replacing=await f.call(save(g,'one',{pieces:[[piece()],[{...piece(),pieceId:randomUUID()}]]}));
  assert.equal(replacing.status,422,JSON.stringify(replacing.body));assert.equal(replacing.body.error,'TOOLING_APPROVED_PIECE_MUST_REMAIN');
  assert.deepEqual(await f.read(),prior);
  const next={...piece(),pieceCode:'Second authorized piece',pieceId:randomUUID()};
  const allowed=await f.call(save(g,'two',{quantity:[1,2],pieces:[undefined,[piece(),next]]}));assert.equal(allowed.status,200,JSON.stringify(allowed.body));
  const flow=(await f.read()).workflow;
  assert.equal(flow.active.content.tools[1].pieces,undefined);
  assert.deepEqual(flow.saved.content.tools[1].pieces,[piece(),next]);
  assert.equal(flow.active.content.tools[0].pieces[0].validUntil,'2026-12-01');
  await f.rights('editor',{submit:true});await f.rights('other',{approve:true});
  const submit=await f.call(cmd('submit',g,{savedId:flow.saved.id,expectedRevision:flow.revision,reason:'Synthetic mold fixture'}));
  assert.equal(submit.status,200,JSON.stringify(submit.body));const id=submit.body.control.workflow.pendingId;
  f.env.MOLD_INSPECTION_ENABLED='0';
  const rollback=await review(f,g,'approve',id);assert.equal(rollback.status,409,JSON.stringify(rollback.body));assert.equal(rollback.body.error,'TOOLING_MOLD_DISABLED');
  f.env.MOLD_INSPECTION_ENABLED='1';
  const approved=await review(f,g,'approve',id);assert.equal(approved.status,200,JSON.stringify(approved.body));
  const current=(await f.read()).workflow.active;
  assert.deepEqual(current.content.tools[1].pieces,[piece(),next]);
  assert.deepEqual(current.content.tools[0].pieces,[piece()]);
 }finally{f.close();}
});

test('rollback keeps durable status/history and leaves unsupported legacy shapes intact',async()=>{
 const f=await fixture();try{
  await seed(f,(tools,v)=>{tools[0].pieces=[piece()];tools[1].pieces={legacyMalformed:'keep exactly'};v.moldInspectionLedger=JSON.stringify(round('one:legacy-1'));});
  const g=await begin(f);
  const change=await f.call(save(g,'one',{enabled:[true,false],inactiveReason:['','Must use review']}));
  assert.equal(change.status,409,JSON.stringify(change.body));assert.equal(change.body.error,'TOOLING_USE_INSPECTION');
  const okay=await f.call(save(g,'two',{notes:['','unrelated legacy memo']}));
  assert.equal(okay.status,200,JSON.stringify(okay.body));assert.deepEqual((await f.read()).workflow.saved.content.tools[1].pieces,{legacyMalformed:'keep exactly'});
 }finally{f.close();}
});

test('a round opened after Tooling submission fences approval and preserves both version and pending case',async()=>{
 const f=await fixture();try{
  f.env.MOLD_INSPECTION_ENABLED='1';
  await seed(f,tools=>{tools[0].pieces=[piece()];});
  const g=await begin(f);
  const saved=await f.call(save(g,'one',{pieces:[[piece()],[piece(1,true)]]}));
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const flow=(await f.read()).workflow;
  await f.rights('editor',{submit:true});await f.rights('other',{approve:true});
  const sent=await f.call(cmd('submit',g,{savedId:flow.saved.id,expectedRevision:flow.revision,reason:'Synthetic pending date adjustment'}));
  assert.equal(sent.status,200,JSON.stringify(sent.body));
  const id=sent.body.control.workflow.pendingId;
  await f.mutate(v=>{v.moldInspectionLedger=JSON.stringify(round('one:legacy-1'));});
  const blocked=await review(f,g,'approve',id);
  assert.equal(blocked.status,409,JSON.stringify(blocked.body));assert.equal(blocked.body.error,'TOOLING_PIECE_DATES_LOCKED');
  const result=(await f.read()).workflow;
  assert.equal(result.pendingId,id);
  assert.equal(result.active.content.tools[0].pieces[0].validUntil,'2026-12-01');
  assert.equal(result.cases.find(x=>x.id===id).content.tools[0].pieces[0].validUntil,'2026-11-30');
 }finally{f.close();}
});

const load = require('../scripts/ipqc-ab-import-harness.cjs')();
const {toolingIssues, toolingLocation} = load('lib/tooling.ts');
const {toolingIsolatedSnapshot} = require('../scripts/tooling-isolated-fixture.mjs');

test('bulk custody checks preserve correction order, catalog namespaces and the first matching legacy master', () => {
  const snapshot = toolingIsolatedSnapshot(3);
  const [first, second, third] = snapshot.tools;
  const internal = {kind: 'internal', holderId: snapshot.custodians[0].id};
  const supplier = {kind: 'external', holderId: snapshot.suppliers[0].id};
  const wrongCatalog = {kind: 'internal', holderId: supplier.holderId};
  const move = (tool, id, to, correctionOf) => ({
    id, toolId: tool.id, from: internal, to, reason: 'Synthetic move', correctionOf,
  });
  first.location = wrongCatalog;
  second.location = wrongCatalog;
  third.location = internal;
  snapshot.tools.push({...second, location: supplier});
  snapshot.transfers = [
    move(first, 'first-move', internal),
    move(second, 'wrong-tool-correction', supplier, 'first-move'),
    move(first, 'second-move', supplier),
    move(first, 'correct-first', wrongCatalog, 'first-move'),
    move(first, 'correct-first-again', internal, 'correct-first'),
    move(third, 'missing-destination', wrongCatalog),
  ];
  assert.equal(toolingLocation(snapshot, first.id), supplier);
  assert.equal(toolingLocation(snapshot, second.id), wrongCatalog);
  assert.equal(toolingLocation(snapshot, third.id), internal);
  assert.equal(toolingLocation(snapshot, 'missing-master'), undefined);

  const ids = Array.from(toolingIssues(snapshot))
    .filter(issue => issue.path[2] === 'location')
    .map(issue => issue.path[1].id);
  assert.deepEqual(ids, [second.id, second.id]);
});

test('sparse legacy transfers retain single-tool lookup and whole-snapshot validation behavior', () => {
  const snapshot = toolingIsolatedSnapshot(1);
  const tool = snapshot.tools[0];
  snapshot.transfers = new Array(2);
  snapshot.transfers[1] = {
    id: 'synthetic-move', toolId: tool.id, from: tool.location,
    to: {kind: 'external', holderId: snapshot.suppliers[0].id}, reason: 'Synthetic move',
  };
  assert.equal(toolingLocation(snapshot, tool.id), snapshot.transfers[1].to);
  assert.throws(() => toolingIssues(snapshot), {name: 'TypeError'});
  snapshot.transfers[0] = undefined;
  assert.throws(() => toolingLocation(snapshot, tool.id), {name: 'TypeError'});
  assert.throws(() => toolingIssues(snapshot), {name: 'TypeError'});
});
