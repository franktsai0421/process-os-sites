import {currentAuthorityKeys,check,sha,hex,format,formatV1,decode,schema,columns,limits,sameKeys,bytes,verifySchema,operationalTables} from './site-backup-format.mjs';
import {portableJson,recordPath} from './site-backup-graph.mjs';
import {planGraph,inventory} from './site-backup-source.mjs';
import {isMediaKey,attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {isFreshBackupProject} from './sites-owner-bootstrap.mjs';
import {effectiveAccess} from './user-access';
import {assertUploadCapacity,measureD1Rows} from './snapshot-recipe-uploader.mjs';
import {passwordCredentialState} from './passwords';
import {readBoundedBody} from './snapshot-redaction.mjs';

export function freshConfiguration(values,project,origin){
  return isFreshBackupProject(project,values.PROCESS_BACKUP_FRESH_PROJECT_ID)&&values.PROCESS_IMPORT_ORIGIN===origin&&origin.startsWith('https://')&&
    values.PROCESS_IMPORT_ENABLED==='1'&&!values.PROCESS_IMPORT_ATTEMPT_JSON&&!values.PROCESS_IMPORT_RETIREMENT_JSON&&values.PROCESS_NATIVE_IMPORT_ENABLED!=='1'&&values.PROCESS_OWNER_BOOTSTRAP_ENABLED==='0'&&
    values.PROCESS_SESSION_REVOCATION_ENABLED==='1'&&values.DEMO_LOGIN_ENABLED==='false'&&
    values.PROCESS_RELEASE_DISABLED==='true'&&hex.test(values.PROCESS_IMPORT_TARGET_FINGERPRINT||'')&&
    hex.test(values.PROCESS_IMPORT_MANIFEST_SHA256||'')&&!!values.PROCESS_SESSION_SECRET;
}
export async function inspectArchive(file,site){
  const m=file.manifest;
  const framed=file.version===2;
  check(sameKeys(m,['format','schema','site','program','createdAt','tables','documents','media',...(framed?['frames']:[])])&&m.format===(framed?format:formatV1)&&
    m.schema===schema&&/^[a-f0-9]{40}$/.test(m.program)&&Number.isFinite(Date.parse(m.createdAt)),'BACKUP_FORMAT');
  check(sameKeys(m.site,['project','origin'])&&/^appgprj_[A-Za-z0-9_]+$/.test(m.site.project)&&new URL(m.site.origin).origin===m.site.origin,'BACKUP_SOURCE_SITE');
  check(sameKeys(m.tables,Object.keys(columns)),'BACKUP_SCHEMA');
  for(const [t,c] of Object.entries(columns)){
    const rows=m.tables[t];check(Array.isArray(rows)&&rows.length<=limits.rows&&rows.every(r=>sameKeys(r,c)&&Object.values(r).every(v=>v===null||typeof v==='string'||typeof v==='number'))&&new Set(rows.map(r=>r.id)).size===rows.length,'BACKUP_SCHEMA');
  }
  const current=m.tables.shared_state[0];
  check(m.tables.shared_state.length===1&&current.id===1&&Number.isSafeInteger(current.revision)&&current.revision>=0&&m.tables.web_feedback_store.length<=1,'BACKUP_SCHEMA');
  check(m.documents&&typeof m.documents==='object'&&!Array.isArray(m.documents)&&Array.isArray(m.media)&&m.media.length+Object.keys(m.documents).length<=limits.objects,'BACKUP_CAPACITY');
  if(framed)for(const key of currentAuthorityKeys(m.tables)){
    check(Object.hasOwn(m.documents,key),'BACKUP_ACCOUNT_LAYOUT');
  }
  const frames=framed?m.frames:[];
  check(Array.isArray(frames)&&Object.keys(m.documents).length+frames.length+m.media.length<=limits.objects,'BACKUP_CAPACITY');
  const pins=new Map(),index=new Map(),contexts=new Map();let consumed=0,frameBytes=0;
  for(const [i,item] of frames.entries()){
    check(sameKeys(item,['key','size'])&&typeof item.key==='string'&&recordPath.test(item.key)&&!index.has(item.key)&&
      !Object.hasOwn(m.documents,item.key)&&Number.isSafeInteger(item.size)&&item.size>0&&item.size<=limits.document,'BACKUP_DOCUMENT_FRAME');
    frameBytes+=item.size;check(frameBytes<=limits.total,'BACKUP_CAPACITY');
    index.set(item.key,i);pins.set(item.key,{key:item.key,size:item.size,type:'application/json',customMetadata:{}});
  }
  const records={portableStrings:framed,defer(key,module,depth){
    const i=index.get(key);if(i===undefined)return false;
    check(i>=consumed,'BACKUP_DOCUMENT_ORDER');
    const modules=contexts.get(key)||new Map();
    modules.set(module,Math.max(depth,modules.get(module)||0));contexts.set(key,modules);
    return true;
  }};
  for(const [key,text] of Object.entries(m.documents)){
    check(typeof text==='string','BACKUP_DOCUMENT');pins.set(key,{key,type:'application/json',size:bytes(text).length,customMetadata:{}});
  }
  let size=0;
  for(const item of m.media){
    check(sameKeys(item,['key','type','size','sha256','customMetadata'])&&isMediaKey(item.key)&&!pins.has(item.key)&&hex.test(item.sha256)&&Number.isSafeInteger(item.size)&&item.size>0&&item.size<=limits.object&&(size+=item.size)<=limits.total,'BACKUP_MEDIA');
    attachmentMetadata(item);pins.set(item.key,item);
  }
  check(size+frameBytes<=limits.total,'BACKUP_CAPACITY');
  const graph=await planGraph(m.tables,pins,async key=>{
    check(Object.hasOwn(m.documents,key),'BACKUP_REFERENCE_MISSING');return bytes(m.documents[key]);
  },records);
  check(Object.entries(m.tables).every(([name,rows])=>rows.every((row,i)=>JSON.stringify(row)===JSON.stringify(graph.tables[name][i])))&&Object.keys(graph.documents).length===Object.keys(m.documents).length&&Object.entries(graph.documents).every(([k,v])=>m.documents[k]===v),'BACKUP_UNSAFE_DOCUMENT');
  const context={...graph,events:m.tables.access_event_exports};
  const summary={source:m.site.origin,program:m.program,revision:current.revision,createdAt:m.createdAt,
    history:m.tables.state_backups.length,documents:Object.keys(m.documents).length+frames.length,attachments:m.media.length,bytes:size+frameBytes,
    sameSite:m.site.project===site.project&&m.site.origin===site.origin};
  async function verifyFrame(item,data){
    const modules=contexts.get(item.key);
    check(modules?.size,'BACKUP_UNREACHABLE_DOCUMENT');
    consumed++;contexts.delete(item.key);
    check(sha(data)===recordPath.exec(item.key)[2],'BACKUP_DOCUMENT_HASH');
    const raw=decode(data),value=JSON.parse(raw);
    for(const [module,depth] of modules){
      if(module==='platformUsers')check(Array.isArray(value)&&value.every(u=>u&&typeof u.id==='string'),'BACKUP_ACCOUNT_LAYOUT');
      const safe=await graph.visit(value,module,'',depth+1);
      check(portableJson(raw,safe)===raw,'BACKUP_UNSAFE_DOCUMENT');
    }
  }
  return {summary,async consume(stage){
    for(const item of m.media){const data=await file.read(item.size);await verifyAttachment(item,data,context);if(stage)await stage(item,data);}
    for(const item of frames){
      const data=await file.read(item.size);
      await verifyFrame(item,data);
      if(stage)await stage({key:item.key,type:'application/json',customMetadata:{}},data);
    }
    await file.finish();
  }};
}

const emptyTables=['state_backups','web_feedback_store','access_events','access_event_exports',...operationalTables];
const empty=emptyTables.map(t=>'NOT EXISTS (SELECT 1 FROM '+t+')').join(' AND ');
const assertChanged="SELECT json(CASE WHEN changes()=1 THEN 'true' ELSE 'BACKUP_TARGET_CONFLICT' END)";
const checkedBatch=async(db,statements)=>{const r=await db.batch(statements);check(r.length===statements.length&&r.every(i=>i.success),'BACKUP_TARGET_CONFLICT');};
export async function readFreshTarget({db,bucket,env,site,program,digest,manifest}){
  check(freshConfiguration(env,site.project,site.origin),'BACKUP_FRESH_DISABLED');
  check(manifest.site.project!==site.project&&manifest.site.origin!==site.origin,'BACKUP_TARGET_NOT_ISOLATED');
  check(manifest.program===program&&env.PROCESS_IMPORT_MANIFEST_SHA256===digest,'BACKUP_COMPATIBILITY');
  await verifySchema(db);
  const capacityPlan={target:{projectId:site.project,targetFingerprint:env.PROCESS_IMPORT_TARGET_FINGERPRINT},
    summary:{d1PlanningBytes:4*bytes(JSON.stringify(manifest.tables)).length+1024**2,
      r2PlanningBytes:manifest.media.reduce((n,item)=>n+item.size,0)+(manifest.frames||[]).reduce((n,item)=>n+item.size,0)+bytes(JSON.stringify(manifest.documents)).length+1024**3}};
  try{
    for(const rows of Object.values(manifest.tables))measureD1Rows(rows);
    assertUploadCapacity(capacityPlan,JSON.parse(env.PROCESS_IMPORT_CAPACITY_JSON||'null'));
  }catch{throw Error('BACKUP_TARGET_CAPACITY');}
  const row=await db.prepare('SELECT * FROM shared_state WHERE id=1').first();
  const setup=await db.prepare('SELECT * FROM process_owner_bootstrap WHERE id=1').first();
  check(setup?.project_id===site.project&&setup.target===env.PROCESS_IMPORT_TARGET_FINGERPRINT&&setup.manifest_sha===digest&&setup.program_commit===program&&setup.owner_id===env.PROCESS_IMPORT_OWNER_ID,'BACKUP_BOOTSTRAP_REQUIRED');
  const raw=row&&JSON.parse(row.values);
  check(row?.revision===0&&sameKeys(raw,['maintenanceMode','platformUsers'])&&raw.maintenanceMode==='1','BACKUP_TARGET_OCCUPIED');
  const users=JSON.parse(raw.platformUsers),owner=users[0];
  check(users.length===1&&owner?.id===setup.owner_id&&owner.role==='admin'&&owner.enabled===true&&!owner.disabled&&!owner.deletedAt&&owner.authMode!=='demo'&&passwordCredentialState(owner)==='scrypt','BACKUP_BOOTSTRAP_REQUIRED');
  const id=sha(JSON.stringify(['site-backup-v1',site.project,setup.target,digest,setup.attempt_id]));
  const target=await db.prepare('SELECT * FROM process_snapshot_target WHERE id=1').first();
  const activation=await db.prepare('SELECT * FROM process_snapshot_activations LIMIT 2').all();
  check(activation.success&&(!target&&!activation.results.length||target?.transfer_id===id&&target.target===setup.target&&activation.results.length===1&&activation.results[0].transfer_id===id&&activation.results[0].phase==='desktop-staging'&&activation.results[0].bootstrap_sha===sha(row.values)),'BACKUP_TARGET_OCCUPIED');
  check((await db.prepare('SELECT ('+empty+') AS ok').first())?.ok===1,'BACKUP_TARGET_OCCUPIED');
  const objects=await inventory(bucket);
  check(!objects.size||!!target,'BACKUP_TARGET_OCCUPIED');
  const fence='id=1 AND revision=0 AND "values"=? AND EXISTS (SELECT 1 FROM process_owner_bootstrap WHERE id=1 AND project_id=? AND target=? AND manifest_sha=? AND owner_id=? AND program_commit=? AND attempt_id=?)';
  return {id,target,objects,owner,row,setup,fence,params:[row.values,site.project,setup.target,digest,owner.id,program,setup.attempt_id]};
}
function validAccounts(raw,owner){
  const users=JSON.parse(raw),seen=new Set();let found=false;
  check(Array.isArray(users)&&users.length>0,'BACKUP_ACCOUNTS');
  const restored=users.map(u=>{
    check(u&&typeof u.id==='string'&&u.id.length>0&&u.id.length<=80&&u.id===u.id.trim().toLowerCase()&&!seen.has(u.id)&&typeof u.role==='string','BACKUP_ACCOUNTS');
    seen.add(u.id);
    if(u.id===owner.id){check(u.role==='admin'&&u.enabled!==false&&!u.disabled&&!u.deletedAt&&u.authMode!=='demo','BACKUP_OWNER_CONFLICT');found=true;return owner;}
    check(passwordCredentialState(u)==='missing'&&!Object.hasOwn(u,'authEpoch'),'BACKUP_IMPORTED_CREDENTIAL');
    return u.disabled===true?{...u,enabled:false}:u;
  });
  check(found,'BACKUP_OWNER_CONFLICT');return JSON.stringify(restored);
}
export function restoreAccounts(m,owner){
  const documents={...m.documents},stored=JSON.parse(m.tables.shared_state[0].values);
  function checkPolicy(state){
    if(state.processAccessControl)check(JSON.parse(state.processAccessControl).primaryAdminId===owner.id,'BACKUP_OWNER_CONFLICT');
    const expected=effectiveAccess(owner,{}),actual=effectiveAccess(owner,state);
    check(actual.enabled&&actual.primary&&expected.permissions.every(p=>actual.permissions.includes(p)),'BACKUP_OWNER_CONFLICT');
  }
  const replace=text=>{
    const state=JSON.parse(text);
    check(!state.__processR2&&!state.__processRecords&&!state.__processChunks,'BACKUP_ACCOUNT_LAYOUT');
    state.platformUsers=validAccounts(state.platformUsers,owner);
    checkPolicy(state);
    return JSON.stringify(state);
  };
  function put(prefix,text){const digest=sha(text),key=prefix+'/'+digest+'.json';documents[key]=text;return {key,sha256:digest};}
  let values;
  if(stored.__processRecords){
    const refs=stored.__processRecords.values,raw=documents[refs.platformUsers?.key];
    check(raw&&(stored.platformUsers===undefined||raw===stored.platformUsers),'BACKUP_ACCOUNT_LAYOUT');
    const policy={};
    for(const name of ['processAccessControl','processCustomRoles','processRoleTemplateOverrides']){
      if(refs[name])policy[name]=documents[refs[name].key];
      if(stored[name]!==undefined)check(stored[name]===policy[name],'BACKUP_ACCOUNT_LAYOUT');
    }
    checkPolicy(policy);
    stored.platformUsers=validAccounts(raw,owner);refs.platformUsers=put('state-records/v1',stored.platformUsers);values=JSON.stringify(stored);
  }else if(stored.__processR2){
    const raw=documents[stored.__processR2.key],original=JSON.parse(raw);
    check(stored.platformUsers===undefined||original.platformUsers===stored.platformUsers,'BACKUP_ACCOUNT_LAYOUT');
    const text=replace(raw);stored.__processR2=put('snapshots',text);stored.platformUsers=JSON.parse(text).platformUsers;values=JSON.stringify(stored);
  }else values=replace(JSON.stringify(stored));
  return {values,documents};
}
export async function restoreFresh({db,bucket,target,manifest,prepared,sessionFence,reauthorize}){
  const {values,documents}=restoreAccounts(manifest,target.owner);
  const allowed=new Set([...Object.keys(documents),...manifest.media.map(m=>m.key),...(manifest.frames||[]).map(f=>f.key)]);
  for(const key of target.objects.keys())check(allowed.has(key),'BACKUP_TARGET_OCCUPIED');
  const inSession=async()=>{await reauthorize();const s=await sessionFence();check(s,'BACKUP_OWNER_CHANGED');return s;};
  if(!target.target){
    const s=await inSession();
    await checkedBatch(db,[
      db.prepare('INSERT INTO process_snapshot_target (id,target,transfer_id) SELECT 1,?,? WHERE EXISTS(SELECT 1 FROM shared_state WHERE '+target.fence+') AND '+empty+' AND '+s.predicate).bind(target.setup.target,target.id,...target.params,...s.params),
      db.prepare(assertChanged),
      db.prepare("INSERT INTO process_snapshot_activations VALUES (?,'desktop-staging',1,0,0,0,?)").bind(target.id,sha(target.row.values))
    ]);
  }
  async function immutable(item,data){
    // Only the admitted, invisible fresh target can stage. A retry can retain
    // identical bytes after lost acknowledgement. Never replace existing bytes.
    await bucket.put(item.key,data,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:item.type},customMetadata:item.customMetadata});
    const obj=await bucket.get(item.key);
    check(obj?.body&&obj.size===data.length&&obj.httpMetadata?.contentType===item.type&&
      sameKeys(obj.customMetadata||{},Object.keys(item.customMetadata))&&Object.entries(item.customMetadata).every(([k,v])=>obj.customMetadata[k]===v)&&
      sha(await readBoundedBody(obj.body,data.length))===sha(data),'BACKUP_TARGET_OBJECT_CONFLICT');
  }
  await prepared.consume(immutable);
  for(const [key,text] of Object.entries(documents))await immutable({key,type:'application/json',customMetadata:{}},bytes(text));
  const actual=await inventory(bucket);check(actual.size===allowed.size&&[...allowed].every(k=>actual.has(k)),'BACKUP_TARGET_OCCUPIED');
  const session=await inSession(),batch=[];
  batch.push(db.prepare('UPDATE shared_state SET revision=?, "values"=?,updated_at=? WHERE '+target.fence+' AND '+empty+' AND '+session.predicate+
    " AND EXISTS(SELECT 1 FROM process_snapshot_activations a JOIN process_snapshot_target t ON t.transfer_id=a.transfer_id WHERE t.id=1 AND t.target=? AND t.transfer_id=? AND a.phase='desktop-staging' AND a.bootstrap_sha=?)")
    .bind(Math.max(1,manifest.tables.shared_state[0].revision),values,new Date().toISOString(),...target.params,...session.params,target.setup.target,target.id,sha(target.row.values)),db.prepare(assertChanged));
  for(const [table,fields] of Object.entries(columns)){
    if(table==='shared_state')continue;
    for(const row of manifest.tables[table])batch.push(db.prepare('INSERT INTO "'+table+'" ('+fields.map(f=>'"'+f+'"').join(',')+') VALUES ('+fields.map(()=>'?').join(',')+')').bind(...fields.map(f=>row[f])));
  }
  batch.push(db.prepare("UPDATE process_snapshot_activations SET phase='active',version=2 WHERE transfer_id=? AND phase='desktop-staging'").bind(target.id),db.prepare(assertChanged));
  await checkedBatch(db,batch);
  return {restored:true,revision:Math.max(1,manifest.tables.shared_state[0].revision)};
}
