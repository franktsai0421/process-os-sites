const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const load = require('../scripts/ipqc-ab-import-harness.cjs')();
const {accountLinesAvailable,projectAccountMaster} = load('lib/account-lines-capability.ts');

const owner={active:{LINES:{approved:true}},versions:[{scope:'LINES',status:'approved'}]};
for(const [label,root,expected] of [
  ['unadopted',owner,false],
  ['existing full',{...owner,pageDraftLayout:'page-v1'},true],
  ['LINES only',{...owner,linesDraftLayout:'lines-v1'},true],
  ['missing owner',{...owner,active:{},linesDraftLayout:'lines-v1'},false],
  ['conflicting markers',{...owner,pageDraftLayout:'page-v1',linesDraftLayout:'lines-v1'},false],
  ['unexpected catalog owner',{...owner,linesDraftLayout:'lines-v1',workflowScopes:{'C.catalog':{}}},false],
  ['unknown marker',{...owner,linesDraftLayout:'future'},false]
]){
  test('account scope availability agrees for full and compact account reads, '+label,()=>{
    const compact=JSON.parse(projectAccountMaster('masterDataControl',JSON.stringify(root)));
    assert.equal(Boolean(accountLinesAvailable(root)),expected);
    assert.equal(Boolean(accountLinesAvailable(compact)),expected);
    assert.equal(JSON.stringify(compact).includes('"approved"'),false);
    assert.equal(projectAccountMaster('unrelated','unchanged'),'unchanged');
  });
}
test('review loads the existing catalog scopes with independent LINES only when the marker matches',()=>{
  let root={},grants=new Set(['ab.view','c.view','lines.view','templates.view']);
  const context={window:{MasterDataWorkflow:{control:()=>root},hasPermission:key=>grants.has(key)}};
  vm.runInNewContext(fs.readFileSync('public/process/master-review.js','utf8'),context);
  const scopes=()=>Array.from(context.window.MasterReview.readableScopes());
  assert.deepEqual(scopes(),['AB','C','PROCESS']);
  root={linesDraftLayout:'lines-v1'};
  assert.deepEqual(scopes(),['AB','C','LINES','PROCESS']);
  grants.delete('lines.view');
  assert.deepEqual(scopes(),['AB','C','PROCESS']);
  grants=new Set(['lines.view']);
  assert.deepEqual(scopes(),['LINES']);
  root={pageDraftLayout:'page-v1',linesDraftLayout:'lines-v1'};
  assert.deepEqual(scopes(),[]);
  root={pageDraftLayout:'page-v1'};grants=new Set(['c.view','lines.view']);
  assert.deepEqual(scopes(),['C.catalog','LINES']);
});
