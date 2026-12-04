import {decodeChunkedValues} from './state-chunks';
import {checkpointPhotoKeys} from './piece-calibration-checkpoint.mjs';
import {validateAssetIndex} from './site-security.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';
import {captureTables,format,schema,sha,check,bytes,decode,archivePrefix,end,limits} from './site-backup-format.mjs';
import {createGraph,storageOnly} from './site-backup-graph.mjs';
import {checkAssetIndex,attachmentMetadata,isMediaKey,jsonResource,verifyAttachment} from './site-backup-attachments.mjs';

export async function inventory(bucket){
  const items=new Map(),cursors=new Set();let cursor;
  do{
    const page=await bucket.list({cursor,limit:1000,include:['httpMetadata','customMetadata']});
    for(const p of page.objects){
      check(typeof p.key==='string'&&p.key.length<=512&&!items.has(p.key)&&Number.isSafeInteger(p.size)&&p.size>=0&&p.etag,'BACKUP_INVENTORY');
      items.set(p.key,{key:p.key,size:p.size,etag:p.etag,type:p.httpMetadata?.contentType?.split(';')[0]||'',customMetadata:p.customMetadata||{}});
    }
    check(items.size<=110000,'BACKUP_INVENTORY_CAPACITY');if(!page.truncated)break;
    check(page.cursor&&!cursors.has(page.cursor),'BACKUP_INVENTORY');cursor=page.cursor;cursors.add(cursor);
  }while(cursor);
  return items;
}
const fence=(tables,pins)=>sha(JSON.stringify([tables,[...pins.values()].sort((a,b)=>a.key<b.key?-1:1)]));
function feedbackRoots(tables,requireKey){
  const feedback=tables.web_feedback_store.length?JSON.parse(tables.web_feedback_store[0].payload):{issues:[],attachments:[],handoffs:[],batches:[]};
  check(['issues','attachments','handoffs','batches'].every(k=>Array.isArray(feedback[k])),'BACKUP_FEEDBACK');
  const ids=new Set(feedback.attachments.map(a=>a.id));
  for(const row of feedback.issues)for(const id of row.attachments||[])check(ids.has(id),'BACKUP_ATTACHMENT_RELATION');
  for(const row of feedback.attachments)requireKey('web-feedback/v1/'+row.id);
  for(const row of feedback.handoffs)requireKey('web-feedback/v1/'+row.id+'.zip');
  for(const row of tables.access_event_exports)requireKey('access-events/v1/exports/'+row.id+'.zip');
  return feedback;
}
// Both export and import traverse the same roots: current state, every retained
// historical row, immutable records including allocations/legacy sources, plus
// the independently addressed asset index, upload receipts and attachments.
export async function planGraph(tables,pins,read){
  const keys=new Set(pins.keys());
  const graph=createGraph({read,keys,decodeChunks:async stored=>{
    const bucket={get:async key=>({text:async()=>decode(await read(key))})};
    const {values}=await decodeChunkedValues(bucket,stored);
    return values;
  }});
  for(const row of [...tables.shared_state,...tables.state_backups]){
    let values;try{values=JSON.parse(row.values);}catch{throw Error('BACKUP_STATE_LAYOUT');}
    check(values&&typeof values==='object'&&!Array.isArray(values),'BACKUP_STATE_LAYOUT');
  }
  const cleaned=await graph.visit(tables);
  const feedback=feedbackRoots(cleaned,graph.requireKey);
  const otherDocuments=new Map();
  for(const [key,pin] of pins){
    if(storageOnly.test(key))continue;
    if(jsonResource.test(key)){
      check(pin.type==='application/json','BACKUP_UNSUPPORTED_CONTAINER');
      const raw=decode(await read(key)),data=JSON.parse(raw);
      if(key==='company-assets/index.json'){
        checkAssetIndex(data,validateAssetIndex);
        for(const a of data.assets){const pin=pins.get(a.key);check(pin&&pin.type===a.contentType&&pin.size===a.bytes&&pin.customMetadata?.sha256===a.sha256,'BACKUP_ASSET_INDEX');}
      }
      if(key.startsWith('routine-fqc/page-uploads/'))graph.requireKey('routine-fqc/photos/'+data.photoId);
      if(key.startsWith('ipqc-ab/photo-uploads/'))graph.requireKey('ipqc-ab/photos/'+data.id);
      let view=data;
      const checkpoint=key.startsWith('piece-calibration/recovery/');
      if(checkpoint){
        check(key.endsWith(sha(raw)+'.json')&&data.schema===1&&Array.isArray(data.media),'BACKUP_SOURCE_HASH');
        check(JSON.stringify(checkpointPhotoKeys(data.delta,data.support))===JSON.stringify(data.media.map(m=>m.key)),'BACKUP_CHECKPOINT_MEDIA');
        // A reset can retire the originals. The checkpoint reader uses its
        // independently pinned media copies for validation and restoration.
        view={...data,media:data.media.map(m=>{
          const archiveKey='piece-calibration/recovery/v1/media/'+m.key,pin=pins.get(archiveKey);
          check(pin&&pin.type===m.mime&&pin.size===m.size,'BACKUP_CHECKPOINT_MEDIA');
          return {...m,key:archiveKey};
        })};
      }
      const safe=await graph.visit(view),unchanged=JSON.stringify(safe)===JSON.stringify(view);
      check(!checkpoint||unchanged,'BACKUP_UNSAFE_ATTACHMENT');
      const text=unchanged?raw:JSON.stringify(safe);
      otherDocuments.set(key,text);
    }else{
      check(isMediaKey(key),'BACKUP_UNSUPPORTED_CONTAINER');
      // Retain all recognized non-private media, including historical objects
      // addressed by an earlier adapter. Missing known references still refuse.
      graph.requireKey(key);
    }
  }
  for(const key of graph.required)check(isMediaKey(key)||otherDocuments.has(key),'BACKUP_UNSUPPORTED_REFERENCE');
  return {tables:cleaned,documents:Object.fromEntries([...graph.documents,...otherDocuments]),feedback,keys,visit:graph.visit};
}
export async function createSiteExport({db,bucket,site,program,authorize}){
  const tables=await captureTables(db),pins=await inventory(bucket),baseline=fence(tables,pins);
  async function read(key){
    const p=pins.get(key);check(p,'BACKUP_REFERENCE_MISSING');
    check(p.size<=limits.object,'BACKUP_OBJECT_CAPACITY');
    const obj=await bucket.get(key,{onlyIf:{etagMatches:p.etag}});
    check(obj?.body&&obj.etag===p.etag&&obj.size===p.size,'BACKUP_SOURCE_CHANGED');
    const data=await readBoundedBody(obj.body,p.size);
    check(data.length===p.size,'BACKUP_SOURCE_CHANGED');return data;
  }
  const graph=await planGraph(tables,pins,read),media=[];
  const context={...graph,events:graph.tables.access_event_exports};
  let total=0;
  for(const [key,p] of pins){
    if(!isMediaKey(key))continue;
    total+=p.size;check(total<=limits.total&&media.length<limits.objects,'BACKUP_CAPACITY');
    const item={key,size:p.size,type:p.type,customMetadata:attachmentMetadata(p)};
    item.sha256=await verifyAttachment(item,await read(key),context);media.push(item);
  }
  check(Object.keys(graph.documents).length+media.length<=limits.objects,'BACKUP_CAPACITY');
  const manifest={format,schema,site,program,createdAt:new Date().toISOString(),tables:graph.tables,documents:graph.documents,media};
  const header=bytes(JSON.stringify(manifest)),prefix=archivePrefix(header.length);
  check(total+header.length+prefix.length+end.length<=limits.total,'BACKUP_CAPACITY');
  await authorize();
  async function* parts(){
    yield prefix;yield header;
    for(const item of media){const data=await read(item.key);check(sha(data)===item.sha256,'BACKUP_SOURCE_CHANGED');yield data;}
    check(baseline===fence(await captureTables(db),await inventory(bucket)),'BACKUP_SOURCE_CHANGED');
    await authorize();yield bytes(end);
  }
  const iter=parts();
  return {digest:sha(header),manifest,body:new ReadableStream({async pull(c){try{const n=await iter.next();if(n.done)c.close();else c.enqueue(n.value);}catch(e){c.error(e);}},async cancel(){await iter.return();}})};
}
