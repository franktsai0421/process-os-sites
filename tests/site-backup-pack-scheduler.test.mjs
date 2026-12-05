import test from 'node:test';
import assert from 'node:assert/strict';
import {foregroundFirst} from '../lib/site-backup-pack-scheduler.mjs';

test('single dispatcher caps outstanding batches and employee deferral; errors release admission',async()=>{
  assert.throws(()=>foregroundFirst({quietMs:100,maxDeferralMs:1}),/CUT_SCHEDULE_LIMIT/);
  const gate=foregroundFirst({quietMs:10,maxDeferralMs:30}),release=Promise.withResolvers();
  const employee=gate.foreground(async()=>{await release.promise;throw Error('failed employee');});
  const check=assert.rejects(employee,/failed employee/);
  const order=[],batch=gate.batch(async()=>{order.push('batch');throw Error('failed batch');});
  try{
    await assert.rejects(gate.batch(async()=>{}),/CUT_PACK_BUSY/);
    await assert.rejects(batch,/failed batch/);assert.deepEqual(order,['batch']);
  }finally{release.resolve();}
  await check;await gate.batch(async()=>order.push('next'));assert.deepEqual(order,['batch','next']);
});
