import {prepareResetCheckpoint,recoverResetCheckpoint} from './piece-calibration-checkpoint.mjs';

// Both backends run the original inverse validation and the original bound CAS.
export async function calibrationResetWrite(input,_stored){
  const checkpoint=await prepareResetCheckpoint(input);
  return {...checkpoint,encode:(_next,encodeOriginal)=>encodeOriginal(),run:(db,sql,args,_row)=>db.prepare(sql).bind(...args).run()};
}

function inlineValues(stored){
  if(typeof stored!=='string'||stored.length>128*1024||new TextEncoder().encode(stored).length>128*1024)throw Error('CUT_RECOVERY_INLINE_REQUIRED');
  const values=JSON.parse(stored);
  if(!values||Array.isArray(values)||typeof values!=='object'||values.__processR2||values.__processRecords||values.__processChunks)throw Error('CUT_RECOVERY_INLINE_REQUIRED');
  return values;
}
export async function projectedCalibrationReset(input,stored,{catalog,db,readSource,stageBucket=b=>b}){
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
// Refuse non-inline layouts until the encoded after-image can be prepared safely.
export async function recoverProjectedCalibration({catalog,db,checkpoint,revision,retirementAllowed}){
  const operation=await catalog.beginMaintenance('recover',db);
  const prior=await db.prepare('SELECT * FROM shared_state WHERE id=1').first();
  if(!prior||!Number.isSafeInteger(revision)||revision<1||!(/^[a-f0-9]{64}$/.test(checkpoint)))throw Error('CUT_RECOVERY_INPUT');
  const values=inlineValues(prior.values);
  const ledger=JSON.parse(values.pieceCalibrationLedger),master=JSON.parse(values.routineEquipmentControl),last=ledger.audit.at(-1);
  if(prior.revision===revision+1&&last?.action==='calibration-reset-recovered'&&last.checkpoint===checkpoint)return {revision:prior.revision,replayed:true};
  if(prior.revision!==revision)throw Error('CUT_RECOVERY_REVISION');
  const result=await recoverResetCheckpoint({bucket:operation.bucket,id:checkpoint,ledger,master,retirementAllowed});
  const row={id:1,revision:revision+1,updated_at:new Date().toISOString(),values:JSON.stringify({...values,pieceCalibrationLedger:JSON.stringify(result.ledger),routineEquipmentControl:JSON.stringify(result.master)})};
  inlineValues(row.values);
  const statement=db.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=? AND "values"=?').bind(row.revision,row.values,row.updated_at,revision,prior.values);
  await operation.commit({table:'shared_state',row,statement},checkpoint);
  return {revision:row.revision,replayed:false};
}
