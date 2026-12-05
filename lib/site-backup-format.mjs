import {createHash} from 'node:crypto';
import {isSecretField} from './snapshot-redaction.mjs';
import {snapshotTables} from './snapshot-d1-r2.mjs';

export const formatV1='PROCESS_OS_SITE_BACKUP_V1',format='PROCESS_OS_SITE_BACKUP_V2';
const magic=version=>'PROCESS-OS-BACKUP/'+version+'\n';
export const end=version=>'\nPROCESS-OS-BACKUP-COMPLETE/'+version+'\n';
export const limits=Object.freeze({header:12*1024**2,document:12*1024**2,object:32*1024**2,total:512*1024**2,objects:10000,rows:10000});
export const columns={...snapshotTables,access_events:['id','actor_id','module','operation_id','action','occurred_at','received_at','updated_at','outcome','verified_at','status','version','notes','history','update_receipts'],access_event_exports:['id','actor_id','operation_id','digest','generated_at','modules','ids','count','size','sha256']};
export function currentAuthorityKeys(tables){
  const current=JSON.parse(tables.shared_state[0].values),refs=current.__processRecords?.values;
  const policy=['platformUsers','processAccessControl','processCustomRoles','processRoleTemplateOverrides'];
  return new Set([current.__processR2?.key,...policy.map(name=>refs?.[name]?.key)].filter(Boolean));
}
export const sha=data=>createHash('sha256').update(data).digest('hex');
export const bytes=text=>new TextEncoder().encode(text);
export const decode=data=>new TextDecoder('utf-8',{fatal:true}).decode(data);
export const hex=/^[a-f0-9]{64}$/;
export class BackupError extends Error {}
export function check(ok,code='BACKUP_INVALID'){if(!ok)throw new BackupError(code);}
export const privateField=key=>isSecretField(key)||/^(?:authEpoch|routineResetEnrollments|maintenanceMode|backupSettings|sessionState|sessionId|refreshToken|passwordSalt|passwd|pwd|serviceKey|serviceToken|signingSecret|bootstrapKey|credential|credentials|privateKeyPem|oldPassword|newPassword|currentPassword|passwordConfirmation|passphrase|serviceAccountKey|signingPrivateKey|clientKey|jwt|jwtSecret|apiSecret|.*(?:accessToken|sessionToken|passwordHash|signingKey|apiKey|privateKey|serviceKey|sessionSecret))$/i.test(key.replace(/[_-]/g,''));
export const schema=sha(JSON.stringify(columns));
export const sameKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('\0')===keys.slice().sort().join('\0');

// These are the existing initialization, transport and authentication stores.
export const operationalTables=['process_snapshot_transfers','process_snapshot_chunks','process_snapshot_resource_audits','process_import_budget','process_import_attempts','process_import_retirements','process_import_capabilities','process_import_native_requests','process_import_native_operations','process_import_verify_capabilities','process_import_verify_maintenance','process_import_c273_observation','process_import_verify_v19_admission','process_import_verify_v19_supersession'];
const knownTables=new Set([...Object.keys(columns),...operationalTables,'process_snapshot_target','process_snapshot_activations','process_owner_bootstrap','process_login_limits','process_revoked_sessions','_cf_KV','_cf_METADATA','sqlite_sequence','d1_migrations','__drizzle_migrations']);
// SQLite creates this reserved name when D1 analyzes indexes. Its statistics
// are local to the database. Never treat a prefix or a lookalike as internal.
const plannerTable='sqlite_stat1';
const sitesLedger='__appgarden_migrations';
const sitesLedgerSql='CREATE TABLE __appgarden_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)';

// The hosted catalog quotes the table name. Wrangler's equivalent local DDL
// leaves it unquoted and indents each column. Compare the full definition.
function matchesSitesLedger(sql){
  const normalized=sql.replace('CREATE TABLE "__appgarden_migrations"','CREATE TABLE __appgarden_migrations')
    .replace(/\s+/g,' ').replace(/\s*([(),])\s*/g,'$1');
  return normalized===sitesLedgerSql;
}

