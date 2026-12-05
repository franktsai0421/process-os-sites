// This adapter receives trusted statements from the enrolled route modules.
// D1 executes their complete predicates and original bound arguments.
const sharedUpdate=/^UPDATE\s+shared_state\s+SET\s+revision\s*=\s*\?\s*,\s*"values"\s*=\s*\?\s*,\s*updated_at\s*=\s*\?\s+WHERE\s+id\s*=\s*1\s+AND\s+revision\s*=\s*\?(?:\s+AND\s+[^;]+)?$/i;
const history='INSERT OR IGNORE INTO state_backups(id,revision,"values",reason,actor,created_at) VALUES(?,?,?,?,?,?)';
const historyFromCurrent='INSERT INTO state_backups(id,revision,"values",reason,actor,created_at) SELECT ?,revision,"values",?,?,? FROM shared_state WHERE id=1 AND revision=?';
const changes=count=>({meta:{changes:count}});

export function projectedModuleStatement({db,sql,catalog,readSource}){
  if(/^\s*SELECT\b/i.test(sql)&&!sql.includes(';'))return db.prepare(sql);
  const shared=sharedUpdate.test(sql);
  if(!shared&&sql!==history&&sql!==historyFromCurrent)throw Error('CUT_MODULE_STATEMENT');
  const original=db.prepare(sql);
  return {
    bind(...args){
      return {async run(){
        let row;
        if(shared)row={id:1,revision:args[0],values:args[1],updated_at:args[2]};
        else if(sql===history)row={id:args[0],revision:args[1],values:args[2],reason:args[3],actor:args[4],created_at:args[5]};
        else{
          const [id,reason,actor,created_at,revision]=args;
          const prior=await db.prepare('SELECT "values" FROM shared_state WHERE id=1 AND revision=?').bind(revision).first();
          if(!prior)return changes(0);
          row={id,reason,actor,created_at,revision,values:prior.values};
        }
        try{
          await catalog.writeProjectedRow({table:shared?'shared_state':'state_backups',row,statement:original.bind(...args),readSource});
          return changes(1);
        }catch(error){
          if(error.message==='CUT_ROW_NO_MATCH')return changes(0);
          if(shared&&error.message==='CUT_WRITE_CONFLICT'){
            const actual=await db.prepare('SELECT revision FROM shared_state WHERE id=1').first();
            if(actual?.revision!==args[3])return changes(0);
          }
          throw error;
        }
      }};
    }
  };
}
