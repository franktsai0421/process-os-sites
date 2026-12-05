import {createGraph,portableJson} from './site-backup-graph.mjs';
import {decode,check,sha} from './site-backup-format.mjs';
import {checkpointPhotoKeys,planResetCheckpoint,resetPredecessor,prepareResetCheckpoint,recoverResetCheckpoint} from './piece-calibration-checkpoint.mjs';

// Candidate decoder selected only by the isolated writer binding. The ordinary
// route keeps its existing read path and does not parse a command during auth.
/** @returns {null|Promise<{revision:number,values:Record<string,string>}|null>} */
export function calibrationResetSource(_row,_action,_bucket){return null;}
export async function projectedResetSource(row,action,bucket,openState){
  let name;try{name=await action();}catch{return null;}
  if(name!=='reset'&&name!=='resetPreview')return null;
  try{return {revision:row.revision,values:(await openState(row.values,bucket)).values};}
  catch{throw Error('CALIBRATION_UNAVAILABLE');}
}

// Both backends run the original inverse validation and the original bound CAS.
export async function calibrationResetWrite(input,_stored,_preparedJob){
  const checkpoint=await prepareResetCheckpoint(input);
  return {...checkpoint,encode:(_next,encodeOriginal)=>encodeOriginal(),run:(db,sql,args,_row)=>db.prepare(sql).bind(...args).run()};
}

function inlineValues(stored){
  if(typeof stored!=='string'||stored.length>128*1024||new TextEncoder().encode(stored).length>128*1024)throw Error('CUT_RECOVERY_INLINE_REQUIRED');
  const values=JSON.parse(stored);
  if(!values||Array.isArray(values)||typeof values!=='object'||values.__processR2||values.__processRecords||values.__processChunks)throw Error('CUT_RECOVERY_INLINE_REQUIRED');
  return values;
}
export async function projectedCalibrationReset(input,stored,{preparedJob,catalog,db,readSource,stageBucket=b=>b}){
  const plan=await planResetCheckpoint(input,catalog.resetMetadata);
  const envelope=JSON.parse(stored);
  const large=stored.length>128*1024||new TextEncoder().encode(stored).length>128*1024||['__processR2','__processRecords','__processChunks'].some(k=>Object.hasOwn(envelope,k))||
    plan.media.length>8||plan.media.reduce((n,m)=>n+m.size,plan.data.length)>1024*1024;
  if(large)return durableReset(input,stored,plan,{catalog,db,readSource,preparedJob});
  inlineValues(stored);
  const operation=await catalog.beginMaintenance('reset',db);
  const checkpoint=await prepareResetCheckpoint({...input,bucket:stageBucket(operation.bucket)});
  return {...checkpoint,encode(next){
    const encoded=JSON.stringify(next());inlineValues(encoded);return encoded;
  },async run(_db,sql,args,row){
    try{
      await operation.commit({table:'shared_state',row,statement:db.prepare(sql).bind(...args),readSource},checkpoint.id);
      return {meta:{changes:1}};
    }catch(error){
      if(['CUT_ROW_NO_MATCH','CUT_WRITE_CONFLICT'].includes(error.message))return {meta:{changes:0}};
      throw error;
    }
  }};
}

