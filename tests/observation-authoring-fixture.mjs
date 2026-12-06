// Exercise the actual adoption converter and records-v1 codec with fake data.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
const hash=text=>createHash('sha256').update(text).digest('hex');
export async function attachLegacyAuthoring(source,jpeg,scale,checkRefusal){
  const bundle=await build({stdin:{contents:"export * from './lib/process-authoring-conversion.ts';export {encodeRecordValues,decodeRecordValues} from './lib/state-records.ts'",resolveDir:process.cwd()},
    bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'local-only',setup(b){
      b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'lab'}));b.onLoad({filter:/.*/,namespace:'lab'},()=>({contents:'export const env={};'}));
    }}]});
  const {prepareProcessAuthoringConversion,authoringControlFromPlan,encodeRecordValues,decodeRecordValues}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  const name='processEditor:合成 Bộ phận:LINE_1',category='合成 Bộ phận',line='LINE_1',media='/api/process-authoring/photo?line=LINE_1&id='+hash(jpeg);
  async function edition(revision){
    const stages={A:[{id:'test-op',content:{syntheticNote:'legacy content',media},photo:media,x:revision,note:'合成測試內容'.repeat(scale?4096:3)}]};
    for(let i=1;i<=36;i++)stages.A.push({id:'synthetic-op-'+i,content:{i,revision,media},photo:media});
    const versions=[{id:'test-draft',category,line,status:'draft',stages,updatedAt:'2025-01-01'}];
    const inputs={approvalVersions:JSON.stringify(versions,null,2),publishedProcess:'null',[name]:JSON.stringify({category,line,stages,savedAt:'2025-01-01'})};
    const plan=await prepareProcessAuthoringConversion(inputs,revision);assert(plan.ready);
    const recovery=Object.fromEntries(['sourceRevision','sourceDigest','sourceHashes','recoveryValues','preservedSavedDrafts'].map(k=>[k,plan[k]]));
    const values={...inputs,processAuthoringRecovery:JSON.stringify(recovery),processAuthoringControl:JSON.stringify(authoringControlFromPlan(plan))};
    const envelope=JSON.parse(await encodeRecordValues(source.bucket,values));
    return {values,envelope,recovery,stages};
  }
  const current=await edition(5),previous=await edition(4);
  // A later current edit keeps the workspace identity; legacySources still
  // points at the exact pre-edit bytes committed by the conversion.
  current.stages=structuredClone(current.stages);current.stages.A[0].x=11;
  const newer=JSON.parse(await encodeRecordValues(source.bucket,{[name]:JSON.stringify({category,line,stages:current.stages,savedAt:'2025-01-02'})}));
  current.envelope.__processRecords.values[name]=newer.__processRecords.values[name];
  const stored=JSON.parse((await source.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first()).payload);
  for(const g of ['values','legacySources']){
    // Keep the existing active control; current business workflows can advance
    // independently of the historical conversion which produced this archive.
    for(const k of [name,'processAuthoringRecovery'])stored.__processRecords[g][k]=current.envelope.__processRecords[g][k];
  }
  await source.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(JSON.stringify(stored)).run();
  const raw=JSON.stringify(previous.envelope),digest=hash(raw),ref={key:'snapshots/'+digest+'.json',sha256:digest};
  await source.bucket.put(ref.key,raw,{httpMetadata:{contentType:'application/json'}});
  for(const [id,values] of [['old-direct',raw],['old-wrapped',JSON.stringify({__processR2:ref})]]){
    await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind(id,4,values,'synthetic','fixture','2025-01-01').run();
  }
  async function verify(target,envelope,expected){
    for(const group of ['values','legacySources'])for(const k of [name,'processAuthoringRecovery']){
      const restored=envelope.__processRecords[group][k];assert.deepEqual(restored,expected.envelope.__processRecords[group][k]);
      const body=await(await target.bucket.get(restored.key)).text();assert.equal(hash(body),restored.sha256);
    }
    const {values}=await decodeRecordValues(target.bucket,envelope,{keys:[name,'processAuthoringRecovery','processAuthoringControl']});
    assert.deepEqual(JSON.parse(values[name]).stages,expected.stages);
    const recovered=JSON.parse(values.processAuthoringRecovery);assert.deepEqual(recovered,expected.recovery);
    for(const [k,v] of Object.entries(recovered.recoveryValues))assert.equal(hash(v),recovered.sourceHashes[k]);
    if(expected===current)return;
    const flow=JSON.parse(values.processAuthoringControl).workflow;
    assert.equal(flow.generation,'conversion:'+recovered.sourceDigest);
    assert.equal(flow.active.id,'legacy-baseline:'+recovered.sourceDigest);
    assert.deepEqual(flow.working.workspaces[0].stages,expected.stages);
  }
  const protectedRaw=JSON.stringify({passwordHash:'synthetic-secret-never-emitted',value:'business'});
  const protectedPlan=await prepareProcessAuthoringConversion({...current.recovery.recoveryValues,publishedProcess:protectedRaw},5);
  const protectedRecovery=Object.fromEntries(Object.keys(current.recovery).map(k=>[k,protectedPlan[k]]));
  const protectedBody=JSON.stringify(protectedRecovery),protectedHash=hash(protectedBody),protectedKey='state-records/v1/'+protectedHash+'.json';
  await source.bucket.put(protectedKey,protectedBody,{httpMetadata:{contentType:'application/json'}});
  const conflicting=structuredClone(stored);
  // A small failing first row prevents any preceding data frame on this negative test.
  conflicting.__processRecords.values={platformUsers:stored.__processRecords.values.platformUsers,
    processAuthoringRecovery:{key:protectedKey,sha256:protectedHash}};
  conflicting.__processRecords.legacySources={};delete conflicting.__processRecords.allocations;
  const update=v=>source.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(JSON.stringify(v)).run();
  await update(conflicting);
  try{await checkRefusal();}finally{await update(stored);}
  return async target=>{
    const currentRow=await target.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first();
    await verify(target,JSON.parse(currentRow.payload),current);
    for(const id of ['old-direct','old-wrapped']){
      const row=await target.db.prepare('SELECT "values" AS payload FROM state_backups WHERE id=?').bind(id).first();
      const root=JSON.parse(row.payload);await verify(target,root.__processR2?await(await target.bucket.get(root.__processR2.key)).json():root,previous);
    }
    assert.equal(hash(Buffer.from(await(await target.bucket.get('process-authoring/photos/LINE_1/'+hash(jpeg))).arrayBuffer())),hash(jpeg));
  };
}
