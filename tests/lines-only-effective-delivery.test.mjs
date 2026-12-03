import assert from 'node:assert/strict';
import test from 'node:test';
import {effectiveDeliveryValue} from '../lib/effective-delivery.mjs';
import {hasIndependentMasterLines} from '../lib/master-layout.mjs';

function source() {
  const flow = scope => ({
    scope:'master:'+scope,
    active:{id:scope+'-approved',content:{label:scope}},
    working:{label:'private draft'},saves:[{private:true}],cases:[{private:true}],
  });
  const scopes = ['LINES','AB','C','PROCESS'];
  return {
    linesDraftLayout:'lines-v1',
    active:Object.fromEntries(scopes.map(scope=>[scope,flow(scope).active.content])),
    workflowScopes:Object.fromEntries(scopes.map(scope=>[scope,flow(scope)])),
    versions:scopes.map(scope=>({
      id:flow(scope).active.id,scope,status:'approved',snapshot:flow(scope).active.content,
    })),
  };
}
test('effective master keeps all four original proofs but no draft, case, or history bodies', () => {
  const root = source();
  root.versions.push({id:'old',scope:'LINES',status:'superseded',snapshot:{private:true}});
  const actual = effectiveDeliveryValue(root,'masterDataControl');
  for (const [scope,proof] of Object.entries(actual.workflowScopes)) {
    assert.deepEqual(proof,{scope:'master:'+scope,active:root.workflowScopes[scope].active});
  }
  assert.equal(actual.versions.length,4);
  assert(!JSON.stringify(actual).includes('private'));
  const unrelated = effectiveDeliveryValue(root,'other');
  assert(Object.values(unrelated.workflowScopes).every(flow=>Object.keys(flow).length===0));
});
test('ambiguous original approval cannot be hidden by filtering an archived row', () => {
  const root = source();
  root.versions.push({id:'AB-approved',scope:'C',status:'superseded',snapshot:{}});
  assert.throws(()=>effectiveDeliveryValue(root,'masterDataControl'),/BASELINE_CONFLICT/);
});
test('full page markers or partial catalog adopters cannot coexist with LINES-only', () => {
  assert.equal(hasIndependentMasterLines({}),false);
  for (const mutate of [r=>{r.pageDraftLayout='page-v1';},r=>{r.active['C.catalog']={};},
    r=>{r.workflowScopes['AB.catalog']={};},r=>{r.versions.push({scope:'C.catalog'});},
    r=>{r.linesDraftLayout='unknown';},r=>{r.workflowScopes=null;},r=>{r.workflowScopes=[];},r=>{r.legacyPageSources={};}]) {
    const root=source();mutate(root);
    assert.throws(()=>effectiveDeliveryValue(root,'masterDataControl'),/BASELINE_CONFLICT/);
  }
});

test('original approved body is retained across differing serializations, by its pointer if available', () => {
  const root=source();
  const row=root.versions.find(version=>version.scope==='AB');
  root.active.AB={a:1,b:2};
  root.workflowScopes.AB.active.content={b:2,a:1};
  row.snapshot={b:2,a:1};
  root.versions.push({id:'older-approval',scope:'AB',status:'approved',snapshot:{a:2,b:1}});
  const read=()=>effectiveDeliveryValue(root,'masterDataControl').versions.filter(v=>v.scope==='AB').map(v=>v.id);
  assert.deepEqual(read(),['AB-approved']);
  delete root.workflowScopes.AB;
  assert.deepEqual(read(),['AB-approved','older-approval']);
});