function schemaRowsError(result){
  if(result?.success===false)return 'BACKUP_SCHEMA_QUERY';
  if(result?.success!==true||!Array.isArray(result.results))return 'BACKUP_SCHEMA_RESULT';
  const names=new Set();
  for(const row of result.results){
    if(typeof row?.name!=='string'||!row.name||names.has(row.name))return 'BACKUP_SCHEMA_RESULT';
    names.add(row.name);
  }
  return null;
}

function countQuery(trace,statements){
  trace?.count('d1Calls');trace?.count('d1Statements',statements);
}
export async function inspectBackupSchema(db,trace){
  let catalog;
  try{countQuery(trace,1);catalog=await db.prepare(`SELECT name, CASE WHEN name='${sitesLedger}' THEN sql END AS ledger_sql
    FROM sqlite_schema WHERE type='table' ORDER BY name`).all();}
  catch{return {error:'BACKUP_SCHEMA_QUERY'};}
  const catalogError=schemaRowsError(catalog);
  if(catalogError)return {error:catalogError};
  const names=new Set(catalog.results.map(row=>row.name));
  const summary={tableCount:names.size,sqliteStat1:names.has(plannerTable)};
  const ledger=catalog.results.find(row=>row.name===sitesLedger);
  if(ledger){
    if(typeof ledger.ledger_sql!=='string')return {...summary,error:'BACKUP_SCHEMA_RESULT'};
    if(!matchesSitesLedger(ledger.ledger_sql))return {...summary,error:'BACKUP_SCHEMA_PLATFORM_LEDGER',table:sitesLedger};
    summary.sitesMigrationLedger=true;
  }
  const unknown=[...names].filter(name=>!knownTables.has(name)&&name!==plannerTable&&name!==sitesLedger);
  if(unknown.length){
    // Only the explicit owner diagnostic returns these bounded identifiers.
    const unknownTables=unknown.filter(name=>/^[A-Za-z_][A-Za-z_0-9]{0,63}$/.test(name)).slice(0,5);
    return {...summary,error:'BACKUP_UNKNOWN_TABLE',unknownCount:unknown.length,unknownTables};
  }
  const entries=Object.entries(columns);
  const missing=entries.filter(([table])=>!names.has(table)).map(([table])=>table);
  if(missing.length)return {...summary,error:'BACKUP_SCHEMA_MISSING_TABLE',missing};
  let results;
  try{countQuery(trace,entries.length);results=await db.batch(entries.map(([table])=>db.prepare('PRAGMA table_info("'+table+'")')));}
  catch{return {...summary,error:'BACKUP_SCHEMA_QUERY'};}
  if(!Array.isArray(results)||results.length!==entries.length)return {...summary,error:'BACKUP_SCHEMA_RESULT'};
  for(const [i,[table,fields]] of entries.entries()){
    const error=schemaRowsError(results[i]);
    if(error)return {...summary,error,table};
    const actual=new Set(results[i].results.map(row=>row.name));
    if(actual.size!==fields.length||!fields.every(field=>actual.has(field))){
      return {...summary,error:'BACKUP_SCHEMA_COLUMNS',table};
    }
  }
  return summary;
}

