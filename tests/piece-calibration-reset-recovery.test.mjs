import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {setup,pixel,photoEndpoint,endpoint} from './piece-calibration-native-fixture.mjs';
import {recoverResetCheckpoint} from '../lib/piece-calibration-checkpoint.mjs';

const masterKey='routineEquipmentControl',ledgerKey='pieceCalibrationLedger';
async function snapshot(f){
 const row=await f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
 const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),codec=f.load('lib/state-records.ts');
 const envelope=JSON.parse(row.values),{values,recordStorage}=await codec.decodeRecordValues(bucket,envelope);
 return {bucket,codec,values,recordStorage,revision:row.revision,envelope};
}
// Rehearse only on the already running loopback Miniflare. The application has no restore route.
async function recoverInFixture(f,checkpoint){
 assert.equal(f.url.hostname,'127.0.0.1');
 const {bucket,codec,values,recordStorage,revision}=await snapshot(f);
 const recovered=await recoverResetCheckpoint({bucket,id:checkpoint,ledger:JSON.parse(values[ledgerKey]),master:JSON.parse(values[masterKey]),
  retirementAllowed:piece=>f.load('lib/piece-calibration-master.ts').blockingEquipmentStandards(values,piece).length===0});
 const encoded=await codec.encodeRecordValues(bucket,{...values,[ledgerKey]:JSON.stringify(recovered.ledger),[masterKey]:JSON.stringify(recovered.master)},recordStorage);
 const stored=await f.db.prepare('UPDATE shared_state SET revision=?, "values"=?, updated_at=? WHERE id=1 AND revision=?').bind(revision+1,encoded,new Date().toISOString(),revision).run();
 assert.equal(stored.meta.changes,1);
}
async function transfer(f,targetId='target'){
 const read=await f.json('/api/fqc/workflow?caseMetadata=1','frank');
 const flow=read.control.workflow,active=read.control.versions.find(v=>v.id===read.control.activeVersionId);
 const selected=active.snapshot.items.find(r=>r.equipmentId==='source');
 const row=(flow?.working||active.snapshot).items.find(r=>r.id===selected.id);
 const {control}=await f.json('/api/routine-equipment?catalog=effective','frank');
 const target=control.versions[0].equipment.find(r=>r.id===targetId);
 const changes={equipmentId:target.id,tool:target.pieceMark||target.assetCode};
 const patches=Object.entries(changes).map(([key,value])=>({op:'set',path:['items',{id:row.id},key],value}));
 const opening=!read.control.versions.some(v=>v.status==='draft');
 const command={action:'save',clientId:'synthetic-reset-recovery-'+randomUUID(),operationId:randomUUID(),sequence:1,
  generation:flow?.generation||'equipment-transfer-fqc-'+read.revision,expectedRevision:flow?.revision||0,
  equipmentTransferRevision:read.revision,...(opening?{equipmentTransferOpen:true}:{}),moduleAction:'save-local-v1',input:{matrixCells:[]},patches,guards:patches.map(p=>({path:p.path,value:row[p.path[2]]}))};
 const result=await f.request('/api/fqc/workflow?caseMetadata=1','frank','POST',{command},{'X-Process-Expected-Actor':'frank'});
 const payload=await result.json();assert.equal(result.status,200,JSON.stringify(payload));assert(payload.receipt.savedId);
 const verified=await f.json('/api/fqc/workflow?caseMetadata=1','frank');
 assert.equal(verified.control.workflow.saved.id,payload.receipt.savedId);
 return {savedId:payload.receipt.savedId,operationId:command.operationId};
}

