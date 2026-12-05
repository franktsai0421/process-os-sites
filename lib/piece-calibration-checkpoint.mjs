// A Reset receipt is committed in the same D1 CAS as its business changes.
// Stage immutable, content-verified evidence first. Only its digest enters the ledger.
import {createHash} from 'node:crypto';
import {calibrationMetadata} from './piece-calibration-metadata.mjs';
import {boundedCheckpointJson,checkpointJsonHash} from './piece-calibration-checkpoint-json.mjs';
import {stateFor} from './piece-calibration.mjs';

const prefix='piece-calibration/recovery/v1/';
const hashId=/^[a-f0-9]{64}$/;
const imageType=/^image\/(png|jpeg|webp|gif)$/;
const maxManifest=4_000_000, maxImage=5_000_000, maxTotal=40_000_000, maxPhotos=128;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=()=>{throw Error('RESET_CHECKPOINT_UNVERIFIED');};
const requireValue=ok=>{if(!ok)fail();};
const digest=value=>createHash('sha256').update(value).digest('hex');
const field=(object,key)=>Object.hasOwn(object,key)?{value:object[key]}:{};
function restoreField(object,key,saved){
 if(Object.hasOwn(saved,'value'))object[key]=structuredClone(saved.value);else delete object[key];
}
function removed(before,after){
 const ids=new Set(after.map(row=>row.id));
 requireValue(new Set(before.map(row=>row.id)).size===before.length);
 const result=[];before.forEach((row,index)=>{if(!ids.has(row.id))result.push([index,row]);});
 return result;
}
function putBack(after,removedRows){
 const rows=after.slice();
 for(const [index,row] of removedRows){requireValue(Number.isSafeInteger(index)&&index>=0&&index<=rows.length);rows.splice(index,0,row);}
 return rows;
}
function calibrationDates(master,ids){
 const map=master.calibrationApprovedDates||{};
 return {present:Object.hasOwn(master,'calibrationApprovedDates'),pieces:ids.map(id=>[id,field(map,id)])};
}
function restoreDates(master,projection){
 const map={...master.calibrationApprovedDates};
 for(const [id,previous] of projection.pieces)restoreField(map,id,previous);
 if(projection.present||Object.keys(map).length)master.calibrationApprovedDates=map;
 else delete master.calibrationApprovedDates;
}
function dependencies(master,ledger,ids,today){
 const requested=new Map(ids.map(id=>[id,new Set([master.activeVersionId])]));
 for(const plan of ledger.plans)for(const piece of plan.pieces){
  if(requested.has(piece.id)&&piece.baseline)requested.get(piece.id).add(piece.baseline.version);
 }
 const records=[];
 for(const [id,versions] of requested)for(const versionId of versions){
  const matches=master.versions.filter(v=>v.id===versionId&&['approved','superseded'].includes(v.status));
  const rows=matches.length===1&&matches[0].equipment?.filter(row=>row.id===id);
  requireValue(rows?.length===1);
  const row=rows[0];
  records.push({id,versionId,calibratedAt:field(row,'calibratedAt'),expiresAt:field(row,'expiresAt'),photo:row.photoId||null,
   ...(versionId===master.activeVersionId?{facts:stateFor(ledger,row,today)}:{})});
 }
 return records;
}
async function postLedgerHash(ledger){
 // The concurrent retry's event time does not change the business projection.
 // Keep the committed time in the audit and in the reconstructed receipt.
 const last=ledger.audit.at(-1);
 const {at,...event}=last;
 return checkpointJsonHash({...ledger,audit:[...ledger.audit.slice(0,-1),event]});
}
function matches(object,pin){
 return object&&object.size===pin.size&&object.httpMetadata?.contentType===pin.mime&&
  (pin.etag===undefined||object.etag===pin.etag)&&(pin.version===undefined||object.version===pin.version);
}
async function readVerified(bucket,key,pin,id,output){
 const options=pin.etag?{onlyIf:{etagMatches:pin.etag}}:undefined;
 const object=await bucket.get(key,options);
 if(!object?.body||!matches(object,pin)){
  if(object?.body)void object.body.cancel().catch(()=>{});
  fail();
 }
 const hash=createHash('sha256'),reader=object.body.getReader();let used=0,timedOut=false;
 // Cancel closes the stream and resolves pending reads even if the provider's
 // cleanup promise never completes. A stalled body cannot authorize a Reset.
 const timer=setTimeout(()=>{timedOut=true;void reader.cancel().catch(()=>{});},30_000);
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   requireValue(value instanceof Uint8Array&&used+value.length<=pin.size);
   if(output)output.set(value,used);
   hash.update(value);used+=value.length;
  }
  requireValue(!timedOut&&used===pin.size&&hash.digest('hex')===id);
 }catch(error){void reader.cancel().catch(()=>{});throw error;}
 finally{clearTimeout(timer);reader.releaseLock();}
}
async function putIfAbsent(bucket,key,data,mime,beforePut){
 if(await bucket.head(key))return;
 await beforePut?.();
 await bucket.put(key,data,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:mime}});
}
export function checkpointPhotoKeys(delta,support){
 const keys=new Set();
 const photo=(kind,id)=>{requireValue(hashId.test(id));keys.add(kind+'/photos/'+id);requireValue(keys.size<=maxPhotos);};
 const result=r=>{requireValue(Array.isArray(r.photos));for(const id of r.photos)photo('piece-calibration',id);};
 for(const [,doc] of delta.docs)for(const r of doc.rows)result(r);
 for(const [,entry] of delta.retired)for(const h of entry.history||[])if(h.result)result(h.result);
 for(const row of support){
  if(row.photo)photo('routine-equipment',row.photo);
  for(const h of row.facts?.history||[])if(h.result)result(h.result);
 }
 requireValue(keys.size<=maxPhotos);return [...keys].sort();
}
const storageKey=(key)=>prefix+'media/'+key;
const mediaKey=key=>/^(?:piece-calibration|routine-equipment)\/photos\/[a-f0-9]{64}$/.test(key);
const mediaContent=item=>({size:item.size,mime:item.mime});
function checkPhoto(item){
 requireValue(mediaKey(item.key)&&imageType.test(item.mime)&&Number.isSafeInteger(item.size)&&item.size>0&&item.size<=maxImage);
}
async function inspectPhotos(bucket,keys){
 const media=[];let total=0;
 const inspect=async key=>{
  const head=await bucket.head(key);
  requireValue(head&&typeof head.etag==='string'&&head.etag&&typeof head.version==='string'&&head.version);
  const item={key,size:head.size,mime:head.httpMetadata?.contentType,etag:head.etag,version:head.version};
  checkPhoto(item);
  const existing=await bucket.head(storageKey(key));requireValue(!existing||matches(existing,mediaContent(item)));
  return item;
 };
 for await(const item of calibrationMetadata(keys,inspect)){
  total+=item.size;requireValue(total<=maxTotal);media.push(item);
 }
 return media;
}
async function confirmSourceMetadata(bucket,media){
 for await(const ok of calibrationMetadata(media,async item=>matches(await bucket.head(item.key),item)))requireValue(ok);
}
async function verifyMedia(bucket,media){
 let total=0;requireValue(Array.isArray(media)&&media.length<=maxPhotos);
 for(const item of media){
  checkPhoto(item);total+=item.size;requireValue(total<=maxTotal);
  await readVerified(bucket,storageKey(item.key),mediaContent(item),item.key.split('/').pop());
 }
}
async function copySources(bucket,media,beforePut){
 const scratch=new Uint8Array(Math.max(0,...media.map(item=>item.size)));
 for(const item of media){
  const id=item.key.split('/').pop(),data=scratch.subarray(0,item.size);
  await readVerified(bucket,item.key,item,id,data);
  await putIfAbsent(bucket,storageKey(item.key),data,item.mime,beforePut);
 }
}
export async function planResetCheckpoint({bucket,before,after,master,nextMaster,preview,today},metadataBucket=()=>bucket){
 const audit=after.audit.at(-1);
 requireValue(audit?.action==='calibration-reset'&&audit.baseRevision===preview.revision);
 const ids=preview.pieces.map(p=>p.id);
 const delta=Object.fromEntries(['plans','docs','retired'].map(key=>[key,removed(before[key],after[key])]));
 // Reset keeps the last 99 earlier audits and appends its own. Only the evicted prefix is lost.
 delta.evictedAudit=before.audit.slice(0,Math.max(0,before.audit.length-99));
 delta.revoked=field(before,'revokedPhotos');
 const support=dependencies(master,before,ids,today);
 const keys=checkpointPhotoKeys(delta,support);
 const media=await inspectPhotos(await metadataBucket(keys),keys);
 const point={schema:1,intent:audit.intentDigest,revision:preview.revision,today,ids,delta,support,media,
   beforeHash:checkpointJsonHash(before),afterHash:await postLedgerHash(after),
   postSupport:dependencies(nextMaster,after,ids,today),previousDates:calibrationDates(master,ids),postDates:calibrationDates(nextMaster,ids),previousIndex:field(master,'calibrationUnavailable'),postIndex:field(nextMaster,'calibrationUnavailable')};
 const data=boundedCheckpointJson(point,maxManifest),id=digest(data);
 const manifest=prefix+id+'.json',pin={size:data.length,mime:'application/json'};
 return {point,data,id,manifest,pin,media};
}
export async function prepareResetCheckpoint(input){
 const {bucket,after,nextMaster,beforeArchiveWrite=async()=>{}}=input;
 const {data,id,manifest,pin,media}=await planResetCheckpoint(input);
 const existing=await bucket.head(manifest);requireValue(!existing||matches(existing,pin));
 if(existing)await readVerified(bucket,manifest,pin,id);
 // Once per attempt, after verification and immediately before creating its first archive object.
 let checked=false;
 const beforePut=async()=>{if(!checked){await beforeArchiveWrite?.();checked=true;}};
 await copySources(bucket,media,beforePut);
 await putIfAbsent(bucket,manifest,data,pin.mime,beforePut);
 // Read the persisted inverse and all archived photos before authorizing business writes.
 await recoverResetCheckpoint({bucket,id,ledger:after,master:nextMaster,staging:true});
 const confirmSources=()=>confirmSourceMetadata(bucket,media);
 await confirmSources();
 return {id,confirmSources};
}
export async function stageResetCheckpoint(input){
 return (await prepareResetCheckpoint(input)).id;
}
// Verify only archived bytes. Neither the catalog nor original media is written.
export async function verifyResetArchiveMedia(bucket,point){
 requireValue(equal(checkpointPhotoKeys(point.delta,point.support),point.media.map(row=>row.key)));
 await verifyMedia(bucket,point.media);
}
// Verify both ledger hashes from the immutable inverse without reading or restoring media.
export async function verifiedResetPredecessor(point,ledger,id,staging=false){
 const audit={...ledger.audit.at(-1)},after={...ledger,audit:[...ledger.audit.slice(0,-1),audit]};
 requireValue(audit?.action==='calibration-reset'&&audit.intentDigest===point.intent&&audit.baseRevision===point.revision&&(staging?!Object.hasOwn(audit,'checkpoint'):audit.checkpoint===id));
 delete audit.checkpoint;
 requireValue(await postLedgerHash(after)===point.afterHash);
 const {delta}=point;
 const restored={...after};
 for(const key of ['plans','docs','retired'])restored[key]=putBack(after[key],delta[key]);
 restored.audit=[...delta.evictedAudit,...after.audit.slice(0,-1)];
 restoreField(restored,'revokedPhotos',delta.revoked);
 requireValue(checkpointJsonHash(restored)===point.beforeHash);
 return restored;
}
// Internal rehearsal/maintenance primitive, with no HTTP recovery entry. Caller must CAS its latest D1 revision.
export async function readRecoveryManifest(bucket,id){
 requireValue(hashId.test(id));
 const key=prefix+id+'.json',meta=await bucket.head(key);
 requireValue(meta&&Number.isSafeInteger(meta.size)&&meta.size>0&&meta.size<=maxManifest);
 const raw=new Uint8Array(meta.size);
 await readVerified(bucket,key,{size:meta.size,mime:'application/json',etag:meta.etag,version:meta.version},id,raw);
 const point=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
 requireValue(point.schema===1);
 return point;
}
export async function recoverResetCheckpoint({bucket,id,ledger,master,staging=false,retirementAllowed}){
 const point=await readRecoveryManifest(bucket,id);
 const {restored,changedMaster}=await resetPredecessor(point,ledger,master,id,staging);
 await verifyResetArchiveMedia(bucket,point);
 if(!staging){
  for(const [,piece] of point.delta.retired){
   requireValue(typeof retirementAllowed==='function'&&await retirementAllowed(piece.id)===true);
  }
  await rehydrateMissingCheckpointPhotos(bucket,point.media);
  restored.audit=[...restored.audit,{...ledger.audit.at(-1)},{action:'calibration-reset-recovered',intentDigest:point.intent,checkpoint:id}];
 }
 return {ledger:restored,master:changedMaster};
}
export async function resetPredecessor(point,ledger,master,id,staging){
 const restored=await verifiedResetPredecessor(point,ledger,id,staging);
 requireValue(equal(field(master,'calibrationUnavailable'),point.postIndex));
 requireValue(equal(calibrationDates(master,point.ids),point.postDates));
 requireValue(equal(dependencies(master,ledger,point.ids,point.today),point.postSupport));
 const {delta}=point;
 const changedMaster={...master};
 restoreField(changedMaster,'calibrationUnavailable',point.previousIndex);
 restoreDates(changedMaster,point.previousDates);
 requireValue(equal(dependencies(changedMaster,restored,point.ids,point.today),point.support));
 return {restored,changedMaster};
}

// Called only after the checkpoint and retirement policy checks above.
export async function rehydrateMissingCheckpointPhotos(bucket,media){
  // Missing originals may be rehydrated; never overwrite different/newer bytes or metadata.
  const scratch=new Uint8Array(Math.max(0,...media.map(item=>item.size)));
  for(const item of media){
   const pin=mediaContent(item),hash=item.key.split('/').pop();
   if(!await bucket.head(item.key)){
    const data=scratch.subarray(0,item.size);
    await readVerified(bucket,storageKey(item.key),pin,hash,data);
    await putIfAbsent(bucket,item.key,data,item.mime);
   }
   await readVerified(bucket,item.key,pin,hash);
  }
}