export async function verifySchema(db,trace){
  const result=await inspectBackupSchema(db,trace);
  check(!result.error,result.error);
}
async function tableBatch(db,statements,trace){
  countQuery(trace,statements.length);
  let results;
  try{results=await db.batch(statements);}catch{throw new BackupError('BACKUP_DATABASE_QUERY');}
  check(Array.isArray(results)&&results.length===statements.length,'BACKUP_DATABASE_RESULT');
  for(const result of results){
    check(result?.success!==false,'BACKUP_DATABASE_QUERY');
    check(result?.success===true&&Array.isArray(result.results),'BACKUP_DATABASE_RESULT');
  }
  return results;
}
export async function captureTables(db,trace){
  await verifySchema(db,trace);
  // Size all five tables before materializing rows. Each second-phase query
  // enforces its admitted budget again inside the native D1 batch.
  const plans=Object.entries(columns).map(([name,fields])=>{
    const size=fields.map(f=>'coalesce(length(cast("'+f+'" as blob)),0)').join('+');
    return {name,fields,usage:'SELECT COUNT(*) AS n,COALESCE(SUM('+size+'),0) AS bytes FROM "'+name+'"'};
  });
  const counts=await tableBatch(db,plans.map(p=>db.prepare(p.usage)),trace);
  let total=0;
  const statements=plans.map((p,i)=>{
    const count=counts[i].results[0];
    check(counts[i].results.length===1&&Number.isSafeInteger(count?.n)&&count.n>=0&&
      Number.isSafeInteger(count.bytes)&&count.bytes>=0&&(count.n!==0||count.bytes===0),'BACKUP_DATABASE_RESULT');
    total+=count.bytes;
    check(count.n<=limits.rows&&total<=limits.header,'BACKUP_DATABASE_CAPACITY');
    // An admitted nonempty table produces zero rows on a budget mismatch.
    // For an admitted empty table a separate COUNT is sufficient; fetch no rows.
    if(count.n===0)return db.prepare('SELECT COUNT(*) AS n FROM "'+p.name+'"');
    return db.prepare('SELECT * FROM "'+p.name+'" WHERE (SELECT n=? AND bytes=? FROM ('+p.usage+')) ORDER BY id').bind(count.n,count.bytes);
  });
  const results=await tableBatch(db,statements,trace),tables={};
  for(const [i,p] of plans.entries()){
    const admitted=counts[i].results[0],result=results[i];
    if(admitted.n===0){
      const n=result.results[0]?.n;
      check(result.results.length===1&&Number.isSafeInteger(n)&&n>=0,'BACKUP_DATABASE_RESULT');
      check(n===0,'BACKUP_SOURCE_CHANGED');
      tables[p.name]=[];continue;
    }
    const rows=result.results;check(rows.length===admitted.n,'BACKUP_SOURCE_CHANGED');
    check(rows.every(row=>sameKeys(row,p.fields)),'BACKUP_SCHEMA');tables[p.name]=rows;
  }
  check(tables.shared_state.length===1&&tables.shared_state[0].id===1&&tables.web_feedback_store.length<=1,'BACKUP_SCHEMA');
  return tables;
}

// Fixed-width header length plus raw object bodies. The terminal marker is
// emitted only after a fresh source fence. No base64 copy of the entire file.
export function archivePrefix(length,version=2){
  check(Number.isSafeInteger(length)&&length>0&&length<=limits.header,'BACKUP_HEADER_CAPACITY');
  return bytes(magic(version)+String(length).padStart(8,'0')+'\n');
}
export async function openArchive(body){
  check(body,'BACKUP_FILE_REQUIRED');
  const reader=body.getReader();let pending,offset=0,total=0,closed=false;
  async function read(size){
    check(Number.isSafeInteger(size)&&size>=0&&size<=limits.object&&(total+=size)<=limits.total,'BACKUP_CAPACITY');
    const out=new Uint8Array(size);let used=0;
    while(used<size){
      if(!pending||offset===pending.length){const part=await reader.read();check(!part.done,'BACKUP_TRUNCATED');pending=part.value;offset=0;}
      const count=Math.min(size-used,pending.length-offset);out.set(pending.subarray(offset,offset+count),used);used+=count;offset+=count;
    }
    return out;
  }
  async function close(){if(!closed){closed=true;await reader.cancel().catch(()=>{});reader.releaseLock();}}
  try{
    const prefix=decode(await read(magic(1).length+9)),version=prefix.startsWith(magic(1))?1:2,length=Number(prefix.slice(magic(1).length,-1));
    check(prefix===decode(archivePrefix(length,version)),'BACKUP_FORMAT');
    const header=await read(length),manifest=JSON.parse(decode(header));
    return {version,manifest,digest:sha(header),read,close,async finish(){check(decode(await read(end(version).length))===end(version)&&offset===pending.length&&(await reader.read()).done,'BACKUP_TRAILING_OR_INCOMPLETE');await close();}};
  }catch(error){await close();throw error;}
}