for(const scope of ['round','all'])test(scope+' Reset restores every affected piece in place after a newer #185 Save',async()=>{
 const f=await setup('1','1',{transfer:true,restartable:true,sparePiece:true});
 try{
  const photo=async id=>{const r=await f.request(photoEndpoint+'?id='+id,'viewer');return [r.status,Buffer.from(await r.arrayBuffer())];};
  const upload=async n=>{const r=await f.request(photoEndpoint,'operator','PUT',pixel(n),{'content-type':'image/png'});assert.equal(r.status,200);return (await r.json()).id;};
  const shared=await upload(22),exclusiveA=await upload(44),exclusiveB=await upload(76);
  const promote=async doc=>{await f.send('operator',{action:'submit',doc});await f.send('reviewer',{action:'approve',doc});};
  const round=async(rows,date)=>{
   const {doc}=await f.send('operator',{action:'newPlan',ids:rows.map(r=>r.id)});
   await f.send('operator',{action:'save',doc,start:date,end:date});await promote(doc);
   const plan=(await f.state()).docs.find(d=>d.id===doc).plan;
   const report=(await f.state()).docs.find(d=>d.plan===plan&&d.kind==='initial').id;
   await f.send('operator',{action:'save',doc:report,rows:rows.map(r=>({...r,date}))});await promote(report);
   return plan;
  };
  const first=await round([{id:'source',outcome:'pass',photos:[shared]}],'2026-07-22');
  // Roll the real equipment master forward between the two rounds. Reset must
  // also prove the now-superseded baseline referenced by the earlier judgment.
  const masterPath='/api/routine-equipment/workflow?caseMetadata=1';
  const masterPost=async body=>{
   const r=await f.request(masterPath,'frank','POST',body,{'X-Process-Expected-Actor':'frank'});
   const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;
  };
  let seq=0;
  const masterCmd=async(action,fields={})=>{
   const before=await f.json(masterPath,'frank'),flow=before.control.workflow;
   return masterPost({command:{action,operationId:randomUUID(),clientId:'synthetic-equipment-revision',sequence:++seq,
    expectedRevision:flow.revision,generation:flow.generation,input:{stateRevision:before.revision},...fields}});
  };
  await masterPost({action:'begin'});
  const masterWorking=(await f.json(masterPath,'frank')).control.workflow.working;
  const edit=masterWorking.equipment.find(r=>r.id==='target');
  const path=['equipment',{id:'target'},'notes'];
  await masterCmd('apply',{patches:[{op:'set',path,value:'Synthetic historical baseline'}],guards:[{path,value:edit.notes}]});
  const masterSaveId=(await masterCmd('save')).receipt.savedId;
  const submitted=(await masterCmd('submit',{savedId:masterSaveId,reason:'Synthetic equipment revision'})).receipt.caseId;
  await masterCmd('approve',{caseId:submitted,selfReviewConfirmed:true});
  const latest=await round([{id:'source',outcome:'fail',photos:[shared,exclusiveA]},{id:'target',outcome:'pass',photos:[exclusiveB]},{id:'spare',outcome:'fail',photos:[exclusiveB,shared]}],'2026-08-12');
  const spareFailure=(await f.state()).docs.find(d=>d.kind==='failure'&&d.ids.includes('spare'));
  await f.send('operator',{action:'branch',doc:spareFailure.id,kind:'scrapRequest'});
  const scrap=(await f.state()).docs.find(d=>d.kind==='scrapRequest');
  await f.send('operator',{action:'save',doc:scrap.id,reason:'Synthetic retirement with shared evidence'});await promote(scrap.id);
  const failure=(await f.state()).docs.find(d=>d.kind==='failure'&&d.ids.includes('source'));
  await f.send('operator',{action:'branch',doc:failure.id,kind:'retestRequest'});
  const request=(await f.state()).docs.find(d=>d.kind==='retestRequest').id;
  await f.send('operator',{action:'save',doc:request,scheduled:'2026-09-02T09:00'});
  await f.send('operator',{action:'submit',doc:request});
  const params=scope==='all'?{id:null}:{planId:latest};
  const readMaster=()=>f.json('/api/routine-equipment?caseMetadata=1','frank');
  const masterBefore=await readMaster();
  const catalogDates=async()=>Object.fromEntries((await f.json('/api/routine-equipment?catalog=effective','frank')).control.versions[0].equipment.map(r=>[r.id,{calibratedAt:r.calibratedAt,expiresAt:r.expiresAt}]));
  const initialCatalog=await catalogDates();assert.deepEqual(initialCatalog.target,masterBefore.calibrationFacts.target.dates);
  assert.deepEqual(masterBefore.control.calibrationApprovedDates.target,initialCatalog.target);
  assert.equal(masterBefore.calibrationFacts.source.status,'failed');assert.equal(masterBefore.calibrationFacts.target.dates.calibratedAt,'2026-08-12');
  await f.send('frank',{action:'resetPreview',planId:first},409,'NEWER_ROUND');
  const stale=await f.send('frank',{action:'resetPreview',...params});
  await f.send('operator',{action:'withdraw',doc:request});await f.send('operator',{action:'submit',doc:request});
  const again=await f.state();assert.equal(again.docs.find(d=>d.id===request).status,'pending');
  await f.send('frank',{action:'reset',...params,revision:stale.revision,token:stale.token,confirm:'RESET '+scope},409,'REVISION');
  assert.equal((await f.state()).revision,again.revision);
  const preview=await f.send('frank',{action:'resetPreview',...params});
  assert.equal(preview.pieces.length,3);assert.equal(preview.counts.plans,scope==='all'?2:1);assert.equal(preview.counts.pending,1);
  const stateBefore=await f.state(),prior=await snapshot(f);
  const firstBase=JSON.parse(prior.values[ledgerKey]).plans.find(p=>p.id===first).pieces[0].baseline.version;
  assert(JSON.parse(prior.values[masterKey]).versions.some(v=>v.id===firstBase&&v.status==='superseded'));
  const cmd={action:'reset',...params,revision:preview.revision,token:preview.token,confirm:'RESET '+scope};
  assert.equal(masterBefore.calibrationFacts.spare.status,'retired');
  await f.send('reviewer',cmd,403);assert.equal((await f.state()).revision,preview.revision);
  // Simulate incomplete/corrupted object on an otherwise valid preview.
  await prior.bucket.put('piece-calibration/photos/'+exclusiveB,pixel(10),{httpMetadata:{contentType:'image/png'}});
  await f.send('frank',cmd,422,'RESET_CHECKPOINT_UNVERIFIED');
  assert.equal((await f.state()).revision,preview.revision);
  await prior.bucket.put('piece-calibration/photos/'+exclusiveB,pixel(76),{httpMetadata:{contentType:'image/png'}});
  await f.send('frank',cmd);
  assert.equal((await photo(exclusiveA))[0],404);assert.equal((await photo(shared))[0],scope==='all'?404:200);
  assert(!(await f.state()).docs.some(d=>d.plan===latest));
  const newDraft=await transfer(f),newer=await snapshot(f);
  const after=JSON.parse(newer.values[ledgerKey]),master=JSON.parse(newer.values[masterKey]),checkpoint=after.audit.at(-1).checkpoint;
  assert.match(checkpoint,/^[0-9a-f]{64}$/);
  const divergent=structuredClone(after);divergent.docs.push({id:'synthetic-newer-document'});
  await assert.rejects(recoverResetCheckpoint({bucket:newer.bucket,id:checkpoint,ledger:divergent,master}),/CHECKPOINT_UNVERIFIED/);
  const changedMaster=structuredClone(master);changedMaster.versions.find(v=>v.id===changedMaster.activeVersionId).equipment.find(r=>r.id==='target').expiresAt='2034-01-01';
  await assert.rejects(recoverResetCheckpoint({bucket:newer.bucket,id:checkpoint,ledger:after,master:changedMaster}),/CHECKPOINT_UNVERIFIED/);
  // Exercise byte recovery, not merely reactivation of an original still in the bucket.
  await newer.bucket.delete('piece-calibration/photos/'+exclusiveA);
  await recoverInFixture(f,checkpoint);
  await f.restart();
  const final=await snapshot(f),rows=await f.state(),equipment=await readMaster();
  assert.deepEqual(rows.docs,stateBefore.docs);assert.deepEqual(rows.items,stateBefore.items);
  assert.equal(rows.docs.find(d=>d.id===request).status,'pending');
  assert.deepEqual(equipment.calibrationFacts,masterBefore.calibrationFacts);assert.deepEqual(await catalogDates(),initialCatalog);
  assert.deepEqual(JSON.parse(final.values[masterKey]),JSON.parse(prior.values[masterKey]));
  const ledger=JSON.parse(final.values[ledgerKey]),original=JSON.parse(prior.values[ledgerKey]);
  assert.deepEqual(ledger.plans,original.plans);assert.deepEqual(ledger.retired,original.retired);assert.deepEqual(ledger.revokedPhotos,original.revokedPhotos);
  assert.deepEqual(ledger.audit.slice(-2).map(a=>a.action),['calibration-reset','calibration-reset-recovered']);
  for(const [key,value] of Object.entries(newer.envelope.__processRecords.values))if(![ledgerKey,masterKey].includes(key))assert.deepEqual(final.envelope.__processRecords.values[key],value,key);
  assert.equal(final.values.qualityMasterControl,newer.values.qualityMasterControl);
  const saved=(await f.json('/api/fqc/workflow?caseMetadata=1','frank')).control.workflow;
  assert.equal(saved.saved.id,newDraft.savedId);
  assert.equal(JSON.parse(final.values.qualityMasterControl).libraries.fqc.workflow.receipts[newDraft.operationId].result.savedId,newDraft.savedId);
  for(const [id,n] of [[shared,22],[exclusiveA,44],[exclusiveB,76]])assert.deepEqual(await photo(id),[200,pixel(n)]);
  const replay=await f.send('frank',cmd);assert.equal(replay.resetAppliedAtRevision,preview.revision+1);assert.equal(replay.revision,final.revision);
  assert.equal((await snapshot(f)).revision,final.revision);
  // If a coworker has used the reinstated piece, recovering its old retirement must now refuse.
  const later=await f.send('frank',{action:'resetPreview',...params});
  await f.send('frank',{...cmd,revision:later.revision,token:later.token});
  await transfer(f,'spare');
  const occupied=await snapshot(f),laterId=JSON.parse(occupied.values[ledgerKey]).audit.at(-1).checkpoint;
  await assert.rejects(recoverInFixture(f,laterId),/CHECKPOINT_UNVERIFIED/);
  assert.deepEqual((await snapshot(f)).envelope,occupied.envelope);
 }finally{await f.close();}
});

