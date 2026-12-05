// Server-internal first enrollment slice. No route, deployment migration or complete-Site exporter.
import {maintenancePath,maintenanceView} from './site-backup-maintenance.mjs';
import {retainedRecords,retainedSlots} from './site-backup-retained.mjs';
import {stageCheckpointRepairs} from './site-backup-checkpoint-repair.mjs';
import {projectBusinessRow} from './site-backup-row-projection.mjs';
import {randomUUID} from 'node:crypto';
import {bytes,check,columns,hex,limits,sameKeys,sha} from './site-backup-format.mjs';
import {attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {validateAssetIndex} from './site-security.mjs';
import {archivePacker} from './site-backup-pack.mjs';
import {deliveryStore} from './site-backup-delivery-store.mjs';
import {backupOwner} from './site-backup-owner.mjs';
import {createGraph} from './site-backup-graph.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';
import {photoTypeMatches} from '../public/process/photo-policy.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const versionedMedia=/^(?:(?:iqc|ipqc-ab|ipqc-c|tooling|routine-equipment|routine-fqc|routine-iqc|mold-inspection|piece-calibration)\/photos|process-authoring\/photos\/[A-Za-z0-9_-]{1,64}|delivery\/media|piece-calibration\/recovery\/v1\/media\/(?:piece-calibration|routine-equipment)\/photos)\/[a-f0-9]{64}$/;
const reportId=id=>typeof id==='string'&&id.startsWith('AE-')&&uuid.test(id.slice(3));
const reportKey=id=>'access-events/v1/exports/'+id+'.zip';
const rowKey=id=>'row/access_event_exports/'+id;
const reportColumns=columns.access_event_exports;
const sequence='COALESCE((SELECT MAX(seq) FROM backup_cut_commit),0)';
const maxPage=32;

function normalizedReport(row){
  check(sameKeys(row,reportColumns)&&reportId(row.id)&&uuid.test(row.operation_id)&&
    typeof row.actor_id==='string'&&row.actor_id.length>0&&row.actor_id.length<=120&&
    hex.test(row.digest)&&hex.test(row.sha256)&&Number.isSafeInteger(row.size)&&row.size>0&&row.size<=limits.object&&
    typeof row.generated_at==='string'&&Number.isFinite(Date.parse(row.generated_at)),'CUT_REPORT');
  const list=(s,n)=>{check(typeof s==='string'&&s.length<=16384,'CUT_REPORT');const a=JSON.parse(s);
    check(Array.isArray(a)&&a.length>0&&a.length<=n&&a.every(v=>typeof v==='string'&&v.length>0&&v.length<=120)&&new Set(a).size===a.length,'CUT_REPORT');return a;};
  check(list(row.ids,256).length===row.count,'CUT_REPORT');
  list(row.modules,128);
  return Object.fromEntries(reportColumns.map(k=>[k,row[k]]));
}

async function verifiedBody(bucket,key,descriptor){
  const obj=await bucket.get(key);
  check(obj&&obj.size===descriptor.size&&obj.size<=limits.object,'CUT_BLOB_MISSING');
  const body=await readBoundedBody(obj.body,descriptor.size);
  check(body.length===descriptor.size&&sha(body)===descriptor.sha256,'CUT_BLOB_HASH');
  return body;
}

// The caller supplies the Site's dedicated PRIVATE R2 version store, never a public
// URL or a source bucket used by the legacy scanner. The sole producer of version
// keys is this component. No delete/GC API until pin-safe collection is implemented.
export function cutCatalog({db,privateBucket,project,program,getAuthority}){
  check(/^appgprj_[a-zA-Z0-9_]+$/.test(project)&&/^[a-f0-9]{40}$/.test(program)&&typeof getAuthority==='function','CUT_BINDING');
  const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
  const blobKey=digest=>'versions/'+project+'/'+digest;
  const siteGuard='EXISTS(SELECT 1 FROM backup_cut_site WHERE singleton=1 AND project=? AND program=?)';
  const references=retainedRecords({stmt,project,program});
  async function site(){
    check((await stmt('SELECT '+siteGuard+' AS ok',project,program).first()).ok===1,'CUT_SITE');
  }
  async function owner(){
    const {actor,boundOwner,accounts}=await getAuthority();
    check(backupOwner(actor,boundOwner,accounts),'CUT_OWNER');
    await site();return actor.id;
  }
  async function store(raw,descriptor){
    check(raw instanceof Uint8Array&&raw.length===descriptor.size&&sha(raw)===descriptor.sha256,'CUT_BLOB_HASH');
    // Reserve before PUT. Even an uncertain upload or losing business CAS
    // remains charged; the partial catalog cannot certify an orphan safe to GC.
    await stmt(`INSERT INTO backup_version_hold(sha,size) SELECT ?,? WHERE
      (SELECT COUNT(*) FROM backup_version_hold)<? AND
      (SELECT COALESCE(SUM(size),0) FROM backup_version_hold)+?<=?
      ON CONFLICT(sha) DO NOTHING`,descriptor.sha256,descriptor.size,limits.objects,descriptor.size,limits.total).run();
    const held=await stmt('SELECT size FROM backup_version_hold WHERE sha=?',descriptor.sha256).first();
    check(held?.size===descriptor.size,'CUT_VERSION_QUOTA');
    const key=blobKey(descriptor.sha256);
    await privateBucket.put(key,raw,{onlyIf:{etagDoesNotMatch:'*'}});
    await verifiedBody(privateBucket,key,descriptor);
  }
  function latest(seq,path){
    return stmt('SELECT seq,descriptor FROM backup_cut_entry WHERE path=? AND seq<=? ORDER BY seq DESC LIMIT 1',path,seq).first();
  }
  async function commit({operation,expectedSequence,entries,statements=[],predicate="1",guardArgs=[],prepare}){
    check(uuid.test(operation)&&Number.isSafeInteger(expectedSequence)&&expectedSequence>=0,'CUT_OPERATION');
    await site();
    const digest=sha(JSON.stringify([project,program,expectedSequence,guardArgs,entries]));
    async function prior(){
      const old=await stmt('SELECT seq,plan_sha FROM backup_cut_commit WHERE operation=?',operation).first();
      check(!old||old.plan_sha===digest,'CUT_REPLAY_CONFLICT');return old?.seq;
    }
    const old=await prior();if(old!==undefined)return old;
    if(prepare)await prepare();
    // A failed predicate (including absent site registration) must roll back the
    // entire batch, even if later statements would otherwise match a business row.
    const pathArgs=entries.map(([path])=>path);
    const conflict='EXISTS(SELECT 1 FROM backup_cut_entry WHERE path IN ('+pathArgs.map(()=>'?').join(',')+') AND seq>?)';
    const gateArgs=[project,program,expectedSequence,...pathArgs,expectedSequence,...guardArgs];
    const insert=stmt('INSERT INTO backup_cut_commit(operation,plan_sha,valid) SELECT ?,?,CASE WHEN '+siteGuard+' AND '+sequence+'>=? AND NOT '+conflict+' AND ('+predicate+') THEN 1 ELSE 0 END',operation,digest,...gateArgs);
    const paths=entries.map(([path])=>stmt('INSERT INTO backup_cut_path(born,path) SELECT seq,? FROM backup_cut_commit WHERE operation=? ON CONFLICT(path) DO NOTHING',path,operation));
    const changes=entries.map(([path,d])=>stmt('INSERT INTO backup_cut_entry(path,seq,descriptor) SELECT ?,seq,? FROM backup_cut_commit WHERE operation=?',path,d===null?null:JSON.stringify(d),operation));
    try{
      const result=await db.batch([insert,...statements,...paths,...changes]);
      return result[0].meta.last_row_id;
    }catch(error){
      const accepted=await prior();if(accepted!==undefined)return accepted;
      if((await stmt('SELECT '+conflict+' AS conflicted',...pathArgs,expectedSequence).first()).conflicted)throw Error('CUT_WRITE_CONFLICT');
      throw error;
    }
  }
  // Only a trusted business writer supplies its original CAS statement. Capture
  // the exact stored after-image in that same D1 batch. Immutable private
  // bodies can be prepared early but gain reachability only at publication.
  async function projectMutation({table,row,statement,readSource,dependencies=[],checkpointMedia},operation,expectedSequence,maintenance){
    check(['shared_state','state_backups','access_events','web_feedback_store'].includes(table)&&sameKeys(row,columns[table]),'CUT_ROW_LAYOUT');
    const fields=columns[table];
    check(fields.every(key=>row[key]===null||typeof row[key]==='string'||Number.isSafeInteger(row[key]))&&
      (['shared_state','web_feedback_store'].includes(table)?row.id===1:typeof row.id==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(row.id)),'CUT_ROW_LAYOUT');
    check(bytes(JSON.stringify(row)).length<=128*1024,'CUT_ROW_LIMIT');
    if(table==='shared_state'||table==='state_backups'){
      const values=JSON.parse(row.values);
      check(values&&typeof values==='object'&&!Array.isArray(values),'CUT_ROW_LAYOUT');
    }
    check(Array.isArray(dependencies)&&dependencies.length<=24&&dependencies.every(p=>versionedMedia.test(p)),'CUT_ROW_DEPENDENCIES');
    const repairs=checkpointMedia?await stageCheckpointRepairs({media:checkpointMedia,readArchive:readSource,
      lookup:key=>latest(expectedSequence,key),readVersion:d=>verifiedBody(privateBucket,blobKey(d.sha256),d)}):null;
    const manifest=table==='shared_state'&&JSON.parse(row.values).__processRecords;
    let retained;
    if(manifest&&retainedSlots(manifest).length){
      const before=await stmt('SELECT revision,"values" FROM shared_state WHERE id=1').first();
      if(before)retained=await references.prepare(before,manifest,expectedSequence,key=>latest(expectedSequence,key));
    }
    const {portable,frames,required}=await projectBusinessRow({table,row,readSource,retained,canResolve:key=>versionedMedia.test(key)||maintenancePath(key),dependencies:[...dependencies,...(repairs?.paths||[]),...(maintenance?.paths||[])]});
    const deps=[...new Set([...required,...(repairs?.paths||[]),...(maintenance?.paths||[])])];
    for(const [key,frame] of maintenance?.staged??[])frames.set(key,frame);
    for(const [key,f] of repairs?.prepared||[])frames.set(key,f);
    check(deps.length<=24,'CUT_ROW_DEPENDENCIES');
    for(const key of deps)check(frames.has(key)||(await latest(expectedSequence,key))?.descriptor,'CUT_ROW_MEDIA');
    const matches=fields.map(key=>'"'+key+'" IS ?').join(' AND ');
    // A zero-row business CAS is distinct from a successful write producing an
    // unexpected row. Preserve that distinction when rolling back the batch.
    const actual='EXISTS(SELECT 1 FROM '+table+' WHERE '+matches+')';
    const args=[...fields.map(key=>row[key]),operation];
    const witness=stmt('UPDATE backup_cut_commit SET no_match=(changes()=0),valid=CASE WHEN changes()=0 OR (changes()=1 AND '+actual+') THEN 1 ELSE 0 END WHERE operation=?',...args);
    const finalWitness=stmt('UPDATE backup_cut_commit SET valid='+actual+' WHERE operation=?',...args);
    const gap=retained&&[...retained.saved.values()].includes(null);
    return {path:'row/'+table+'/'+row.id,portable:gap?null:portable,frames,deps,statements:[...(retained?.statements(operation)??[]),statement,witness],finalWitness};
  }
  async function writeProjectedRows(mutations,maintenance){
    check(Array.isArray(mutations)&&mutations.length>=1&&mutations.length<=3,'CUT_ROW_BATCH');
    const operation=randomUUID(),expectedSequence=maintenance?.sequence??(await stmt('SELECT '+sequence+' AS seq').first()).seq;
    const entries=new Map(),bodies=new Map(),dependencies=new Set(),statements=[],finalWitnesses=[];
    // At most three bounded closures. Keep the final D1 batch/parameter list
    // bounded even if the three rows refer to disjoint document sets.
    for(const mutation of mutations){
      const part=await projectMutation(mutation,operation,expectedSequence,maintenance);
      check(!entries.has(part.path),'CUT_ROW_BATCH_DUPLICATE');
      entries.set(part.path,part.portable);
      for(const [key,frame] of part.frames){
        const old=bodies.get(key);
        check(!old||JSON.stringify(old.descriptor)===JSON.stringify(frame.descriptor),'CUT_ROW_BATCH_CONFLICT');
        entries.set(key,frame.descriptor);bodies.set(key,frame);
      }
      for(const key of part.deps)dependencies.add(key);
      statements.push(...part.statements);
      if(mutations.length>1||maintenance)finalWitnesses.push(part.finalWitness);
    }
    if(maintenance?.localReceipt){
      const r=maintenance.localReceipt;
      statements.push(stmt('INSERT OR REPLACE INTO backup_cut_local_import(id,seq,package_sha,previous_base,next_base,domain_sha,revision) SELECT 1,seq,?,?,?,?,? FROM backup_cut_commit WHERE operation=?',r.packageSha,r.previousBase,r.nextBase,r.domainSha,mutations[0].row.revision,operation));
      statements.push(stmt('UPDATE backup_cut_commit SET valid=(changes()=1 AND EXISTS(SELECT 1 FROM backup_cut_local_import a WHERE a.id=1 AND a.seq=backup_cut_commit.seq AND a.package_sha=? AND a.previous_base=? AND a.next_base=? AND a.domain_sha=? AND a.revision=?)) WHERE operation=?',r.packageSha,r.previousBase,r.nextBase,r.domainSha,mutations[0].row.revision,operation));
    }
    const deps=[...dependencies];
    check(entries.size<=35&&deps.length<=24,'CUT_ROW_BATCH_LIMIT');
    const predicate=deps.length?'NOT EXISTS(SELECT 1 FROM backup_cut_entry WHERE seq>? AND path IN ('+deps.map(()=>'?').join(',')+'))':'1';
    try{
      return await commit({operation,expectedSequence,predicate,guardArgs:deps.length?[expectedSequence,...deps]:[],entries:[...entries],statements:[...statements,...finalWitnesses],
        prepare:async()=>{for(const {raw,descriptor} of bodies.values())await store(raw,descriptor);}});
    }catch(error){
      if([error?.message,error?.cause?.message].some(message=>message?.includes('CHECK constraint failed: backup_cut_matched')))throw Error('CUT_ROW_NO_MATCH');
      throw error;
    }
  }
  async function beginMaintenance(kind,sourceDb=db){
    check(sourceDb===db,'CUT_MAINTENANCE_DB');
    await site();const seq=(await stmt('SELECT '+sequence+' AS seq').first()).seq;
    return maintenanceView({kind,sequence:seq,lookup:path=>latest(seq,path),
      readVersion:d=>verifiedBody(privateBucket,blobKey(d.sha256),d),
      originalAt:(path,before)=>stmt('SELECT seq,descriptor FROM backup_cut_entry WHERE path=? AND seq<? AND descriptor IS NOT NULL ORDER BY seq DESC LIMIT 1',path,before).first(),
      publish:(mutation,prepared)=>writeProjectedRows([mutation],prepared)});
  }
  const writeProjectedRow=mutation=>writeProjectedRows([mutation]);
  // A deferred-GET projection may generate several images before its final
  // cache write. Publish new bytes together and fence already observed media.
  async function deliveryImages({expectedSequence,images,observed}){
    check(images instanceof Map&&images.size>0&&observed instanceof Set&&observed.size<=24,'CUT_DELIVERY_COUNT');
    const entries=[],prepared=[];
    let total=0;
    for(const path of observed){
      check(/^delivery\/media\/[a-f0-9]{64}$/.test(path),'CUT_DELIVERY_PATH');
      const prior=await latest(expectedSequence,path);
      let descriptor=prior?.descriptor?JSON.parse(prior.descriptor):null;
      const frame=images.get(path);
      if(frame){
        const {raw,type}=frame;check(raw instanceof Uint8Array&&raw.length>0,'CUT_DELIVERY_SIZE');
        total+=raw.length;check(total<=1024*1024,'CUT_DELIVERY_SIZE');
        const digest=await verifyAttachment({key:path,size:raw.length,type},raw,{});
        if(descriptor)check(descriptor.sha256===digest&&descriptor.size===raw.length&&descriptor.type===type,'CUT_DELIVERY_HASH');
        else descriptor={sha256:digest,size:raw.length,type,metadata:{}};
        prepared.push({raw,descriptor});
      }
      check(descriptor,'CUT_DELIVERY_MISSING');entries.push([path,descriptor]);
    }
    check(prepared.length===images.size,'CUT_DELIVERY_PATH');
    return commit({operation:randomUUID(),expectedSequence,entries,prepare:async()=>{
      for(const {raw,descriptor} of prepared)await store(raw,descriptor);
    }});
  }
  async function photo({operation,expectedSequence,path,raw,type,metadata={},upload}){
    check(versionedMedia.test(path)&&raw instanceof Uint8Array&&raw.length>0&&raw.length<=limits.object,'CUT_PHOTO');
    const digest=await verifyAttachment({key:path,size:raw.length,type},raw,{});
    let descriptor={sha256:digest,size:raw.length,type,metadata:attachmentMetadata({customMetadata:metadata})};
    if(path.startsWith('ipqc-ab/photos/')){
      const first=await latest(expectedSequence,path);
      if(first?.descriptor){
        const stored=JSON.parse(first.descriptor);
        check(stored.sha256===digest&&stored.size===raw.length&&stored.type===type,'CUT_PHOTO');
        descriptor=stored; // the original conditional PUT owns first-creation provenance
      }
    }
    const entries=[[path,descriptor]],bodies=[[raw,descriptor]];
    if(upload){
      const {actorId,uploadId,receipt}=upload,id=path.split('/').at(-1);
      check(typeof actorId==='string'&&actorId.length>0&&actorId.length<=120,'CUT_UPLOAD_RECEIPT');
      let prefix;
      if(path.startsWith('ipqc-ab/photos/')){
        check(uuid.test(uploadId)&&sameKeys(receipt,['actorId','uploadId','id'])&&receipt.actorId===actorId&&receipt.id===id&&receipt.uploadId===uploadId,'CUT_UPLOAD_RECEIPT');
        prefix='ipqc-ab/photo-uploads/';
      }else{
        check(path.startsWith('routine-fqc/photos/')&&hex.test(uploadId)&&sameKeys(receipt,['scope','inputHash','photoId','contentType','bytes'])&&receipt.scope==='routine-fqc:page'&&receipt.inputHash===uploadId&&receipt.photoId===id&&receipt.contentType===type&&Number.isSafeInteger(receipt.bytes)&&receipt.bytes>0&&receipt.bytes<=25_000_000,'CUT_UPLOAD_RECEIPT');
        prefix='routine-fqc/page-uploads/';
      }
      const receiptBytes=bytes(JSON.stringify(receipt)),d={sha256:sha(receiptBytes),size:receiptBytes.length,type:'application/json',metadata:{}};
      const receiptKey=prefix+encodeURIComponent(actorId)+'/'+uploadId;
      const prior=await latest(expectedSequence,receiptKey);
      check(!prior?.descriptor||JSON.parse(prior.descriptor).sha256===d.sha256,'CUT_REPLAY_CONFLICT');
      entries.push([receiptKey,d]);bodies.push([receiptBytes,d]);
    }
    return commit({operation,expectedSequence,entries,prepare:async()=>{
      for(const [body,description] of bodies)await store(body,description);
    }});
  }
  async function report({operation,expectedSequence,sourceRevision,row,raw}){
    check(Number.isSafeInteger(sourceRevision)&&sourceRevision>=0,'CUT_REVISION');
    row=normalizedReport(row);
    check(raw instanceof Uint8Array&&raw.length===row.size,'CUT_REPORT');
    const path=reportKey(row.id),descriptor={sha256:row.sha256,size:row.size,type:'application/zip',metadata:{}};
    const entries=[[rowKey(row.id),row],[path,descriptor]];
    const graph=createGraph({keys:new Set(),read:()=>{throw Error('CUT_REPORT_REFERENCE');}});
    await verifyAttachment({key:path,...descriptor},raw,{events:[row],visit:graph.visit});
    // The originating report workflow creates a receipt once. Keep its existing
    // unique constraints and never use REPLACE to overwrite an unrelated row.
    const write=stmt('INSERT INTO access_event_exports('+reportColumns.join(',')+') VALUES('+reportColumns.map(()=>'?').join(',')+')',...Object.values(row));
    return commit({operation,expectedSequence,entries,statements:[write],
      predicate:'EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=?) AND (SELECT COUNT(*) FROM access_event_exports)<10000',guardArgs:[sourceRevision],prepare:()=>store(raw,descriptor)});
  }
  // This first adapter accepts a complete, small image-only index. Refuse a
  // larger, differently shaped or executable index before writing any blobs.
  async function imageIndex({operation,expectedSequence,index,images}){
    check(sameKeys(index,['format','assets'])&&Array.isArray(index.assets)&&index.assets.length<=8&&Array.isArray(images)&&images.length===index.assets.length,'CUT_INDEX');
    validateAssetIndex(index);
    const raw=bytes(JSON.stringify(index));
    const path='company-assets/index.json';
    const objects=new Map([[path,{raw,descriptor:{sha256:sha(raw),size:raw.length,type:'application/json',metadata:{}}}]]);
    let total=raw.length;
    for(const [i,asset] of index.assets.entries()){
      const body=images[i];
      check(sameKeys(asset,['path','sha256','key','bytes','permissions','contentType'])&&body instanceof Uint8Array&&body.length===asset.bytes&&body.length<=5_000_000&&photoTypeMatches(body,asset.contentType)&&sha(body)===asset.sha256,'CUT_INDEX_IMAGE');
      total+=body.length;check(total<=8*1024*1024,'CUT_INDEX_SIZE');
      const descriptor={sha256:asset.sha256,size:body.length,type:asset.contentType,metadata:{}};
      objects.set(asset.key,{raw:body,descriptor});
    }
    const entries=Array.from(objects,([key,obj])=>[key,obj.descriptor]);
    return commit({operation,expectedSequence,entries,prepare:async()=>{
      for(const obj of objects.values())await store(obj.raw,obj.descriptor);
    }});
  }
  async function retire({operation,expectedSequence,path}){
    const reportMatch=/^access-events\/v1\/exports\/(AE-[a-f0-9-]+)\.zip$/.exec(path);
    check(versionedMedia.test(path)||(reportMatch&&reportId(reportMatch[1])),'CUT_PATH');
    const entries=[[path,null]],statements=[];
    if(reportMatch){
      const id=reportMatch[1];entries.push([rowKey(id),null]);statements.push(stmt('DELETE FROM access_event_exports WHERE id=?',id));
    }
    return commit({operation,expectedSequence,entries,statements,prepare:async()=>{
      check((await latest(expectedSequence,path))?.descriptor,'CUT_PATH_MISSING');
    }});
  }
  async function active(job,id){
    const pin=await stmt('SELECT cut_id,seq,cut_at FROM backup_cut_pin WHERE job=? AND owner=? AND program=? AND canceled=0 AND expires_at>unixepoch() AND '+siteGuard,job,id,program,project,program).first();
    check(pin,'CUT_NOT_ACTIVE');return pin;
  }
  async function pin(job){
    check(uuid.test(job),'CUT_JOB');const id=await owner();
    await stmt("INSERT INTO backup_cut_pin(job,owner,cut_id,program,seq,cut_at,expires_at) SELECT ?,?,?,?,"+sequence+",strftime('%Y-%m-%dT%H:%M:%fZ','now'),unixepoch()+3600 WHERE "+siteGuard+" AND (SELECT COUNT(*) FROM backup_cut_pin WHERE canceled=0 AND expires_at>unixepoch())<4 AND (SELECT COUNT(*) FROM backup_cut_pin)<10000 ON CONFLICT(job) DO NOTHING",job,id,randomUUID(),program,project,program).run();
    return active(job,await owner());
  }
  async function page(job,after={born:0,path:''}){
    const id=await owner(),cut=await active(job,id);
    await references.readable(cut.seq);
    check(after&&Number.isSafeInteger(after.born)&&after.born>=0&&after.born<=cut.seq&&typeof after.path==='string'&&after.path.length<=512,'CUT_CURSOR');
    // Scan at most one page of first publications, including tombstoned paths.
    // New publications sort beyond the cut. Each lookup uses (path,seq).
    const {results}=await stmt(`SELECT p.born,p.path,(SELECT e.descriptor FROM backup_cut_entry e
      WHERE e.path=p.path AND e.seq<=? ORDER BY e.seq DESC LIMIT 1) AS descriptor
      FROM backup_cut_path p WHERE (p.born,p.path)>(?,?) AND p.born<=?
      ORDER BY p.born,p.path LIMIT ?`,cut.seq,after.born,after.path,cut.seq,maxPage+1).all();
    await active(job,await owner());
    const scanned=results.slice(0,maxPage),last=scanned.at(-1);
    const rows=scanned.filter(r=>r.descriptor!==null).map(r=>({path:r.path,value:JSON.parse(r.descriptor)}));
    return {cut,rows,next:results.length>maxPage?{born:last.born,path:last.path}:null};
  }
  async function progress(job){
    const cut=await active(job,await owner());
    const last=await stmt('SELECT page,next_cursor FROM backup_cut_page WHERE job=? ORDER BY page DESC LIMIT 1',job).first();
    return {cut,pages:last?.page??0,done:!!last&&last.next_cursor===null};
  }
  async function advance(job,number){
    const id=await owner();await active(job,id);
    check(Number.isSafeInteger(number)&&number>=1&&number<=10001,'CUT_PAGE');
    const previous=number===1?{next_cursor:JSON.stringify({born:0,path:''})}:await stmt('SELECT next_cursor FROM backup_cut_page WHERE job=? AND page=?',job,number-1).first();
    check(previous?.next_cursor,'CUT_PAGE_ORDER');
    const result=await page(job,JSON.parse(previous.next_cursor));
    const next=result.next?JSON.stringify(result.next):null,digest=sha(JSON.stringify(result.rows));
    await stmt(`INSERT INTO backup_cut_page(job,page,start_cursor,next_cursor,page_sha)
      SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM backup_cut_pin WHERE job=? AND owner=? AND canceled=0 AND expires_at>unixepoch())
      ON CONFLICT(job,page) DO NOTHING`,job,number,previous.next_cursor,next,digest,job,id).run();
    const recorded=await stmt('SELECT start_cursor,next_cursor,page_sha FROM backup_cut_page WHERE job=? AND page=?',job,number).first();
    check(recorded?.start_cursor===previous.next_cursor&&recorded.next_cursor===next&&recorded.page_sha===digest,'CUT_CHECKPOINT');
    await active(job,await owner());return {...result,page:number};
  }
  async function read(job,path){
    const id=await owner(),cut=await active(job,id);
    check(!path.startsWith('row/'),'CUT_NOT_BLOB');
    const row=await latest(cut.seq,path);check(row?.descriptor,'CUT_PATH_MISSING');
    const descriptor=JSON.parse(row.descriptor);
    const raw=await verifiedBody(privateBucket,blobKey(descriptor.sha256),descriptor);
    await active(job,await owner());return raw;
  }
  async function ready(job){
    const cut=await active(job,await owner());
    await references.readable(cut.seq);
    const r=await stmt('SELECT manifest_sha,file_sha,size,parts FROM backup_cut_ready WHERE job=?',job).first();
    check(r&&hex.test(r.manifest_sha)&&hex.test(r.file_sha),'CUT_NOT_READY');
    const parts=JSON.parse(r.parts);
    check(Array.isArray(parts)&&parts.length>0&&parts.length<=512&&parts.every(p=>sameKeys(p,['sha','bytes'])&&hex.test(p.sha)&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=4*1024*1024)&&parts.reduce((n,p)=>n+p.bytes,0)===r.size,'CUT_READY_RECEIPT');
    await active(job,await owner());
    return {protocol:'process-backup-ready/1',job,cutId:cut.cut_id,cutAt:cut.cut_at,manifestSha:r.manifest_sha,fileSha:r.file_sha,bytes:r.size,parts};
  }
  async function part(job,index){
    const info=await ready(job);
    check(Number.isSafeInteger(index)&&index>=0&&index<info.parts.length,'CUT_PART');
    const d=info.parts[index],key='deliveries/'+project+'/'+job+'/'+d.sha;
    const raw=await verifiedBody(privateBucket,key,{size:d.bytes,sha256:d.sha});
    await active(job,await owner());
    return new Response(raw,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(raw.length),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Backup-Cut':info.cutId,'X-Backup-Manifest':info.manifestSha}});
  }
  async function cancel(job){
    const id=await owner();
    const result=await stmt('UPDATE backup_cut_pin SET canceled=1 WHERE job=? AND owner=? AND '+siteGuard,job,id,project,program).run();
    check(result.meta.changes===1,'CUT_NOT_ACTIVE');
  }
  const delivery=deliveryStore({db,privateBucket,project,program,owner});
  const pack=archivePacker({db,privateBucket,project,program,active:async job=>active(job,await owner()),verifyManifest:references.verifyManifest,delivery});
  return {photo,report,imageIndex,deliveryImages,beginMaintenance,writeProjectedRow,writeProjectedRows:mutations=>writeProjectedRows(mutations),retire,pin,page,progress,advance,read,ready,part,cancel,delivery,pack};
}
