import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './abc-local-bridge-fixture.mjs';

for (const scope of ['AB','C']) {
  test(scope+' closes exactly the selected case and retains other immutable records',async t=>{
    const x=await fixture({scope});
    t.after(x.f.close);
    x.box.alert=()=>{};
    await x.f.mutateValues(values=>{
      values.qualityMasterControl=JSON.stringify({libraries:{fqc:{versions:[
        {id:'live',status:'approved',snapshot:{items:[{name:'Synthetic unrelated quality'}]}}
      ]}}});
    });
    await x.bridge.load(scope);
    x.draft().snapshot.products[0].name='Synthetic edit';
    await x.bridge.execute(scope,'apply');
    await x.bridge.execute(scope,'save');
    const saved=x.bridge.flow(scope).saved;
    for (const [action,status] of [['withdraw','withdrawn'],['return','returned']]) {
      await x.bridge.execute(scope,'submit',{savedId:saved.id,expectedRevision:x.bridge.flow(scope).revision,reason:'Synthetic resubmission'});
      const {pendingId:caseId,generation}=x.bridge.flow(scope);
      const before=JSON.parse(x.f.row().values).__processRecords;
      const command=x.f.command(action,{generation,caseId,reason:'Synthetic decision'});
      x.f.reset();
      const result=await x.f.request('POST',command);
      assert.equal(result.status,200,result.body.error);
      assert.ok(!x.f.events.some(e=>e.name==='r2get.before'&&e.key===before.values.qualityMasterControl.key));
      assert.equal(x.f.stats.cas,1);
      assert.equal(result.body.receipt.operationId,command.operationId);
      const flow=result.body.control.workflow;
      assert.equal(flow.saved.id,saved.id);
      assert.equal(flow.pendingId,null);
      const row=x.f.row(),after=JSON.parse(row.values).__processRecords;
      for(const [key,ref] of Object.entries(before.values))if(key!=='masterDataControl')assert.deepEqual(after.values[key],ref);
      assert.deepEqual(after.legacySources,before.legacySources);
      assert.deepEqual(after.allocations,before.allocations);
      const stored=JSON.parse((await x.f.decoded()).masterDataControl).workflowScopes[scope];
      const closed=stored.cases.find(c=>c.id===caseId);
      assert.equal(closed.status,status);
      assert.equal(closed.result.actor.id,x.f.user.id);
      assert.deepEqual(closed.content,stored.saved.content);
      assert.equal(stored.cases[0].id,'case0');
      assert.deepEqual(stored.cases[0],x.f.master.workflowScopes[scope].cases[0]);
      const late=await x.f.request('POST',x.f.command('approve',{generation,caseId,selfReviewConfirmed:true}));
      assert.equal(late.status,409);
      assert.deepEqual(x.f.row(),row);
      const replay=await x.f.request('POST',command);
      assert.equal(replay.status,200);
      assert.deepEqual(replay.body.receipt,result.body.receipt);
      assert.deepEqual(x.f.row(),row);
      await x.bridge.load(scope);
    }
  });
}

test('concurrent reviewers cannot close the same pending case twice',async t=>{
  const scope='AB',x=await fixture({scope});
  t.after(x.f.close);
  x.box.alert=()=>{};
  await x.f.mutateValues(values=>{
    const users=JSON.parse(values.platformUsers);
    users.push({...users[0],id:'second',name:'Synthetic second reviewer'});
    values.platformUsers=JSON.stringify(users);
  });
  const token=await x.f.core.demoSession(new Request(x.f.url),'second',false,1);
  const second={...x.f.headers,Cookie:x.f.core.sessionCookie(new Request(x.f.url),token).split(';')[0]};
  await x.bridge.load(scope);
  x.draft().snapshot.products[0].name='Synthetic concurrent change';
  await x.bridge.execute(scope,'apply');await x.bridge.execute(scope,'save');
  const saved=x.bridge.flow(scope).saved;
  await x.bridge.execute(scope,'submit',{savedId:saved.id,expectedRevision:x.bridge.flow(scope).revision,reason:'Synthetic concurrent review'});
  const caseId=x.bridge.flow(scope).pendingId;
  const withdraw=x.f.command('withdraw',{caseId,reason:'Writer withdrew'});
  const returned=x.f.command('return',{caseId,reason:'Second reviewer returned'});
  let winningRow;
  x.f.hooks.set('cas.before',async()=>{
    x.f.hooks.delete('cas.before');
    const result=await x.f.request('POST',returned,'',second);
    assert.equal(result.status,200,result.body.error);
    winningRow=x.f.row();
  });
  const loser=await x.f.request('POST',withdraw);
  assert.equal(loser.status,409,loser.body.error);
  assert.deepEqual(x.f.row(),winningRow);
  const flow=JSON.parse((await x.f.decoded()).masterDataControl).workflowScopes[scope];
  assert.equal(flow.saved.id,saved.id);assert.equal(flow.pendingId,null);
  assert.equal(flow.cases.at(-1).status,'returned');assert.equal(flow.cases.at(-1).result.actor.id,'second');
  assert.equal(flow.receipts[withdraw.operationId],undefined);
});
