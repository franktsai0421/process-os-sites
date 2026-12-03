const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const load = require('../scripts/ipqc-ab-import-harness.cjs')();
const {currentLinesFirstUse} = load('lib/master-current-lines.ts');
const {approvedMasterPageCatalog} = load('lib/master-approved-pages.ts');
const plain = value => JSON.parse(JSON.stringify(value));

function stageRows(line, n) {
  return Array.from({length:n}, (_, i) => ({code:line+'-'+(i+1), name:'Fixture '+line+' '+i, operators:1}));
}

void test('actual original browser seed format: 6/5/11, absent IDs and categoryGroups, independent immutable sources', () => {
  // Exercise the original initializer, without loading business data or a browser store.
  const source = fs.readFileSync('public/process/master-data.js','utf8');
  const boundary = source.indexOf('  function versions(scope');
  assert.ok(boundary > 0);
  const lines = ['A','B'].map((code,i) => ({code,name:code,stages:stageRows(code, i ? 5 : 6)}));
  const product = line => ({code:line+'1',name:'Fixture',line,category:'G',stages:[line+'-1']});
  const host = {state:{}, data:{products:[product('A'),product('B')]}, routing:{lines,productRoutes:{A1:product('A'),B1:product('B')}},
    window:{LINE_C_MASTER:{products:[product('C')],stages:stageRows('C',11)},createMasterSharedBridge:() => ({})},
    readStore:() => null, processMaster:{'A-1':[]}};
  vm.runInNewContext(source.slice(0,boundary)+'globalThis.root=control;})();',host);
  const old = plain(host.root), original = JSON.stringify(old), next = currentLinesFirstUse(old);
  assert.deepEqual(old.versions.map(row => row.id), ['MD-SEED-AB','MD-SEED-C','MD-SEED-PROCESS']);
  assert.equal(JSON.stringify(old), original);
  assert.equal(Object.hasOwn(next,'workflowScopes'), false);
  for (const [part, line, count] of [['AB','A',6],['AB','B',5],['C','C',11]]) {
    const view = approvedMasterPageCatalog(next, part);
    const projected = view.content.lines.find(row => row.code===line);
    assert.deepEqual(plain(projected.stages.map(s => s.id)), stageRows(line,count).map(s => 'stage:'+s.code));
    assert.deepEqual(plain(view.content.products.find(p => p.line===line).stages), [line+'-1']);
    assert.equal(view.sources.catalog.versionId,'MD-SEED-'+part);
  }
});

void test('canonical materialization needs an agreeing immutable approval; keep custom stage IDs and reject contradictory mirrors', async () => {
  const {domainFiles,materialize} = await import('../lib/canonical-data.mjs');
  const domains = Object.fromEntries(Object.keys(domainFiles).map(name => [name,[]]));
  for (const [line,count] of [['A',6],['B',5],['C',11]]) {
    const scope = line==='C' ? 'C' : 'AB', lineId='stable-line-'+line, list=stageRows(line,count);
    const stages = list.map(s => ({id:'stable-'+s.code,lineId,code:s.code,data:{...s,id:'stable-'+s.code}}));
    domains.lines.push({id:lineId,scope,code:line,data:{code:line,name:line},stageIds:stages.map(s=>s.id)});
    domains.stages.push(...stages);
    domains.categories.push({id:'category-'+line,scope,lineId,name:'G',data:{defaultStages:[list[0].code]}});
    domains.products.push({id:'item-'+line,scope,code:line+'1',lineId,categoryId:'category-'+line,
      stageIds:[stages[0].id],data:{code:line+'1',name:'Fixture',routeMode:'group'}});
  }
  const build = () => JSON.parse(materialize({}, domains).masterDataControl);
  const baseline = build();
  assert.throws(() => currentLinesFirstUse(baseline),e => e.code==='MASTER_PAGE_CUTOVER_REQUIRED');
  domains.masterVersions=Object.entries(baseline.active).map(([scope,body]) => ({
    id:'approved-'+scope,data:{id:'approved-'+scope,scope,status:'approved',snapshot:body},
  }));
  const complete = build(), next = currentLinesFirstUse(complete);
  assert.deepEqual(plain(complete.active.AB), baseline.active.AB);
  assert.equal(next.active.LINES.AB.lines[0].id,'stable-line-A');
  assert.equal(next.active.LINES.C.lines[0].stages[0].id,'stable-C-1');
  assert.deepEqual(plain(approvedMasterPageCatalog(next,'C').content.categoryGroups[0].defaultStages),['C-1']);
  domains.masterVersions[0].data.snapshot.lines[0].stages[0].id='another-owner';
  assert.throws(() => currentLinesFirstUse(build()),e => e.code==='MASTER_PAGE_CUTOVER_REQUIRED');
});
