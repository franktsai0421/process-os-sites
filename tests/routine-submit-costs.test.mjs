import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fixture} from './fixtures/routine-fqc-durable.mjs';

const load=createRequire(import.meta.url)('../scripts/ipqc-ab-import-harness.cjs')();
const {routineJobPayload}=load('lib/routine-job-sources.ts');
const {firstMissingRoutinePhoto}=load('lib/routine-fqc-evidence.ts');

test('only identical response-local sources are referenced and expanded into independent form inputs',()=>{
  const source={id:'same-item',versionId:'same-version',products:[{code:'old'}],photos:['old-evidence']};
  const jobs=[source,structuredClone(source),{...source,photos:['different-evidence']},structuredClone(source)]
    .map((source,index)=>({id:String(index),source}));
  const before=structuredClone(jobs);
  assert.equal(routineJobPayload(jobs,false).jobs,jobs);
  const payload=JSON.parse(JSON.stringify(routineJobPayload(jobs,true)));
  assert.equal(payload.jobs[1].source,0);
  assert.deepEqual(payload.jobs[2].source,jobs[2].source);
  assert.equal(payload.jobs[3].source,0);
  const expand=fixture().win.RoutineFQCUI.expandRoutineJobs;
  expand(payload);
  assert.deepEqual(structuredClone(payload),{jobs:before});
  payload.jobs[1].source.products[0].code='local edit';
  assert.deepEqual(payload.jobs[0],before[0]);
  assert.deepEqual(structuredClone(payload.jobs[3]),before[3]);
  assert.deepEqual(jobs,before);
  for(const source of [false,null,[]]){
    const legacy=[...jobs,{source}];
    assert.equal(routineJobPayload(legacy,true).jobs,legacy);
  }
  for(const ref of [-1,0,1,1.5]){
    assert.throws(()=>expand({jobSourceEncoding:1,jobs:[{source:ref}]}));
  }
  assert.throws(()=>expand({jobSourceEncoding:1,jobs:[{source},{source:0},{source:1}]}));
});

test('FQC photo presence preserves input-order failures and checks every unique reference before writing',async()=>{
  const ids=Array.from({length:9},(_,i)=>i.toString(16).padStart(64,'0'));
  let active=0,peak=0;
  const seen=[];
  assert.equal(await firstMissingRoutinePhoto([...ids,ids[0]],async id=>{
    seen.push(id);peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));active--;return true;
  }),null);
  assert.deepEqual(seen,ids);
  assert.equal(peak,4);
  const missing=await firstMissingRoutinePhoto(ids,async id=>{
    if(id===ids[2])throw Error('later failure');
    return id!==ids[1];
  });
  assert.equal(missing.id,ids[1]);
  await assert.rejects(firstMissingRoutinePhoto(ids,async id=>{
    if(id===ids[1])throw Error('first failure');
    return id!==ids[2];
  }),/first failure/);
  const invalid=await firstMissingRoutinePhoto([null],()=>assert.fail('invalid id reached storage'));
  assert.equal(invalid.id,null);
});
