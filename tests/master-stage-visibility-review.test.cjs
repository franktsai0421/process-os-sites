const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, createHash} = require('node:crypto');
const fixture = require('../scripts/test-master-page-runtime.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const sections = ['AB','C'];
const section = line => line === 'C' ? 'C' : 'AB';
const code = line => line+'-SELECT';
const target = line => 'stable-'+line;
const pathOf = line => [section(line),'lines',{id:'line-'+line},'stages',{id:target(line)}];
const pointer = f => f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
const set = (path,old,value) => ({patches:[{op:'set',path,value}],guards:[{path,value:old}]});
const ok = r => {assert.equal(r.status,200,r.body?.error);return r.body;};

function source(f, mixed, options) {
  const root=plain(f.root);
  const line=letter=>({id:'line-'+letter,code:letter,name:'Line '+letter,stages:[
    {id:'other-'+letter,code:letter+'-BASE',name:'Historical base '+letter},
    {id:target(letter),code:code(letter),name:'Synthetic selectable '+letter,retained:'Extension '+letter},
  ]});
  const parts={AB:{lines:['A','B'].map(line)},C:{lines:[line('C')]}};
  if(options.normalizedLegacyIds){
    // These durable IDs were assigned before the current A stage was renamed.
    const original=parts.AB.lines[0];
    original.id='lines:A';original.stages[1].id='stage:A-PRE';
  }
  for(const scope of sections) {
    const groups=[], products=[];
    for(const {code:letter} of parts[scope].lines) {
      const route=[letter+'-BASE',...(options.used===letter?[code(letter)]:[])];
      groups.push({id:'group-'+letter,line:letter,name:'G',defaultStages:route});
      products.push({id:'inherit-'+letter,code:letter+'1',name:'Inherited '+letter,category:'G',line:letter,
        routeMode:'group',stages:[...route]},{id:'private-'+letter,code:letter+'2',name:'Private reference '+letter,
        category:'G',line:letter,routeMode:'exception',stages:[letter+'-BASE']});
    }
    root.active[scope+'.catalog']={products,categoryGroups:groups};
    root.active[scope]={...root.active[scope+'.catalog'],...parts[scope]};
  }
  const defaults=f.load('lib/master-stage-link.ts').stageDefaultTemplates;
  root.active.PROCESS=Object.fromEntries(['A','B','C'].map(letter=>[letter+'-BASE',defaults(letter+'-BASE')]));
  if(options.empty)root.active.PROCESS[code(options.empty)]=[];
  if(options.orphan)root.active.PROCESS['OLD-EMPTY']=[];
  if(options.template)root.active.PROCESS[code(options.template)]=defaults(code(options.template));
  root.active.LINES=parts;
  root.workflowScopes={};
  for (const v of root.versions)v.snapshot=plain(root.active[v.scope]);
  if (mixed) {
    delete root.pageDraftLayout;
    root.linesDraftLayout='lines-v1';
    for(const scope of sections)delete root.active[scope+'.catalog'];
    root.versions=root.versions.filter(v=>!v.scope.endsWith('.catalog'));
    const baseline=root.versions.find(v=>v.scope==='LINES');
    const hash=v=>createHash('sha256').update(f.load('lib/shared-draft.ts').stableDraftJSON(v)).digest('hex');
    const provenance={linesHistoryMode:'current-only',sourceVersions:sections.map(scope=>({scope,versionId:'approved-'+scope})),
      sourceTopologyDigest:hash(parts)};
    Object.assign(baseline,provenance,{id:'page-baseline:LINES:'+hash(provenance),createdAt:'',creatorId:'',creatorName:'',history:[]});
  }
  return plain(root);
}

async function signed(t,{mixed=true,records=true,...options}={}) {
  const f=await fixture(records);t.after(()=>f.close());
  const original=source(f,mixed,options), values={...f.values,masterDataControl:JSON.stringify(original)};
  if(options.limited) {
    const users=JSON.parse(values.platformUsers),actor=users.find(u=>u.id==='writer');
    for(const k of Object.keys(actor.accessOverrides))if(k.startsWith('c.')||k.startsWith('ab.'))actor.accessOverrides[k]=false;
    values.platformUsers=JSON.stringify(users);
  }
  await f.install(values,123);
  const owner=scope=>scope==='LINES'||scope==='PROCESS'||mixed?scope:scope+'.catalog';
  async function send(scope,body,who='writer') {
    if(scope==='LINES'||scope!=='PROCESS'&&!mixed)return f.send(scope,body,who);
    const url=f.base+'/api/master/workflow?scope='+scope;
    const response=await f.legacy[body?'POST':'GET'](new Request(url,{method:body?'POST':'GET',
      headers:{cookie:f.cookies[who],origin:f.base,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}));
    return {status:response.status,body:await response.json()};
  }
  const control=async scope=>ok(await send(scope)).control;
  async function begin(scope) {
    const c=await control(scope);
    if(!c.versions.some(v=>['draft','pending','pending-test'].includes(v.status)))ok(await send(scope,{action:'begin-v1',begin:{basis:f.load('lib/workflow-begin.ts').beginBasis(c),operationId:randomUUID()}}));
  }
  async function save(scope,batches) {
    return send(scope,{command:f.save(await control(scope),batches)});
  }
  async function reviewCommand(scope,action) {
    const c=await control(scope);
    return {command:f.command(c,action,{expectedRevision:c.workflow.revision,reason:'Synthetic independent '+action,
      ...(action==='submit'?{savedId:c.workflow.saved.id}:{caseId:c.workflow.pendingId,contentIssuesConfirmed:true})})};
  }
  async function review(scope,action) {
    return send(scope,await reviewCommand(scope,action),action==='approve'?'reviewer':'writer');
  }
  async function visibility(line,active) {
    await begin('LINES');
    const c=await control('LINES'),row=c.workflow.working[section(line)].lines.find(l=>l.code===line).stages.find(s=>s.id===target(line));
    const path=pathOf(line);
    return save('LINES',[{patches:[{op:'set',path:[...path,'active'],value:active}],
      guards:[Object.hasOwn(row,'active')?{path:[...path,'active'],value:row.active}:{path,value:row}]}]);
  }
  async function remove(line) {
    await begin('LINES');
    const c=await control('LINES'),path=pathOf(line);
    const value=c.workflow.working[section(line)].lines.find(l=>l.code===line).stages.find(s=>s.id===target(line));
    return save('LINES',[{patches:[{op:'remove',path}],guards:[{path,value}]}]);
  }
  async function attach(scope,line,kind) {
    await begin(scope);
    const c=await control(scope), working=c.workflow.working, stage=code(line);
    if(scope==='PROCESS'){
      const templates=kind==='empty-slot'?[]:f.load('lib/master-stage-link.ts').stageDefaultTemplates(stage);
      if(Object.hasOwn(working,stage))return save(scope,[{patches:templates.map(value=>({op:'insert',path:[stage],value})),guards:[]}]);
      return save(scope,[{patches:[{op:'set',path:[stage],value:templates}],guards:[{path:[stage]}]}]);
    }
    const path=['products',{id:'private-'+line},'stages'];
    if(kind==='product')return save(scope,[set(path,[line+'-BASE'],[line+'-BASE',stage])]);
    const old=[line+'-BASE'], route=[...old,stage], groupPath=['categoryGroups',{id:'group-'+line},'defaultStages'];
    const productPath=['products',{id:'inherit-'+line},'stages'];
    return save(scope,[{patches:[{op:'set',path:groupPath,value:route},{op:'set',path:productPath,value:route}],
      guards:[{path:groupPath,value:old},{path:productPath,value:old},{path:['products'],value:working.products},
        ...(mixed?[{path:['lines'],value:working.lines}]:[])]}]);
  }
  const close=async scope=>{ok(await review(scope,'submit'));return ok(await review(scope,'approve'));};
  return {f,original,owner,send,control,begin,save,reviewCommand,review,visibility,remove,attach,close};
}

function checkInactive(result, stage) {
  assert.ok(result.status>=400&&result.status<500,JSON.stringify(result.body));
  assert.equal(result.body.error,'INACTIVE_STAGE_REFERENCE');
  assert.ok(JSON.stringify(result.body.details).includes(stage),'include the specific disabled stage code');
}
function assertSelections(a,root,line,visible,route) {
  const raw=JSON.stringify(root),scope=section(line),expected=code(line);
  const selected=scope==='C'?a.f.load('lib/ipqc-c-catalog.ts').ipqcCMasterSource(raw):
    a.f.load('lib/ipqc-ab.ts').catalogFromMaster(raw);
  const stages=scope==='C'?selected.lines.find(l=>l.code===line).stages:selected.stages.filter(s=>s.line===line);
  assert.equal(stages.some(s=>s.code===expected),visible);
  if(route){
    const product=selected.products.find(p=>p.code===line+(route==='group'?'1':'2'));
    assert.equal(product.stages.includes(expected),visible);
    if(route==='group')assert.equal(selected.groups.find(g=>g.line===line&&g.name==='G').defaultStages.includes(expected),visible);
  }
}
function row(root,line) {
  return root.active.LINES[section(line)].lines.find(l=>l.code===line).stages.find(s=>s.id===target(line));
}
function references(content,scope,line,kind) {
  if(scope==='PROCESS')return content[code(line)]?.map(t=>t.id)||[];
  if(kind==='product')return content.products.find(p=>p.id==='private-'+line).stages;
  const group=content.categoryGroups.find(g=>g.id==='group-'+line), product=content.products.find(p=>p.id==='inherit-'+line);
  assert.deepEqual(group.defaultStages,product.stages);
  return product.stages;
}

for(const [mixed,records] of [[true,true],[false,false]]) {
  const family=mixed?'mixed records-v1':'page-v1 inline';
  for(const [scope,line,kind] of [['AB','A','group'],['C','C','product'],['PROCESS','B','template']]) {
    void test(family+' '+scope+' pending new '+kind+' link refuses when LINES disable wins, then fixed case works after restore',async t=>{
      const a=await signed(t,{mixed,records});
      ok(await a.attach(scope,line,kind));
      ok(await a.review(scope,'submit'));
      const pending=await a.f.readRoot(), owner=a.owner(scope), caseRow=pending.workflowScopes[owner].cases.at(-1);
      assert.equal(caseRow.status,'pending');
      assert.notDeepEqual(references(caseRow.before,scope,line,kind),references(caseRow.content,scope,line,kind));
      ok(await a.visibility(line,false));await a.close('LINES');
      const hidden=await a.f.readRoot();
      assert.deepEqual(row(hidden,line),{...row(a.original,line),active:false});
      assert.deepEqual(hidden.workflowScopes[owner],pending.workflowScopes[owner]);
      assert.deepEqual(hidden.active[owner],pending.active[owner]);
      const held=pointer(a.f),decision=await a.reviewCommand(scope,'approve');
      checkInactive(await a.send(scope,decision,'reviewer'),code(line));
      assert.deepEqual(pointer(a.f),held);
      assert.deepEqual((await a.f.readRoot()).workflowScopes[owner].cases.at(-1),caseRow);
      ok(await a.visibility(line,true));await a.close('LINES');
      const restored=await a.f.readRoot();
      assert.deepEqual(row(restored,line),{...row(a.original,line),active:true});
      ok(await a.send(scope,decision,'reviewer'));
      const after=await a.f.readRoot(), committed=after.workflowScopes[owner].cases.at(-1);
      assert.equal(committed.status,'approved');
      assert.deepEqual(committed.before,caseRow.before);assert.deepEqual(committed.content,caseRow.content);
      assert.deepEqual(after.active[owner],caseRow.content);
      assert.equal(after.versions.find(v=>v.id===caseRow.id).status,'approved');
      assert.deepEqual(after.versions.find(v=>v.id===caseRow.id).snapshot,caseRow.content);
    });
    void test(family+' '+scope+' approval first allows disable, canonical relations survive and same identity restores',async t=>{
      const a=await signed(t,{mixed,records});
      ok(await a.attach(scope,line,kind));await a.close(scope);
      const owner=a.owner(scope),before=await a.f.readRoot(),closed=before.workflowScopes[owner].cases.at(-1);
      const official=plain(before.active[owner]), historical=plain(closed.content);
      ok(await a.visibility(line,false));await a.close('LINES');
      const hidden=await a.f.readRoot();
      assert.deepEqual(hidden.active[owner],official);
      assert.deepEqual(hidden.workflowScopes[owner].cases.at(-1),closed);
      assert.deepEqual(hidden.versions.find(v=>v.id===closed.id).snapshot,historical);
      assert.equal(row(hidden,line).active,false);
      assertSelections(a,hidden,line,false,scope==='PROCESS'?null:kind);
      // An unrelated edit to the SAME record preserves its original hidden association.
      await a.begin(scope);
      const edit=scope==='PROCESS'?set([code(line),{id:official[code(line)][0].id},'name'],official[code(line)][0].name,'Updated label'):
        set(['products',{id:(kind==='group'?'inherit-':'private-')+line},'name'],
          official.products.find(p=>p.id===(kind==='group'?'inherit-':'private-')+line).name,'Updated label');
      ok(await a.save(scope,[edit]));await a.close(scope);
      const changed=await a.f.readRoot();
      assert.deepEqual(references(changed.active[owner],scope,line,kind),references(official,scope,line,kind));
      assert.deepEqual(changed.versions.find(v=>v.id===closed.id).snapshot,historical);
      ok(await a.visibility(line,true));await a.close('LINES');
      const restored=await a.f.readRoot();assert.equal(row(restored,line).id,target(line));assert.equal(row(restored,line).active,true);
      assert.deepEqual(restored.active[owner],changed.active[owner]);
      assertSelections(a,restored,line,true,scope==='PROCESS'?null:kind);
    });
  }
}

for(const [mixed,records] of [[true,true],[false,false]]) {
  const family=mixed?'mixed records-v1':'page-v1 inline';
  void test(family+' references compare stable rows and fixed template IDs, including existing still-hidden inheritance',async t=>{
    const a=await signed(t,{mixed,records,used:'A',template:'A'});
    ok(await a.visibility('A',false));await a.close('LINES');
    await a.begin('AB');await a.begin('PROCESS');
    const before=pointer(a.f);
    checkInactive(await a.attach('AB','A','product'),'A-SELECT');
    assert.deepEqual(pointer(a.f),before);
    const content=(await a.control('AB')).workflow.working;
    const extra={id:'additional-group',name:'Added group',line:'A',defaultStages:['A-SELECT']};
    checkInactive(await a.save('AB',[{patches:[{op:'insert',path:['categoryGroups'],value:extra}],
      guards:[{path:['products'],value:content.products},...(mixed?[{path:['lines'],value:content.lines}]:[])]}]),'A-SELECT');
    assert.deepEqual(pointer(a.f),before);
    checkInactive(await a.save('PROCESS',[{patches:[{op:'insert',path:['A-SELECT'],
      value:{id:'additional-template',name:'Additional template',catalogKey:'synthetic',mediaItems:[]}}],guards:[]}]),'A-SELECT');
    assert.deepEqual(pointer(a.f),before);
    // The already-approved inherited group and product routes survive editing that product.
    ok(await a.save('AB',[set(['products',{id:'inherit-A'},'name'],'Inherited A','Preserved hidden route')]));
    await a.close('AB');
    assert.deepEqual(references((await a.f.readRoot()).active[a.owner('AB')],'AB','A','group'),['A-BASE','A-SELECT']);
  });

  void test(family+' hidden referenced stage cannot be physically removed and hidden owner details stay private',async t=>{
    const a=await signed(t,{mixed,records,used:'C',limited:true});
    ok(await a.visibility('C',false));await a.close('LINES');await a.begin('LINES');
    const held=pointer(a.f),result=await a.remove('C');
    assert.equal(result.status,409);assert.equal(result.body.error,'STAGE_IN_USE');
    assert.ok(result.body.details.total>0);assert.equal(result.body.details.hidden,true);
    assert.ok(!JSON.stringify(result.body.details.references).includes('inherit-C'));
    assert.ok(!JSON.stringify(result.body.details.references).includes('group-C'));
    assert.deepEqual(pointer(a.f),held);
  });

  for(const action of ['submit','approve'])void test(family+' deletion rechecks an intervening '+(action==='submit'?'saved':'pending')+' link at '+action,async t=>{
    const a=await signed(t,{mixed,records});
    ok(await a.remove('B'));
    if(action==='approve')ok(await a.review('LINES','submit'));
    ok(await a.attach('AB','B','product'));
    if(action==='approve')ok(await a.review('AB','submit'));
    const held=pointer(a.f),result=await a.review('LINES',action);
    assert.equal(result.status,409);assert.equal(result.body.error,'STAGE_IN_USE');
    assert.deepEqual(pointer(a.f),held);
    assert.equal(row(await a.f.readRoot(),'B').id,target('B'));
  });

  void test(family+' genuinely absent PROCESS slot permits physical removal of a historical-only stage without changing old evidence',async t=>{
    const a=await signed(t,{mixed,records});
    ok(await a.attach('C','C','product'));await a.close('C');
    await a.begin('C');
    const withLink=(await a.f.readRoot()).workflowScopes[a.owner('C')].cases.at(-1);
    ok(await a.save('C',[set(['products',{id:'private-C'},'stages'],['C-BASE','C-SELECT'],['C-BASE'])]));await a.close('C');
    const originalProcess=(await a.f.readRoot()).active.PROCESS;
    ok(await a.remove('C'));await a.close('LINES');
    const changed=await a.f.readRoot(), tombstones=changed.workflowScopes.LINES.tombstones;
    assert.equal(row(changed,'C'),undefined);
    assert.ok(tombstones.includes(JSON.stringify(pathOf('C'))));
    assert.deepEqual(changed.active.PROCESS,originalProcess);assert.equal(Object.hasOwn(changed.active.PROCESS,'C-SELECT'),false);
    assert.deepEqual(changed.workflowScopes[a.owner('C')].cases.find(c=>c.id===withLink.id),withLink);
    assert.deepEqual(changed.versions.find(v=>v.id===withLink.id).snapshot,withLink.content);
    await a.begin('PROCESS');
    const template=originalProcess['A-BASE'][0];
    ok(await a.save('PROCESS',[set(['A-BASE',{id:template.id},'name'],template.name,'Unaffected template')]));
    await a.close('PROCESS');
    assert.equal(Object.hasOwn((await a.f.readRoot()).active.PROCESS,'C-SELECT'),false);
  });

  void test(family+' pending empty PROCESS slot blocks physical removal and waits for same-ID restore if disabled first',async t=>{
    const a=await signed(t,{mixed,records});
    ok(await a.attach('PROCESS','B','empty-slot'));
    await a.begin('LINES');
    const codeB=code('B');
    const approved=(await a.f.readRoot()).active.PROCESS;
    assert.equal(Object.hasOwn(approved,codeB),false);
    const assertUsed=async labels=>{
      const before=pointer(a.f),result=await a.remove('B');
      assert.equal(result.status,409);assert.equal(result.body.error,'STAGE_IN_USE');
      const references=result.body.details.references.filter(row=>row.stage===codeB);
      for(const label of labels)assert.ok(references.some(row=>row.source.startsWith(label)),label);
      assert.deepEqual(pointer(a.f),before);
    };
    await assertUsed(['master:working:PROCESS','master:saved:PROCESS']);
    ok(await a.review('PROCESS','submit'));
    await assertUsed(['master:pending:PROCESS:']);
    const pending=(await a.f.readRoot()).workflowScopes.PROCESS.cases.at(-1);
    assert.equal(Object.hasOwn(pending.before,codeB),false);assert.deepEqual(pending.content[codeB],[]);
    ok(await a.visibility('B',false));await a.close('LINES');
    const held=pointer(a.f),decision=await a.reviewCommand('PROCESS','approve');
    checkInactive(await a.send('PROCESS',decision,'reviewer'),codeB);assert.deepEqual(pointer(a.f),held);
    assert.deepEqual((await a.f.readRoot()).workflowScopes.PROCESS.cases.at(-1),pending);
    ok(await a.visibility('B',true));await a.close('LINES');
    ok(await a.send('PROCESS',decision,'reviewer'));
    assert.deepEqual((await a.f.readRoot()).active.PROCESS[codeB],[]);
    await a.begin('LINES');
    await assertUsed(['master:active:PROCESS']);
  });

  void test(family+' approved empty PROCESS slot survives disable, unrelated edits and restore; an existing orphan stays unchanged',async t=>{
    const a=await signed(t,{mixed,records,empty:'C',orphan:true});
    ok(await a.visibility('C',false));await a.close('LINES');
    await a.begin('PROCESS');
    const template=a.original.active.PROCESS['A-BASE'][0];
    ok(await a.save('PROCESS',[set(['A-BASE',{id:template.id},'name'],template.name,'Unrelated edit')]));
    await a.close('PROCESS');
    const changed=await a.f.readRoot();
    assert.deepEqual(changed.active.PROCESS['C-SELECT'],[]);assert.deepEqual(changed.active.PROCESS['OLD-EMPTY'],[]);
    await a.begin('LINES');
    const held=pointer(a.f),denied=await a.remove('C');
    assert.equal(denied.status,409);assert.equal(denied.body.error,'STAGE_IN_USE');
    assert.deepEqual(pointer(a.f),held);
    ok(await a.visibility('C',true));await a.close('LINES');
    const restored=await a.f.readRoot();
    assert.equal(row(restored,'C').id,target('C'));assert.deepEqual(restored.active.PROCESS,changed.active.PROCESS);
  });

  void test(family+' incomplete PROCESS owner retains original stage and its approved numeric reference',async t=>{
    const a=await signed(t,{mixed,records,template:'A'}),root=plain(a.original);
    delete root.active.PROCESS;
    await a.f.install({...a.f.values,masterDataControl:JSON.stringify(root)},130);
    await a.begin('LINES');
    const before=pointer(a.f),denied=await a.remove('A');
    assert.equal(denied.status,409);assert.equal(denied.body.error,'PROCESS_EFFECTIVE_BASELINE_CONFLICT');
    assert.deepEqual(pointer(a.f),before);
  });

  void test(family+' usage and physical deletion both refuse incomplete adopted process operations',async t=>{
    const a=await signed(t,{mixed,records}),wk={id:'operation-workspace',category:'Group',line:'A',
      stages:{'A-SELECT':[{id:'prior-operation'}]}};
    const partial={activeVersionId:'original-operation-version',versions:[{id:'original-operation-version',status:'approved',snapshot:{workspaces:[wk]}}]};
    await a.f.install({...a.f.values,masterDataControl:JSON.stringify(a.original),
      processAuthoringControl:JSON.stringify(partial),
      approvalVersions:JSON.stringify([{id:'prior-ledger',status:'approved',stages:wk.stages}])},142);
    const url=a.f.base+'/api/master/stage-usage?revision=142&line=A';
    const response=await a.f.load('app/api/master/stage-usage/route.ts').GET(new Request(url,{headers:{cookie:a.f.cookies.writer}}));
    assert.ok([409,503].includes(response.status));assert.equal((await response.json()).stages,undefined);
    await a.begin('LINES');
    const before=pointer(a.f),denied=await a.remove('A');
    assert.ok([409,503].includes(denied.status),'an incomplete authority cannot certify a stage is unused');
    assert.deepEqual(pointer(a.f),before);
  });

  void test(family+' strictly approved original AB/C history reserves code aliases, including original rows without IDs',async t=>{
    const a=await signed(t,{mixed,records,normalizedLegacyIds:true}),root=plain(a.original);
    const past=(scope,code,id)=>{
      const prior=root.versions.find(v=>v.scope===scope&&v.status==='approved');
      const old=plain(prior),line=old.snapshot.lines[0];
      old.id='legacy-'+scope+'-reviewed';old.status='superseded';old.number=0;
      old.history=[{action:'approve',actorId:'reviewer',actorName:'Original reviewer',at:'2025-01-02T00:00:00.000Z'}];
      line.stages=[{code,name:'Historical stage',...(id?{id}:{})}];
      if(scope==='AB')delete line.id;
      return old;
    };
    const ab=past('AB','A-PRE'),c=past('C','C-PRE','original-C-id');
    const unapproved=plain(c);unapproved.id='withdrawn-original';unapproved.history=[];unapproved.snapshot.lines[0].stages[0].code='NEVER-APPROVED';
    root.versions.push(ab,c,unapproved);
    await a.f.install({...a.f.values,masterDataControl:JSON.stringify(root)},150);
    if(!mixed){
      const history=a.f.load('lib/master-page-approved-history.ts').createMasterPageApprovedHistory('LINES',()=>root).metadata();
      for(const original of [ab,c])assert.ok(history.some(item=>item.sourceVersionId===original.id));
    }
    await a.begin('LINES');
    const path=(part,line)=>[part,'lines',{id:line},'stages'];
    const add=(where,id,code)=>a.save('LINES',[{patches:[{op:'insert',path:where,value:{id,code,name:'New fixture'}}],guards:[]}]);
    const held=pointer(a.f);
    for(const [where,id,code] of [[path('C','line-C'),'new-C','a-pre'],[path('AB','lines:A'),'foreign-A','A-PRE'],[path('AB','line-B'),'foreign-B','c-PrE']]){
      const outcome=await add(where,id,code);
      assert.equal(outcome.status,409);assert.equal(outcome.body.error,'STAGE_CODE_RESERVED');assert.deepEqual(pointer(a.f),held);
    }
    // The genuine stable owner may restore its previous code. A discarded
    // original version without approval evidence cannot reserve another code.
    ok(await a.save('LINES',[set([...path('AB','lines:A'),{id:'stage:A-PRE'},'code'],'A-SELECT','A-PRE')]));
    ok(await add(path('C','line-C'),'new-withdrawn','NEVER-APPROVED'));
    const after=await a.f.readRoot();
    for(const original of [ab,c,unapproved])assert.deepEqual(after.versions.find(v=>v.id===original.id),original);
  });

  void test(family+' target workflow revision remains constant while a competing signed disable forces approval CAS retry',async t=>{
    const a=await signed(t,{mixed,records});
    ok(await a.attach('C','C','product'));ok(await a.review('C','submit'));
    ok(await a.visibility('C',false));ok(await a.review('LINES','submit'));
    const decision=await a.reviewCommand('C','approve'),initial=await a.f.readRoot(),owner=a.owner('C');
    const fixed=initial.workflowScopes[owner],prior=pointer(a.f);
    let winner;
    a.f.hook(async()=>{ok(await a.review('LINES','approve'));winner=pointer(a.f);});
    checkInactive(await a.send('C',decision,'reviewer'),'C-SELECT');
    assert.ok(winner);assert.equal(winner.revision,prior.revision+1);assert.deepEqual(pointer(a.f),winner);
    const after=await a.f.readRoot();assert.deepEqual(after.workflowScopes[owner],fixed);assert.deepEqual(after.active[owner],initial.active[owner]);
    ok(await a.visibility('C',true));await a.close('LINES');
    const accepted=ok(await a.send('C',decision,'reviewer')),stored=pointer(a.f);
    const replay=ok(await a.send('C',decision,'reviewer'));
    assert.deepEqual(replay.receipt,accepted.receipt);assert.deepEqual(pointer(a.f),stored);
  });
}

for(const [mixed,records] of [[true,true],[false,false]]) {
  const family=mixed?'mixed records-v1':'page-v1 inline';
  void test(family+' previously saved new bindings must recheck currently inactive stages before submission',async t=>{
    const a=await signed(t,{mixed,records});
    ok(await a.attach('C','C','product'));
    ok(await a.visibility('C',false));await a.close('LINES');
    const previous=await a.f.readRoot(),c=a.owner('C'),fixedSave=previous.workflowScopes[c].saved;
    const held=pointer(a.f);
    checkInactive(await a.review('C','submit'),'C-SELECT');
    assert.deepEqual(pointer(a.f),held);
    const preserved=await a.f.readRoot();
    assert.deepEqual(preserved.workflowScopes[c].saved,fixedSave);assert.equal(preserved.workflowScopes[c].pendingId,null);
    assert.deepEqual(preserved.active[c],previous.active[c]);
  });

  void test(family+' reloads old pending case with no availability metadata; alternate fixed body cannot hide new assignment',async t=>{
    const a=await signed(t,{mixed,records,used:'C'});
    ok(await a.attach('C','C','product'));ok(await a.review('C','submit'));
    const exported=await a.f.readRoot(), scoped=a.owner('C'), flow=exported.workflowScopes[scoped];
    const prior=flow.cases.find(c=>c.id===flow.pendingId);
    // Old pending reviews predate reviewer-completeness stamps. Some unrelated
    // groups/products already used the stage. These are distinct stable rows.
    delete prior.contentIssues;
    const numeric=exported.versions.find(v=>v.id===prior.id);
    delete numeric.contentIssues;
    const indexBefore=plain(prior);
    await a.f.install({...a.f.values,masterDataControl:JSON.stringify(exported)},300);
    ok(await a.visibility('C',false));await a.close('LINES');
    assert.deepEqual((await a.f.readRoot()).workflowScopes[scoped].cases.at(-1),indexBefore);
    const held=pointer(a.f);
    checkInactive(await a.review('C','approve'),'C-SELECT');
    assert.deepEqual(pointer(a.f),held);
    ok(await a.review('C','withdraw'));
    const after=await a.f.readRoot(),withdrawn=after.workflowScopes[scoped].cases.at(-1);
    assert.equal(withdrawn.status,'withdrawn');assert.deepEqual(withdrawn.before,indexBefore.before);
    assert.deepEqual(withdrawn.content,indexBefore.content);assert.deepEqual(after.workflowScopes[scoped].saved.content,indexBefore.content);
  });
}

void test('unadopted legacy master retains its original writer, closed cases, and absent stage flags',async t=>{
  const a=await signed(t,{mixed:true,records:true});
  const raw=plain(a.original);
  delete raw.linesDraftLayout;delete raw.active.LINES;
  raw.versions=raw.versions.filter(v=>v.scope!=='LINES');
  await a.f.install({...a.f.values,masterDataControl:JSON.stringify(raw)},150);
  const denied=await a.f.send('LINES');
  assert.equal(denied.status,409);
  assert.equal(denied.body.error,'MASTER_PAGE_CUTOVER_REQUIRED');
  ok(await a.attach('C','C','product'));
  await a.close('C');
  const after=await a.f.readRoot();
  assert.equal(after.linesDraftLayout,undefined);assert.equal(after.pageDraftLayout,undefined);
  assert.deepEqual(after.active.C.lines,raw.active.C.lines);assert.deepEqual(after.active.AB,raw.active.AB);
  for(const entry of after.active.C.lines.flatMap(l=>l.stages))assert.equal(Object.hasOwn(entry,'active'),false);
  const review=after.workflowScopes.C.cases.at(-1);
  assert.equal(review.status,'approved');assert.deepEqual(review.content,after.active.C);assert.deepEqual(review.before,raw.active.C);
});
