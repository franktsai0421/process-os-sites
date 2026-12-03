const {test} = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../scripts/test-master-page-runtime.cjs');

function mixedRoot(f) {
  const root=structuredClone(f.root);
  delete root.pageDraftLayout;
  root.linesDraftLayout='lines-v1';
  root.versions=root.versions.filter(v=>!v.scope.endsWith('.catalog'));
  for(const part of ['AB','C']){
    delete root.active[part+'.catalog'];
    const codes=part==='AB'?['A','B']:['C'];
    const catalog={products:codes.map(code=>({code:code+'1',line:code,category:'G',stages:[code+'-1']})),
      categoryGroups:codes.map(code=>({line:code,name:'G'})),
      lines:codes.map(code=>({code,stages:[{code:code+'-1',name:code+' original'}]}))};
    root.active[part]=catalog;
    root.versions.find(v=>v.scope===part).snapshot=structuredClone(catalog);
    const flow=root.workflowScopes[part];
    flow.active.content=f.load('lib/master-snapshot.ts').normalizeMasterSnapshot(catalog,part);
    flow.working=structuredClone(catalog);flow.working.products[0].code='DRAFT-PRODUCT';
    root.active.LINES[part]={lines:codes.map(code=>({id:'line-'+code,code,stages:[
      {id:'stage-'+code,code:code+'-1',name:code+' approved label'},
      {id:'new-'+code,code:code+'-2',name:code+' approved addition'}]}))};
  }
  const lineVersion=root.versions.find(v=>v.scope==='LINES');
  lineVersion.snapshot=structuredClone(root.active.LINES);
  const lines=root.workflowScopes.LINES=f.load('lib/shared-draft.ts').createSharedDraft('master:LINES',root.active.LINES,lineVersion.id,'lines-generation');
  lines.working.AB.lines[0].stages[0].name='DRAFT-STAGE';
  return root;
}

async function get(f,resource){
  const route=f.load('app/api/'+resource.split('?')[0]+'/route.ts');
  const response=await route.GET(new Request(f.base+'/api/'+resource,{headers:{origin:f.base,cookie:f.cookies.writer}}));
  return {status:response.status,body:await response.json()};
}

for(const storage of ['inline','records'])test(storage+' signed readers combine the actual legacy approval and approved LINES without changing either',async()=>{
  const f=await fixture(storage==='records');
  try{
    const root=mixedRoot(f);
    await f.install({...f.values,masterDataControl:JSON.stringify(root)});
    const pointer=()=>f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
    const before=pointer(),puts=f.metrics().puts;
    const ab=await get(f,'ipqc-ab?caseMetadata=1&equipment=deferred'),c=await get(f,'ipqc-c?caseMetadata=1&equipment=deferred');
    for(const result of [ab,c])assert.equal(result.status,200,String(result.body.error));
    for(const code of ['A','B','C']){
      const rows=code==='C'?c.body.catalog.stages:ab.body.catalog.stages.filter(s=>s.line===code);
      assert.deepEqual(rows.map(row=>[row.code,row.name]),[[code+'-1',code+' approved label'],[code+'-2',code+' approved addition']]);
    }
    const effective=await get(f,'master/workflow?scope=AB&catalog=effective');
    assert.equal(effective.status,200,String(effective.body.error));
    // The existing FQC product client requires the original AB version contract.
    const original=effective.body.control;
    assert.equal(original.activeVersionId,'approved-AB');
    const approved=original.versions.find(v=>v.id===original.activeVersionId&&v.status==='approved');
    assert.deepEqual(approved.snapshot.products.map(p=>p.code),['A1','B1']);
    const mixed=f.load('lib/master-approved-pages.ts').approvedMasterPageCatalog(root,'AB');
    assert.equal(mixed.sources.catalog.scope,'master:AB');assert.equal(mixed.sources.catalog.versionId,'approved-AB');
    assert.equal(mixed.sources.lines.versionId,'approved-LINES');
    assert.deepEqual(JSON.parse(JSON.stringify(mixed.content.products)),root.active.AB.products);
    assert(!JSON.stringify([ab.body.catalog,c.body.catalog,mixed]).includes('DRAFT-'));
    assert.deepEqual(pointer(),before);assert.equal(f.metrics().puts,puts);
  }finally{f.close();}
});

test('ambiguous, drifted or incomplete mixed ownership cannot deliver a catalog',async()=>{
  const f=await fixture();
  try{
    const read=f.load('lib/master-approved-pages.ts').approvedMasterPageCatalog;
    for(const alter of [
      r=>{r.pageDraftLayout='page-v1';},r=>{r.active['AB.catalog']={};},
      r=>{r.workflowScopes=null;},r=>{r.workflowScopes=[];},
      r=>{r.active.AB.products[0].code='MIRROR';},r=>{r.workflowScopes.AB.active.id='missing';},
      r=>{r.workflowScopes.AB.active.content.lines[0].stages[0].name='not merely a normalized ID';},
      r=>{r.workflowScopes.AB.scope='master:C';},r=>{r.workflowScopes.LINES.scope='master:AB';},
      r=>{r.workflowScopes.LINES.active.content.C.lines[0].stages[0].name='mismatch';},
      r=>{r.versions.push({id:'approved-LINES',scope:'PROCESS',status:'superseded'});},
      r=>{delete r.workflowScopes.AB;r.versions.push({...structuredClone(r.versions.find(v=>v.scope==='AB')),id:'another-approval'});},
      r=>{delete r.active.LINES;}
    ]){const r=mixedRoot(f);alter(r);assert.throws(()=>read(r,'AB'));}
  }finally{f.close();}
});

test('mixed PROCESS accepts only its exact approval and deterministic native Begin metadata',async()=>{
  const f=await fixture();
  try{
    const root=mixedRoot(f),snapshot={'A-1':[{id:'old-template',presetKey:'machine-setting'}]};
    root.active.PROCESS=structuredClone(snapshot);
    root.versions.find(v=>v.scope==='PROCESS').snapshot=structuredClone(snapshot);
    const normalized=f.load('lib/master-snapshot.ts').normalizeMasterSnapshot(snapshot,'PROCESS');
    assert.deepEqual(JSON.parse(JSON.stringify(normalized['A-1'][0].equipment)),[]);
    const flow=root.workflowScopes.PROCESS=f.load('lib/shared-draft.ts').createSharedDraft('master:PROCESS',normalized,'approved-PROCESS','process-generation');
    const read=f.load('lib/master-approved-pages.ts').approvedMasterProcessSource;
    assert.deepEqual(JSON.parse(JSON.stringify(read(root).content)),snapshot);
    flow.active.content['A-1'][0].name='different';assert.throws(()=>read(root));
    flow.active.content=structuredClone(normalized);flow.scope='master:C';assert.throws(()=>read(root));
    flow.scope='master:PROCESS';root.active.PROCESS['A-1'][0].equipment=[];assert.throws(()=>read(root));
  }finally{f.close();}
});
