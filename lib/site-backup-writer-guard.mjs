// Isolated enrollment DDL only. Omitted from automatic deployment migrations.
// A D1 statement cannot observe the middle of another atomic batch. An
// admitted operation opens and closes its permit in that SAME batch.
import {columns,check} from './site-backup-format.mjs';
const sources=Object.keys(columns);
const gate='backup_source_gate';
const operations=['INSERT','UPDATE','DELETE'];
const triggers=sources.flatMap((table,i)=>operations.map(op=>{
  const name='backup_source_'+table+'_'+op.toLowerCase();
  return {name,sql:`CREATE TRIGGER "${name}" BEFORE ${op} ON "${table}" BEGIN
    SELECT CASE WHEN (SELECT ticket FROM ${gate} WHERE id=1) IS NULL THEN RAISE(ABORT,'BACKUP_UNADMITTED_D1_WRITE') END;
    UPDATE backup_source_change SET generation=generation+1 WHERE source=${i};
  END`};
}));

export const writerGuardDDL=[
  'CREATE TABLE '+gate+'(id INTEGER PRIMARY KEY CHECK(id=1),ticket TEXT,open_count INTEGER NOT NULL CHECK(open_count=1))',
  'INSERT INTO '+gate+' VALUES(1,NULL,1)',
  'CREATE TABLE backup_source_change(source INTEGER PRIMARY KEY,generation INTEGER NOT NULL)',
  ...sources.map((_,i)=>'INSERT INTO backup_source_change VALUES('+i+',0)'),
  ...triggers.map(t=>t.sql)
];

// Called only at an explicitly authorized offline enrollment boundary. Never
// infer R2 exclusivity, full baseline coverage or a portable cut from this.
export async function inspectWriterGuard(db){
  const catalog=await db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND name GLOB 'backup_source_*' ORDER BY name").all();
  const expected=new Map(triggers.map(t=>[t.name,t.sql]));
  check(catalog.success===true&&catalog.results.length===expected.size&&catalog.results.every(r=>expected.get(r.name)===r.sql),'BACKUP_D1_GUARD_INCOMPLETE');
  const snapshot=await db.batch([db.prepare('SELECT ticket,open_count FROM '+gate+' WHERE id=1'),db.prepare('SELECT source,generation FROM backup_source_change ORDER BY source')]);
  const [admission,generations]=snapshot;
  check(admission.results?.length===1&&admission.results[0].ticket===null&&admission.results[0].open_count===1&&generations.results?.length===sources.length,'BACKUP_D1_GUARD_INCOMPLETE');
  return Object.fromEntries(generations.results.map(({source,generation},i)=>{
    check(source===i&&Number.isSafeInteger(generation)&&generation>=0,'BACKUP_D1_GUARD_INCOMPLETE');
    return [sources[i],generation];
  }));
}

export async function admittedD1Batch(db,statements){
  check(Array.isArray(statements)&&statements.length>0&&statements.length<=90,'BACKUP_D1_BATCH');
  const ticket=crypto.randomUUID();
  const open=db.prepare('UPDATE '+gate+' SET open_count=CASE WHEN ticket IS NULL THEN 1 ELSE 0 END,ticket=? WHERE id=1').bind(ticket);
  const close=db.prepare('UPDATE '+gate+' SET open_count=CASE WHEN ticket=? THEN 1 ELSE 0 END,ticket=NULL WHERE id=1').bind(ticket);
  const results=await db.batch([open,...statements,close]);
  check(results[0]?.meta?.changes===1&&results.at(-1)?.meta?.changes===1,'BACKUP_D1_GUARD_INCOMPLETE');
  return results.slice(1,-1);
}