// Internal maintenance only. Ordinary employees have no HTTP inverse endpoint.
// The inverse uses the same verified native source codec as the reset.
export async function recoverProjectedCalibration({catalog,db,checkpoint,revision,retirementAllowed,sourceBucket}){
  const operation=await catalog.beginMaintenance('recover',db);
  const prior=await db.prepare('SELECT * FROM shared_state WHERE id=1').first();
  if(!prior||!Number.isSafeInteger(revision)||revision<1||!(/^[a-f0-9]{64}$/.test(checkpoint)))throw Error('CUT_RECOVERY_INPUT');
  const state=await catalog.maintenanceState(prior.values,sourceBucket),values=state.values;
  const ledger=JSON.parse(values.pieceCalibrationLedger),master=JSON.parse(values.routineEquipmentControl),last=ledger.audit.at(-1);
  if(prior.revision===revision+1&&last?.action==='calibration-reset-recovered'&&last.checkpoint===checkpoint)return {revision:prior.revision,replayed:true};
  if(prior.revision!==revision)throw Error('CUT_RECOVERY_REVISION');
  const object=await catalog.maintenanceObject('piece-calibration/recovery/v1/'+checkpoint+'.json');
  check(object&&sha(object.raw)===checkpoint,'PREP_MANIFEST_UNSAFE');
  const point=JSON.parse(decode(object.raw));
  const large=state.encoded||point.media.length>8||point.media.reduce((n,m)=>n+m.size,object.size)>1024*1024||prior.values.length>128*1024;
  if(large){
    check(JSON.stringify(checkpointPhotoKeys(point.delta,point.support))===JSON.stringify(point.media.map(m=>m.key)),'PREP_MANIFEST_UNSAFE');
    const {restored,changedMaster}=await resetPredecessor(point,ledger,master,checkpoint,false);
    for(const [,piece] of point.delta.retired)check(typeof retirementAllowed==='function'&&await retirementAllowed(piece.id)===true,'PREP_RETIREMENT');
    restored.audit=[...restored.audit,{...ledger.audit.at(-1)},{action:'calibration-reset-recovered',intentDigest:point.intent,checkpoint}];
    const items=await catalog.recoveryItems(point.media);
    // Verify the manifest is still reachable at the same logical path.
    items.push({path:'piece-calibration/recovery/v1/'+checkpoint+'.json',descriptor:{size:object.size,type:'application/json',metadata:{},sha256:checkpoint},load:()=>object.raw});
    const job=await catalog.prepareMaintenance({intent:sha('recover/'+checkpoint),revision,stored:prior.values,items},db);
    const progress=await job.advance();if(!progress.done)return {progress};
    const row={id:1,revision:revision+1,updated_at:new Date().toISOString(),values:await state.encode({...values,pieceCalibrationLedger:JSON.stringify(restored),routineEquipmentControl:JSON.stringify(changedMaster)})};

    const statement=db.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=? AND "values"=?').bind(row.revision,row.values,row.updated_at,revision,prior.values);
    await job.commit({table:'shared_state',row,statement,readSource:k=>sourceBucket.get(k)});return {revision:row.revision,replayed:false};
  }
  const result=await recoverResetCheckpoint({bucket:operation.bucket,id:checkpoint,ledger,master,retirementAllowed});
  const row={id:1,revision:revision+1,updated_at:new Date().toISOString(),values:JSON.stringify({...values,pieceCalibrationLedger:JSON.stringify(result.ledger),routineEquipmentControl:JSON.stringify(result.master)})};
  inlineValues(row.values);
  const statement=db.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=? AND "values"=?').bind(row.revision,row.values,row.updated_at,revision,prior.values);
  await operation.commit({table:'shared_state',row,statement},checkpoint);
  return {revision:row.revision,replayed:false};
}

async function durableReset(input,stored,plan,{catalog,db,readSource,preparedJob}){
  const {point,media,data,id,manifest}=plan;
  const before=input.checkedValues??(await catalog.maintenanceState(stored,input.bucket)).values;
  check(before.pieceCalibrationLedger&&before.routineEquipmentControl,'PREP_ROW_LAYOUT');
  const keys=new Set([manifest]);
  const items=media.map(m=>{
    const path='piece-calibration/recovery/v1/media/'+m.key;keys.add(path);keys.add(m.key);
    return {path,source:m.key,sourceVersion:Number(m.version),descriptor:{size:m.size,type:m.mime,metadata:{},sha256:m.etag}};
  });
  check(data.length<=512*1024,'PREP_MANIFEST_LIMIT');
  const text=decode(data),graph=createGraph({keys,records:{portableStrings:true},read:()=>{throw Error('PREP_MANIFEST_REFERENCE');}});
  check(portableJson(text,await graph.visit(point))===text,'PREP_MANIFEST_UNSAFE');
  await resetPredecessor(point,input.after,input.nextMaster,id,true);
  items.push({path:manifest,descriptor:{size:data.length,type:'application/json',metadata:{},sha256:id},load:()=>data});
  const job=await catalog.prepareMaintenance({intent:point.intent,revision:point.revision,stored,items},db);
  if(preparedJob!==undefined)check(preparedJob===job.id,'PREP_STALE_OR_CLOSED');
  const progress=await job.advance();
  if(!progress.done||preparedJob!==job.id)return {progress:{...progress,...(progress.done?{id:job.id}:{})}};
  return {id,confirmSources:input.beforeArchiveWrite,async encode(next){
    const v=next();
    for(const key of new Set([...Object.keys(before),...Object.keys(v)])){
      if(key!=='pieceCalibrationLedger'&&key!=='routineEquipmentControl')check(before[key]===v[key],'PREP_SOURCE_CHANGED');
    }
    const current=await catalog.maintenanceState(stored,input.bucket);
    return current.encode(v);
  },async run(_db,sql,args,row){
    // A legacy inline route CAS may only bind revision. Also witness the exact original envelope.
    const guarded=db.prepare(sql+' AND "values"=?').bind(...args,stored);
    await job.commit({table:'shared_state',row,statement:guarded,readSource});return {meta:{changes:1}};
  }};
}