test('failed target is denied on actual four-module first Save, including after feature shutdown',async()=>{
 const f=await setup('1','1',{transfer:true,restartable:true});
 try{
  const {doc}=await f.send('operator',{action:'newPlan',ids:['target']});
  const promote=async id=>{await f.send('operator',{action:'submit',doc:id});await f.send('reviewer',{action:'approve',doc:id});};
  const date='2026-08-01';await f.send('operator',{action:'save',doc,start:date,end:date});await promote(doc);
  const report=(await f.state()).docs.find(d=>d.kind==='initial');
  const r=await f.request(photoEndpoint,'operator','PUT',pixel(46),{'content-type':'image/png'});assert.equal(r.status,200);
  await f.send('operator',{action:'save',doc:report.id,rows:[{id:'target',date,outcome:'fail',photos:[(await r.json()).id]}]});await promote(report.id);
  for(const flagsOff of [false,true]){
   if(flagsOff)await f.restart({PIECE_CALIBRATION_ENABLED:'0',PIECE_CALIBRATION_RESET_ENABLED:'0'});
   const snap=await snapshot(f),preview=await f.json('/api/quality-equipment-replacement?sourceId=source','frank');
   assert.equal(preview.equipment.find(r=>r.id==='target').enabled,false);
   const failedSource=await f.json('/api/quality-equipment-replacement?sourceId=target','frank');assert.equal(failedSource.source.id,'target');
   for(const [module,key] of Object.entries({fqc:'qualityMasterControl',iqc:'iqcMasterControl','ipqc-ab':'ipqcABMasterControl','ipqc-c':'ipqcCMasterControl'})){
    const ab=module==='ipqc-ab',root=JSON.parse(snap.values[key]),control=ab?root.moduleDraft:module==='fqc'?root.libraries.fqc:root;
    const flow=control.workflow,group=ab?root.scopes['A:G-A'].workflow:flow;
    const row=group.working.items.find(item=>item.equipmentId==='source');
    const fields=module==='fqc'?{equipmentId:'target',tool:preview.equipment.find(item=>item.id==='target').pieceMark}:module==='ipqc-c'?{equipmentId:'target'}:{equipmentId:'target',inspectionMode:'equipment'};
    const patches=Object.entries(fields).map(([k,value])=>({op:'set',path:['items',{id:row.id},k],value}));
    const change={patches,guards:patches.map(p=>({path:p.path,value:row[p.path[2]]}))};
    const revision=snap.revision,command={clientId:'synthetic-calibration-guard',sequence:1,operationId:randomUUID(),action:'save',generation:flow.generation,expectedRevision:flow.revision,equipmentTransferOpen:true,equipmentTransferRevision:revision,
     ...(ab?{moduleAction:'save-local-v1',input:{stateRevision:revision,scopes:[{scope:'A:G-A',generation:group.generation,baseId:group.active.id,changes:[change]}]}}:module==='ipqc-c'?{localChanges:[change]}:{...change,moduleAction:'save-local-v1',input:module==='fqc'?{matrixCells:[]}:{}})};
    const res=await f.request('/api/'+module+'/workflow?caseMetadata=1'+(ab?'&module=1':''),'frank','POST',{command},{'X-Process-Expected-Actor':'frank'});
    const payload=await res.json();assert.equal(res.status,422,module+' '+JSON.stringify(payload));
    assert.match(JSON.stringify(payload),/EQUIPMENT_UNAVAILABLE/,module);
   }
   const unchanged=await snapshot(f);assert.equal(unchanged.revision,snap.revision);assert.deepEqual(unchanged.envelope,snap.envelope);
  }
 }finally{await f.close();}
});

test('AB module saved reference survives a different group working choice for retirement checks',async()=>{
 const f=await setup('1','0',{transfer:true});
 try{
  const {values}=await snapshot(f),root=JSON.parse(values.ipqcABMasterControl);
  const row={id:'synthetic-row',equipmentId:'only-in-module-saved'};
  const scopes={'A:G-A':{items:[row]}},empty={'A:G-A':{items:[]}};
  root.moduleDraft={versions:[{id:'test-open',status:'draft',snapshot:{scopes:empty}}],workflow:{working:{scopes:empty},saved:{content:{scopes}}}};
  const blockers=()=>f.load('lib/piece-calibration-master.ts').blockingEquipmentStandards({...values,ipqcABMasterControl:JSON.stringify(root)},row.equipmentId);
  assert.deepEqual(Array.from(blockers()),['IPQC-AB A:G-A']);
  root.moduleDraft.versions[0].status='superseded';assert.deepEqual(Array.from(blockers()),[]);
  root.moduleDraft.versions[0].status='pending';delete root.moduleDraft.workflow.saved.content.scopes;
  assert.throws(blockers,/EQUIPMENT_REFERENCES_UNVERIFIED/);
 }finally{await f.close();}
});
