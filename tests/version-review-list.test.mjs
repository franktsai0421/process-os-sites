import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source=fs.readFileSync('public/process/version-workflow.js','utf8');
function render(versions,selected){
  const start=source.indexOf('  function approvalPage(){'),end=source.indexOf('  function productionProduct(',start);
  const state={approvalTab:'process',approvalVersionId:selected};
  const box={approvalVersions:versions,state,window:{},validate:()=>[],returnCheck:()=>null,diffHtml:()=>'',escapeHtml:String,
    statusLabels:{},currentUser:{id:'viewer'},canApprove:()=>false};
  return vm.runInNewContext(source.slice(start,end)+'\napprovalPage()',box);
}

test('legacy list keeps numbering ties, independent route badges and selected comparison',()=>{
  const version=(id,category,line,number,status)=>({id,category,line,number,status,createdAt:'2026-01-01',creatorName:'Fixture'});
  const versions=[version('a','same','A',2,'pending'),version('b','same','A',2,'approved'),version('c','same','A',1,'superseded'),
    version('d','same','C',5,'superseded'),version('e','other','A',1,'approved')];
  const html=render(versions,'a');
  const badges=id=>html.match(new RegExp('data-v2-version="'+id+'">(.*?)<b>'))[1];
  assert.match(badges('a'),/最新版/);assert.doesNotMatch(badges('a'),/產線使用/);
  assert.doesNotMatch(badges('b'),/最新版/);assert.match(badges('b'),/產線使用/);
  assert.doesNotMatch(badges('c'),/最新版|產線使用/);
  for(const id of ['d','e']){assert.match(badges(id),/最新版/);assert.match(badges(id),/產線使用/);}
  assert.match(html,/版本差異：V2 ↔ V1/);assert.deepEqual(versions.map(v=>v.id),['a','b','c','d','e']);
});
