const assert = require('node:assert/strict');
const test = require('node:test');
const fixture = require('../scripts/test-master-page-runtime.cjs');

const key = 'masterDataControl';
const plain = value => JSON.parse(JSON.stringify(value));
function mixedRoot(f) {
  const root = structuredClone(f.root);
  delete root.pageDraftLayout;
  root.linesDraftLayout = 'lines-v1';
  root.versions = root.versions.filter(v => !v.scope.endsWith('.catalog'));
  const {createSharedDraft} = f.load('lib/shared-draft.ts');
  for (const scope of ['AB','C']) {
    delete root.active[scope + '.catalog'];
    const line = scope === 'AB' ? 'A' : 'C';
    const catalog = root.active[scope];
    catalog.products = [{code:line+'1', line, name:'Original product', stages:[line+'-1']}];
    root.versions.find(v => v.scope === scope).snapshot = Object.fromEntries(Object.entries(catalog).reverse());
    root.workflowScopes[scope] = createSharedDraft('master:'+scope, catalog, 'approved-'+scope, 'generation-'+scope);
    root.workflowScopes[scope].working.products[0].name = 'Working product';
  }
  root.workflowScopes.C.saves.push({id:'history-save',content:{products:[{code:'ARCHIVED'}]}});
  return plain(root);
}
async function install(f, root) {
  await f.install({...f.values, [key]:JSON.stringify(root)}, 10);
}
function request(f, path, body) {
  return new Request(f.base + path, {method:body?'POST':'GET',
    headers:{cookie:f.cookies.writer, origin:f.base, 'content-type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})});
}

for (const records of [false,true]) {
  const storage = records ? 'immutable' : 'inline';
  test(storage+' mixed active and live working links keep original IDs and independently require LINES proof', async t => {
    const f=await fixture(records); t.after(()=>f.close());
    const root=mixedRoot(f);
    await install(f,root);
    const api=f.load('app/api/master/stage-reference/route.ts');
    const get=(scope,slot)=> {
      const line=scope==='C'?'C':'A';
      const query=new URLSearchParams({scope,stage:line+'-1',source:'master:'+slot+':'+scope,recordId:line+'1',kind:'product-route'});
      return api.GET(request(f,'/api/master/stage-reference?'+query));
    };
    for(const scope of ['AB','C']) for(const slot of ['active','working']) {
      const response=await get(scope,slot), body=await response.json();
      assert.equal(response.status,200,JSON.stringify(body));
      assert.equal(body.record.name,slot==='active'?'Original product':'Working product');
      assert.equal(body.record.id,scope==='C'?'C1':'A1');
    }
    const badRoots=[
      r=>{r.active.LINES.C.lines[0].name='Unapproved';},
      r=>{r.versions.push({id:'approved-LINES',scope:'other',status:'withdrawn'});},
      r=>{r.workflowScopes.AB.scope='master:C';},
      r=>{r.versions.push({id:'unexpected',scope:'C.catalog',status:'withdrawn'});},
    ];
    for(const change of badRoots){
      const drift=structuredClone(root);change(drift);await install(f,drift);
      for(const slot of ['active','working']) {
        const response=await get('AB',slot);
        assert.equal(response.status,503);
        assert.equal((await response.json()).record,undefined);
      }
    }
  });

  test(storage+' generic replacement rejects adding or clearing a mixed marker even without owner rows',async t=>{
    const f=await fixture(records);t.after(()=>f.close());
    const api=f.load('app/api/shared-state/route.ts');
    for(const removing of [false,true]){
      const bare={active:{},versions:[]},marked={...bare,linesDraftLayout:'lines-v1'};
      await install(f,removing?marked:bare);
      const before=f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
      const response=await api.POST(request(f,'/api/shared-state',{baseRevision:10,updates:{[key]:JSON.stringify(removing?bare:marked)}}));
      assert.equal(response.status,409);
      assert.equal((await response.json()).error,'MASTER_PAGE_CUTOVER_REQUIRED');
      assert.deepEqual(f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get(),before);
    }
  });
}

test('mixed records hydrate all approval evidence while preserving caller-selected history',async t=>{
  const f=await fixture(true);t.after(()=>f.close());
  const root=mixedRoot(f);await install(f,root);
  const row=f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
  const selected={keys:[key],deferHistory:true,deferDependencyHistory:true};
  const resolver=f.load('lib/master-approved-pages.ts').approvedMasterPageCatalog;
  const dependency=await f.core.readState(selected);
  const dep=JSON.parse(dependency.values[key]);
  assert.equal(resolver(dep,'C').sources.catalog.versionId,'approved-C');
  assert.ok(dep.workflowScopes.C.saves[0].content.__immutableBody);
  const target=await f.core.readState({...selected,modelKey:key});
  const targetModel=target.recordStorage.models.get(key);
  assert.equal(resolver(targetModel,'C').sources.catalog.versionId,'approved-C');
  assert.ok(targetModel.workflowScopes.C.saves[0].content.__immutableBody);
  const selectedSave=await f.core.readState({...selected,modelKey:key,saveId:'history-save'});
  assert.deepEqual(plain(selectedSave.recordStorage.models.get(key).workflowScopes.C.saves[0].content),
    root.workflowScopes.C.saves[0].content);
  const catalog=await f.records.prepareCatalogReview(f.bucket,row,'history-case');
  const process=await f.records.prepareProcessMasterWrite(f.bucket,row,'history-case');
  for(const writer of [catalog,process]) {
    if(writer)assert.equal(resolver(writer.state.recordStorage.models.get(key),'AB').sources.lines.versionId,'approved-LINES');
  }
  const aggregate=await f.bucket.get(JSON.parse(row.values).__processRecords.values[key].key);
  const compact=JSON.parse(await aggregate.text());
  assert.notEqual(compact.active.C.__immutableBody.sha256,
    compact.versions.find(v=>v.scope==='C').snapshot.__immutableBody.sha256);
});

test('mixed references protect live catalog, nonempty and explicit empty PROCESS slots; closed or absent slots stay unreferenced',async t=>{
  const f=await fixture(false);t.after(()=>f.close());
  const root=mixedRoot(f),flow=root.workflowScopes.C;
  const product=code=>({products:[{id:code,code,stages:[code]}]});
  flow.saved={content:product('catalog-saved')};
  flow.cases=[{id:'open',status:'pending',content:product('catalog-case')}];
  const managed=stage=>({[stage]:[{id:stage+'-template',name:'Managed template'}],[stage+'-empty']:[]});
  root.active.PROCESS=managed('process-active');
  root.versions.find(v=>v.scope==='PROCESS').snapshot=structuredClone(root.active.PROCESS);
  root.workflowScopes.PROCESS={scope:'master:PROCESS',active:{id:'approved-PROCESS',content:structuredClone(root.active.PROCESS)},
    working:managed('process-working'),saved:{content:managed('process-saved')},
    cases:[{id:'open',status:'pending',content:managed('process-case')},
      {id:'closed',status:'withdrawn',content:managed('process-closed')}]};
  root.versions.push({id:'open-process',status:'pending-test',scope:'PROCESS',snapshot:managed('process-version')});
  const protectedCodes=['catalog-saved','catalog-case','process-active','process-working','process-saved','process-case','process-version'];
  const {stageReferences}=f.load('lib/master-stage-references.ts');
  const emptySlots=protectedCodes.filter(code=>code.startsWith('process-')).map(code=>code+'-empty');
  const liveCodes=[...protectedCodes,...emptySlots];
  const rows=stageReferences({[key]:JSON.stringify(root)},[...liveCodes,'process-closed','process-closed-empty','absent']).references;
  assert.deepEqual(new Set(rows.map(r=>r.stage)),new Set(liveCodes));
  root.active.PROCESS={};
  assert.throws(()=>stageReferences({[key]:JSON.stringify(root)},['process-active']),/PROCESS_EFFECTIVE_BASELINE_CONFLICT/);
});

test('mixed LINES writer verifies live bodies, keeps original archive refs and limits editor reads to topology removals',async t=>{
  const f=await fixture(true);t.after(()=>f.close());
  const root=mixedRoot(f),archive={privateMedia:'archived fixture only'};
  const flow=root.workflowScopes.C;
  flow.saves.push({id:'closed-save',content:archive});
  flow.cases.push({id:'closed-case',status:'returned',content:archive,before:archive});
  const live={products:[{id:'working-c',stages:['C-1']}]};
  flow.saved={id:'live-open-save',content:live};
  flow.saves.push({id:'live-open-save',content:live});
  flow.cases.push({id:'fixed-pending',status:'pending',content:live,before:root.active.C});
  root.versions.push({id:'superseded-C',scope:'C',status:'superseded',snapshot:archive});
  // Same hash can be archived in one slot and live in another.
  root.versions.push({id:'fixed-pending',scope:'C',status:'pending',snapshot:live});
  const ledger=JSON.stringify([{id:'former',status:'pending',stages:{'C-1':[{id:'op'}]}}]);
  const workspace=JSON.stringify({stages:{'A-1':[{id:'workspace-op'}]}});
  await f.install({...f.values,[key]:JSON.stringify(root),approvalVersions:ledger,
    'processEditor:desk':workspace,unrelatedMedia:JSON.stringify({private:'unrelated fixture only'})},10);
  const row=f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get(),envelope=JSON.parse(row.values);
  const refs=envelope.__processRecords.values, compact=JSON.parse(await (await f.bucket.get(refs[key].key)).text());
  const closed=compact.workflowScopes.C.cases[0].content.__immutableBody,open=compact.workflowScopes.C.saved.content.__immutableBody;
  const gets=[],get=f.bucket.get.bind(f.bucket);
  let missing;
  f.bucket.get=async k=>{gets.push(k);return k===missing?null:get(k);};
  for(const consultEditor of [false,true]){
    gets.length=0;
    const writer=await f.records.prepareLinesOwnerWrite(f.bucket,row,()=>consultEditor);
    assert.ok(writer);
    assert.ok(gets.includes(open.key));
    assert.ok(!gets.includes(closed.key));
    assert.ok(!gets.includes(refs.unrelatedMedia.key));
    for(const owner of ['approvalVersions','processEditor:desk']){
      assert.equal(gets.includes(refs[owner].key),consultEditor);
      assert.equal(writer.state.values[owner],consultEditor?(owner==='approvalVersions'?ledger:workspace):undefined);
    }
    const model=writer.state.recordStorage.models.get(key);
    assert.deepEqual(plain(model.workflowScopes.C.saved.content),live);
    assert.deepEqual(plain(model.workflowScopes.C.cases[1].content),live);
    assert.deepEqual(plain(model.workflowScopes.C.cases[0].content.__immutableBody),closed);
    assert.deepEqual(plain(model.versions.at(-2).snapshot.__immutableBody),closed);
    const names=new Set(gets);
    t.diagnostic((consultEditor?'removal':'rename')+' selected '+gets.length+' GETs ('+names.size+' distinct), 0 archive and 0 unrelated media');
    // The actual encoder must keep unrelated manifest refs and closed content pointers exactly.
    const next=JSON.parse(await writer.encode(model));
    assert.deepEqual(next,envelope);
  }
  missing=open.key;
  await assert.rejects(f.records.prepareLinesOwnerWrite(f.bucket,row,()=>true),/Immutable record missing/);
  missing=refs.approvalVersions.key;
  assert.ok(await f.records.prepareLinesOwnerWrite(f.bucket,row,()=>false));
  await assert.rejects(f.records.prepareLinesOwnerWrite(f.bucket,row,()=>true),/Immutable record missing/);
});

test('signed LINES rename lifecycle excludes unrelated aggregate, archive and editor reads on every request',async t=>{
  const f=await fixture(true);t.after(()=>f.close());
  const root=mixedRoot(f);
  for(const scope of ['AB','C']){
    const catalog=root.active[scope];
    catalog.products=[];root.versions.find(v=>v.scope===scope).snapshot=structuredClone(catalog);
    root.workflowScopes[scope]=f.load('lib/shared-draft.ts').createSharedDraft('master:'+scope,catalog,'approved-'+scope,'gen-'+scope);
  }
  root.workflowScopes.C.saves.push({id:'foreign-archive',content:{privateMedia:'closed fixture'}});
  await f.install({...f.values,[key]:JSON.stringify(root),unrelatedMedia:'{"unrelated":true}',
    'processEditor:desk':'{"unused":true}',approvalVersions:'[]'},10);
  const row=f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').get();
  const refs=JSON.parse(row.values).__processRecords.values;
  const master=JSON.parse(await (await f.bucket.get(refs[key].key)).text());
  const excluded=new Set([master.workflowScopes.C.saves[0].content.__immutableBody.key,
    ...['unrelatedMedia','processEditor:desk','approvalVersions'].map(k=>refs[k].key)]);
  const get=f.bucket.get.bind(f.bucket);
  let count=0;
  f.bucket.get=async k=>{assert.ok(!excluded.has(k),'unrelated record read');count++;return get(k);};
  const measured=async (label,run)=>{
    count=0;const result=await run();
    assert.equal(result.status,200,JSON.stringify(result.body));
    t.diagnostic(label+' performed '+count+' fixture GETs, 0 excluded');
    return result.body.control;
  };
  const load=()=>f.send('LINES',undefined,'writer','&caseMetadata=1&compact=1');
  await measured('initial GET',load);
  let control=await measured('Begin',()=>f.send('LINES',{action:'begin'}));
  const path=['C','lines',{id:'line-C'},'stages',{id:'stage-C'},'name'];
  const cmd=f.save(control,[{patches:[{op:'set',path,value:'Updated'}],guards:[{path,value:'Stage C'}]}]);
  control=await measured('Save',()=>f.send('LINES',{command:cmd}));
  control=await measured('reload',load);
  for(const [action,who] of [['submit','writer'],['withdraw','writer'],['submit','writer'],['approve','reviewer']]){
    const extra=action==='submit'?{savedId:control.workflow.saved.id}:{caseId:control.workflow.pendingId};
    const command=f.command(control,action,{...extra,expectedRevision:control.workflow.revision,reason:'Fixture rename'});
    control=await measured(action,()=>f.send('LINES',{command},who));
  }
  assert.equal(control.workflow.active.content.C.lines[0].stages[0].name,'Updated');
});
