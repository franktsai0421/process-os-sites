import {createHash} from 'node:crypto';
import {isSecretField} from './snapshot-redaction.mjs';
import {snapshotTables} from './snapshot-d1-r2.mjs';

export const format='PROCESS_OS_SITE_BACKUP_V1', magic='PROCESS-OS-BACKUP/1\n', end='\nPROCESS-OS-BACKUP-COMPLETE/1\n';
export const limits=Object.freeze({header:12*1024**2,object:32*1024**2,total:512*1024**2,objects:10000,rows:10000});
export const columns={...snapshotTables,access_events:['id','actor_id','module','operation_id','action','occurred_at','received_at','updated_at','outcome','verified_at','status','version','notes','history','update_receipts'],access_event_exports:['id','actor_id','operation_id','digest','generated_at','modules','ids','count','size','sha256']};
export const sha=data=>createHash('sha256').update(data).digest('hex');
export const bytes=text=>new TextEncoder().encode(text);
export const decode=data=>new TextDecoder('utf-8',{fatal:true}).decode(data);
export const hex=/^[a-f0-9]{64}$/;
export function check(ok,code='BACKUP_INVALID'){if(!ok)throw Error(code);}
export const privateField=key=>isSecretField(key)||/^(?:authEpoch|routineResetEnrollments|maintenanceMode|backupSettings|sessionState|sessionId|refreshToken|passwordSalt|passwd|pwd|serviceKey|serviceToken|signingSecret|bootstrapKey|credential|credentials|privateKeyPem|oldPassword|newPassword|currentPassword|passwordConfirmation|passphrase|serviceAccountKey|signingPrivateKey|clientKey|jwt|jwtSecret|apiSecret|.*(?:accessToken|sessionToken|passwordHash|signingKey|apiKey|privateKey|serviceKey|sessionSecret))$/i.test(key.replace(/[_-]/g,''));
export const schema=sha(JSON.stringify(columns));
export const sameKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('\0')===keys.slice().sort().join('\0');

// These are the existing initialization, transport and authentication stores.
export const operationalTables=['process_snapshot_transfers','process_snapshot_chunks','process_snapshot_resource_audits','process_import_budget','process_import_attempts','process_import_retirements','process_import_capabilities','process_import_native_requests','process_import_native_operations','process_import_verify_capabilities','process_import_verify_maintenance','process_import_c273_observation','process_import_verify_v19_admission','process_import_verify_v19_supersession'];
const knownTables=new Set([...Object.keys(columns),...operationalTables,'process_snapshot_target','process_snapshot_activations','process_owner_bootstrap','process_login_limits','process_revoked_sessions','_cf_KV','_cf_METADATA','sqlite_sequence','d1_migrations','__drizzle_migrations']);
export async function verifySchema(db){
  const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  check(tables.success&&tables.results.every(row=>knownTables.has(row.name)),'BACKUP_UNKNOWN_TABLE');
  const entries=Object.entries(columns);
  const result=await db.batch(entries.map(([table])=>db.prepare('PRAGMA table_info("'+table+'")')));
  check(entries.every(([,fields],i)=>result[i]?.success&&result[i].results.map(col=>col.name).sort().join('|')===fields.slice().sort().join('|')),'BACKUP_SCHEMA');
}
export async function captureTables(db){
  await verifySchema(db);
  const statements=[];
  for(const [name,fields] of Object.entries(columns)){
    const size=fields.map(f=>'coalesce(length(cast("'+f+'" as blob)),0)').join('+');
    const within='(SELECT COUNT(*) FROM "'+name+'")<='+limits.rows+' AND (SELECT COALESCE(SUM('+size+'),0) FROM "'+name+'")<='+limits.header;
    statements.push(db.prepare('SELECT COUNT(*) AS n,COALESCE(SUM('+size+'),0) AS bytes FROM "'+name+'"'),db.prepare('SELECT * FROM "'+name+'" WHERE '+within+' ORDER BY id'));
  }
  const results=await db.batch(statements),tables={};let total=0;
  for(const [i,[name,fields]] of Object.entries(columns).entries()){
    const count=results[i*2]?.results?.[0],rows=results[i*2+1]?.results;
    check(results[i*2]?.success&&results[i*2+1]?.success&&count&&rows?.length===count.n&&rows.length<=limits.rows&&(total+=count.bytes)<=limits.header,'BACKUP_DATABASE_CAPACITY');
    check(rows.every(row=>sameKeys(row,fields)),'BACKUP_SCHEMA');tables[name]=rows;
  }
  check(tables.shared_state.length===1&&tables.shared_state[0].id===1&&tables.web_feedback_store.length<=1,'BACKUP_SCHEMA');
  return tables;
}

// Fixed-width header length plus raw object bodies. The terminal marker is
// emitted only after a fresh source fence. No base64 copy of the entire file.
export function archivePrefix(length){
  check(Number.isSafeInteger(length)&&length>0&&length<=limits.header,'BACKUP_HEADER_CAPACITY');
  return bytes(magic+String(length).padStart(8,'0')+'\n');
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
    const prefix=decode(await read(magic.length+9)),length=Number(prefix.slice(magic.length,-1));
    check(prefix===decode(archivePrefix(length)),'BACKUP_FORMAT');
    const header=await read(length),manifest=JSON.parse(decode(header));
    return {manifest,digest:sha(header),read,close,async finish(){check(decode(await read(end.length))===end&&offset===pending.length&&(await reader.read()).done,'BACKUP_TRAILING_OR_INCOMPLETE');await close();}};
  }catch(error){await close();throw error;}
}
