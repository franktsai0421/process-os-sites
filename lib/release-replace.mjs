// Shared by the maintenance handler and the isolated pinned-source adapter.
export function retainStateStatement(db,{id,reason,actor,created_at,revision}){
  return db.prepare('INSERT INTO state_backups(id,revision,"values",reason,actor,created_at) SELECT ?,revision,"values",?,?,? FROM shared_state WHERE id=1 AND revision=?')
    .bind(id,reason,actor,created_at,revision);
}
export function replaceStateStatement(db,{revision,values,updated_at},previous){
  return db.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=?').bind(revision,values,updated_at,previous);
}
export function releaseStatements(db,{oldId,newId,now,revision,stored}){
  const next=revision+1;
  return [
    retainStateStatement(db,{id:oldId,reason:'發布覆蓋前完整資料庫',actor:'release',created_at:now,revision}),
    replaceStateStatement(db,{revision:next,values:stored,updated_at:now},revision),
    db.prepare('INSERT INTO state_backups(id,revision,"values",reason,actor,created_at) SELECT ?,revision,"values",?,?,? FROM shared_state WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM state_backups WHERE id=?)').bind(newId,'發布後新資料庫完整備份','release',now,next,oldId),
  ];
}
export async function replaceReleaseState(db,input){
  const results=await db.batch(releaseStatements(db,input));
  return results[1].meta.changes===1;
}

export async function writeLocalHandoff(db,history,prepare){
  const saved=await retainStateStatement(db,history).run();
  if(saved.meta.changes!==1)return null;
  const row=await prepare();
  return (await replaceStateStatement(db,row,history.revision).run()).meta.changes===1?row.updated_at:null;
}
