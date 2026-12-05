import {releaseStatements,retainStateStatement,replaceStateStatement} from './release-replace.mjs';

// Exactly the three writes made by the maintenance command, never an import
// or overwrite-restore primitive. The held prior revision is also a SQL witness.
export async function replaceProjectedRelease(db,input,catalog,readSource){
  const {oldId,newId,now,revision,stored}=input;
  const previous=await db.prepare('SELECT "values" FROM shared_state WHERE id=1 AND revision=?').bind(revision).first();
  if(!previous)return false;
  const next=revision+1;
  const [retain,replace,capture]=releaseStatements(db,input);
  const history=(id,rev,values,reason)=>({id,revision:rev,values,reason,actor:'release',created_at:now});
  try{
    await catalog.writeProjectedRows([
      {table:'state_backups',row:history(oldId,revision,previous.values,'發布覆蓋前完整資料庫'),statement:retain,readSource},
      {table:'shared_state',row:{id:1,revision:next,values:stored,updated_at:now},statement:replace,readSource},
      {table:'state_backups',row:history(newId,next,stored,'發布後新資料庫完整備份'),statement:capture,readSource},
    ]);
    return true;
  }catch(error){
    if(error.message==='CUT_ROW_NO_MATCH')return false;
    if(error.message==='CUT_WRITE_CONFLICT'&&!(await db.prepare('SELECT id FROM shared_state WHERE id=1 AND revision=?').bind(revision).first()))return false;
    throw error;
  }
}

export async function replaceProjectedHandoff(db,history,prepare,catalog,readSource){
  const original=await db.prepare('SELECT "values" FROM shared_state WHERE id=1 AND revision=?').bind(history.revision).first();
  if(!original)return null;
  const row=await prepare();
  try{
    await catalog.writeProjectedRows([
      {table:'state_backups',row:{...history,values:original.values},statement:retainStateStatement(db,history),readSource},
      {table:'shared_state',row,statement:replaceStateStatement(db,row,history.revision),readSource},
    ]);
    return row.updated_at;
  }catch(error){
    if(error.message==='CUT_ROW_NO_MATCH')return null;
    if(error.message==='CUT_WRITE_CONFLICT'&&!(await db.prepare('SELECT id FROM shared_state WHERE id=1 AND revision=?').bind(history.revision).first()))return null;
    throw error;
  }
}
