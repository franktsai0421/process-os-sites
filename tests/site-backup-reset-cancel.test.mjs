import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {canvasDOM} from '../scripts/login-reentry-dom.mjs';
import setup from '../scripts/fqc-reset-request-fixture.cjs';

for(const scope of ['fqc','iqc'])test('authorized '+scope+' reset confirmation cancels without dispatching a mutation',async t=>{
  const harness=await setup(t),{document}=canvasDOM(),root=document.createElement('main'),panel=document.createElement('details');
  document.body.append(root);panel.className='rf-fqc-administration';panel.open=true;root.append(panel);
  const state=()=>harness.f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get(),before=state(),calls=[];
  const context={document,crypto,ProcessSync:{identity:{id:'frank'}},sessionStorage:{getItem:()=>null},
    fetch:async(url,options)=>{
      calls.push([url,options.method||'GET']);
      assert.equal(url,'/api/routine-reset?scope='+scope+'&capability=1');
      const r=await harness.call(scope,'frank',null);assert.equal(r.status,200);assert(r.body.available);return Response.json(r.body);
    }};
  context.window=context;runInNewContext(await readFile('public/process/routine-reset.js','utf8'),context);
  await context.RoutineReset.bind(root,scope,'frank',zh=>zh,()=>true,()=>{throw Error('unexpected reload');});
  const begin=panel.querySelectorAll('button').find(b=>b.textContent==='RESET '+scope.toUpperCase()+' · 不可恢復');assert(begin&&!begin.disabled);begin.click();
  const modal=panel.querySelector('dialog');assert(modal?.open);
  modal.querySelectorAll('button').find(b=>b.textContent==='取消').click();
  assert(!panel.querySelector('dialog'));assert.deepEqual(state(),before);assert.equal(calls.length,1);
});
