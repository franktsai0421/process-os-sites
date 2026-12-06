import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {decodeChunkedValues} from './state-chunks';
import {checkpointPhotoKeys} from './piece-calibration-checkpoint.mjs';
import {validateAssetIndex} from './site-security.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';
import {BackupError,currentAuthorityKeys,captureTables,format,schema,sha,check,bytes,decode,archivePrefix,end,limits} from './site-backup-format.mjs';
import {createGraph,portableJson,storageOnly,recordPath} from './site-backup-graph.mjs';
import {checkAssetIndex,attachmentMetadata,isMediaKey,jsonResource,verifyAttachment} from './site-backup-attachments.mjs';

export async function inventory(bucket,trace){
  const items=new Map(),cursors=new Set();let cursor;
  do{
    trace?.count('r2Lists');
    const page=await bucket.list({cursor,limit:1000,include:['httpMetadata','customMetadata']});
    trace?.count('listed',page.objects.length);trace?.progress();
    for(const p of page.objects){
      check(typeof p.key==='string'&&p.key.length<=512&&!items.has(p.key)&&Number.isSafeInteger(p.size)&&p.size>=0&&p.etag,'BACKUP_INVENTORY');
      items.set(p.key,{key:p.key,size:p.size,etag:p.etag,type:p.httpMetadata?.contentType?.split(';')[0]||'',customMetadata:p.customMetadata||{}});
    }
    check(items.size<=110000,'BACKUP_INVENTORY_CAPACITY');if(!page.truncated)break;
    check(page.cursor&&!cursors.has(page.cursor),'BACKUP_INVENTORY');cursor=page.cursor;cursors.add(cursor);
  }while(cursor);
  return items;
}
function fence(tables,pins){
  const hash=createHash('sha256');
  for(const [name,rows] of Object.entries(tables)){
    hash.update(JSON.stringify(name));
    for(const row of rows)hash.update(JSON.stringify(row));
  }
  for(const key of [...pins.keys()].sort((a,b)=>a<b?-1:1))hash.update(JSON.stringify(pins.get(key)));
  return hash.digest('hex');
}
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
export function sourceGraph(pins,read,records={}){
  const keys=records.referenceKeys??new Set(pins.keys());
  return createGraph({read,keys,records,decodeChunks:async stored=>{
    let inputBytes=0;
    const bucket={get:async key=>{
      const pin=records.lookupPin?await records.lookupPin(key):pins.get(key);check(pin,'BACKUP_REFERENCE_MISSING');
      inputBytes+=pin.size;check(inputBytes<=limits.document,'BACKUP_CHUNK_WORKING_CAPACITY');
      const raw=decode(await read(key));
      if(key===stored.__processChunks.key){
        const manifest=JSON.parse(raw);let logicalBytes=0;
        for(const entry of Object.values(manifest.values||{})){
          check(Number.isSafeInteger(entry.bytes)&&entry.bytes>=0&&Array.isArray(entry.chunks),'BACKUP_CHUNK_PROFILE');
          logicalBytes+=entry.bytes;check(logicalBytes<=limits.document,'BACKUP_CHUNK_WORKING_CAPACITY');
          let chars=0;
          for(const id of entry.chunks){
            const n=manifest.blocks?.[id]?.chars;check(Number.isSafeInteger(n)&&n>=0,'BACKUP_CHUNK_PROFILE');
            chars+=n;check(chars<=entry.bytes,'BACKUP_CHUNK_PROFILE');
          }
        }
      }
      return {text:async()=>raw};
    }};
    const {values}=await decodeChunkedValues(bucket,stored);
    return values;
  }});
}

export function verifyCheckpointMembers(key,raw,data){
  check(key.endsWith(sha(raw)+'.json')&&data.schema===1&&Array.isArray(data.media),'BACKUP_SOURCE_HASH');
  check(JSON.stringify(checkpointPhotoKeys(data.delta,data.support))===JSON.stringify(data.media.map(m=>m.key)),'BACKUP_CHECKPOINT_MEDIA');
}

export async function projectResource(key,pin,read,lookup,graph,portableStrings){
  check(pin.type==='application/json','BACKUP_UNSUPPORTED_CONTAINER');
  check(pin.size<=limits.document,'BACKUP_DOCUMENT_WORKING_CAPACITY');
  const raw=decode(await read(key)),data=JSON.parse(raw);
  if(key==='company-assets/index.json'){
    checkAssetIndex(data,validateAssetIndex);
    for(const a of data.assets){const pin=await lookup(a.key);check(pin&&pin.type===a.contentType&&pin.size===a.bytes&&pin.customMetadata?.sha256===a.sha256,'BACKUP_ASSET_INDEX');}
  }
  if(key.startsWith('routine-fqc/page-uploads/'))graph.requireKey('routine-fqc/photos/'+data.photoId);
  if(key.startsWith('ipqc-ab/photo-uploads/'))graph.requireKey('ipqc-ab/photos/'+data.id);
  let view=data;
  const checkpoint=key.startsWith('piece-calibration/recovery/');
  if(checkpoint){
    verifyCheckpointMembers(key,raw,data);
    // A reset can retire the originals. The checkpoint reader uses its
    // independently pinned media copies for validation and restoration.
    const media=[];
    for(const m of data.media){
      const archiveKey='piece-calibration/recovery/v1/media/'+m.key,pin=await lookup(archiveKey);
      check(pin&&pin.type===m.mime&&pin.size===m.size,'BACKUP_CHECKPOINT_MEDIA');
      media.push({...m,key:archiveKey});
    }
    view={...data,media};
  }
  const safe=await graph.visit(view),unchanged=JSON.stringify(safe)===JSON.stringify(view);
  check(!checkpoint||unchanged,'BACKUP_UNSAFE_ATTACHMENT');
  const text=portableStrings?portableJson(raw,checkpoint?data:safe):(unchanged?raw:JSON.stringify(safe));
  check(!checkpoint||text===raw,'BACKUP_UNSAFE_ATTACHMENT');
  return text;
}

export async function planGraph(tables,pins,read,records={}){
  const keys=new Set(pins.keys());
  const graph=sourceGraph(pins,read,records);
  for(const row of [...tables.shared_state,...tables.state_backups]){
    let values;try{values=JSON.parse(row.values);}catch{throw new BackupError('BACKUP_STATE_LAYOUT');}
    check(values&&typeof values==='object'&&!Array.isArray(values),'BACKUP_STATE_LAYOUT');
  }
  const cleaned={};let tableBytes=0;
  for(const [table,rows] of Object.entries(tables)){
    cleaned[table]=[];
    for(const row of rows){
      const clean=await graph.visit(row,'',table,2);
      tableBytes+=Buffer.byteLength(JSON.stringify(clean));
      check(tableBytes<=limits.header,'BACKUP_HEADER_CAPACITY');cleaned[table].push(clean);
    }
  }
  const feedback=feedbackRoots(cleaned,graph.requireKey);
  const otherDocuments=new Map();let inlineBytes=0;
  for(const [key,pin] of pins){
    if(storageOnly.test(key))continue;
    if(jsonResource.test(key)){
      const text=await projectResource(key,pin,read,k=>pins.get(k),graph,records.portableStrings);
      inlineBytes+=Buffer.byteLength(text);check(inlineBytes<=limits.header,'BACKUP_HEADER_CAPACITY');
      otherDocuments.set(key,text);
    }else{
      check(isMediaKey(key),'BACKUP_UNSUPPORTED_CONTAINER');
      // Retain all recognized non-private media, including historical objects
      // addressed by an earlier adapter. Missing known references still refuse.
      graph.requireKey(key);
    }
  }
  for(const key of graph.required)check(isMediaKey(key)||otherDocuments.has(key),'BACKUP_UNSUPPORTED_REFERENCE');
  return {tables:cleaned,documents:Object.fromEntries([...graph.documents,...otherDocuments]),feedback,keys,visit:graph.visit,render:graph.render};
}
// Encode the bounded directory one row/descriptor/inline document at a time.
// JSON escaping can exceed its source size. Refuse before allocating the
// combined UTF-8 buffer, even when each input section fits independently.
function encodeManifest(manifest){
  const pieces=[];let length=0;
  function emit(text){
    length+=Buffer.byteLength(text);
    check(length<=limits.header,'BACKUP_HEADER_CAPACITY');pieces.push(text);
  }
  function object(entries,write){
    emit('{');
    let first=true;
    for(const [key,value] of entries){
      if(!first)emit(',');
      first=false;emit(JSON.stringify(key)+':');write(value,key);
    }
    emit('}');
  }
  const scalar=value=>emit(JSON.stringify(value));
  function list(items){
    emit('[');
    for(const [i,item] of items.entries()){if(i)emit(',');scalar(item);}
    emit(']');
  }
  object(Object.entries(manifest),(value,key)=>{
    if(key==='tables')object(Object.entries(value),list);
    else if(key==='documents')object(Object.entries(value),scalar);
    else if(key==='frames'||key==='media')list(value);
    else scalar(value);
  });
  const header=Buffer.alloc(length);let offset=0;
  for(const part of pieces)offset+=header.write(part,offset);
  return header;
}
export async function createSiteExport({db,bucket,site,program,authorize,measureDocuments=false,trace}){
  trace?.begin('database');
  const tables=await captureTables(db,trace);
  trace?.begin('inventory');
  const pins=await inventory(bucket,trace),baseline=fence(tables,pins);
  trace?.begin('graph');
  async function read(key){
    const p=pins.get(key);check(p,'BACKUP_REFERENCE_MISSING');
    check(p.size<=limits.object,'BACKUP_OBJECT_CAPACITY');
    trace?.count('r2Gets');
    const obj=await bucket.get(key,{onlyIf:{etagMatches:p.etag}});
    check(obj?.body&&obj.etag===p.etag&&obj.size===p.size,'BACKUP_SOURCE_CHANGED');
    const data=await readBoundedBody(obj.body,p.size);
    check(data.length===p.size,'BACKUP_SOURCE_CHANGED');
    trace?.count('readBytes',data.length);trace?.progress();return data;
  }
  // Plan with source locators and sanitized lengths. No history body survives
  // this pass. Children are discovered before their referring parents.
  const recipes=new Map();let documentBytes=0,largestDocumentBytes=0,largestSourceRecordBytes=0;
  const records={
    portableStrings:true,
    inputSize(key){
      const size=pins.get(key)?.size||0;
      largestSourceRecordBytes=Math.max(largestSourceRecordBytes,size);return size;
    },
    save(key,text,ref,module,depth){
      if(recipes.has(key))return;
      const size=Buffer.byteLength(text);
      check(size<=limits.document,'BACKUP_DOCUMENT_WORKING_CAPACITY');
      documentBytes+=size;largestDocumentBytes=Math.max(largestDocumentBytes,size);
      check(recipes.size<limits.objects&&documentBytes<=limits.total,'BACKUP_CAPACITY');
      trace?.count('documents');
      recipes.set(key,{key,size,ref,module,depth});
    }
  };
  let graph;
  const usage=()=>({documentCount:recipes.size,documentBytes,largestDocumentBytes,largestSourceRecordBytes,
    individualLimitBytes:limits.document,legacyAggregateLimitBytes:limits.header});
  try{graph=await planGraph(tables,pins,read,records);}
  catch(error){
    if(!measureDocuments||!['BACKUP_DOCUMENT_WORKING_CAPACITY','BACKUP_CHUNK_WORKING_CAPACITY','BACKUP_HEADER_CAPACITY'].includes(error.message))throw error;
    await authorize();return {complete:false,error:error.message,...usage()};
  }
  if(measureDocuments){
    check(baseline===fence(await captureTables(db),await inventory(bucket)),'BACKUP_SOURCE_CHANGED');
    await authorize();return {complete:true,...usage()};
  }
  const media=[];
  async function portable(recipe){
    const {ref,module,depth,key,size}=recipe;
    // Unchanged immutable bytes need only their pinned read and digest check.
    const data=key===ref.key?await read(key):bytes(await graph.render(ref,module,depth));
    check(data.length===size&&sha(data)===recordPath.exec(key)[2],'BACKUP_SOURCE_CHANGED');
    return data;
  }
  const context={...graph,events:graph.tables.access_event_exports};
  trace?.begin('media');
  let total=0;
  for(const [key,p] of pins){
    if(!isMediaKey(key))continue;
    total+=p.size;check(total<=limits.total&&media.length<limits.objects,'BACKUP_CAPACITY');
    media.push({key,size:p.size,type:p.type,customMetadata:attachmentMetadata(p)});
  }
  // Only overlap conditional GETs. Inspect each result in inventory order
  // using the same shared reference graph. Larger objects run alone.
  for(let i=0;i<media.length;){
    const first=i;
    let batchBytes=media[i].size;i++;
    while(i<media.length&&i-first<4&&batchBytes+media[i].size<=2*1024**2){
      batchBytes+=media[i].size;i++;
    }
    const group=media.slice(first,i);
    const reads=await Promise.allSettled(group.map(item=>read(item.key)));
    for(const [j,item] of group.entries()){
      const result=reads[j];if(result.status==='rejected')throw result.reason;
      item.sha256=await verifyAttachment(item,result.value,context);
      trace?.count('media');trace?.progress();
    }
  }
  trace?.begin('manifest');
  // Only current account/policy records needed for the isolated target's owner
  // merge stay inline. All other immutable JSON bodies use ordered file frames.
  const authority=currentAuthorityKeys(graph.tables);
  let inlineBytes=Object.values(graph.documents).reduce((n,text)=>n+Buffer.byteLength(text),0);
  for(const key of authority){
    const recipe=recipes.get(key);check(recipe,'BACKUP_ACCOUNT_LAYOUT');
    inlineBytes+=recipe.size;check(inlineBytes<=limits.header,'BACKUP_HEADER_CAPACITY');
    graph.documents[key]=decode(await portable(recipe));
  }
  const ordered=[...recipes.values()].reverse().filter(item=>!authority.has(item.key));
  const frames=ordered.map(({key,size})=>({key,size}));
  check(Object.keys(graph.documents).length+frames.length+media.length<=limits.objects,'BACKUP_CAPACITY');
  const manifest={format,schema,site,program,createdAt:new Date().toISOString(),tables:graph.tables,documents:graph.documents,frames,media};
  const header=encodeManifest(manifest),prefix=archivePrefix(header.length);
  const size=total+frames.reduce((n,f)=>n+f.size,0)+header.length+prefix.length+end(2).length;
  check(size<=limits.total,'BACKUP_CAPACITY');
  await authorize();
  async function* parts(){
    trace?.count('archiveBytes',prefix.length);yield prefix;
    trace?.count('archiveBytes',header.length);yield header;
    for(const item of media){
      const data=await read(item.key);
      check(sha(data)===item.sha256,'BACKUP_SOURCE_CHANGED');
      trace?.count('media');trace?.count('archiveBytes',data.length);
      yield data;
    }
    for(const recipe of ordered){
      const data=await portable(recipe);
      trace?.count('documents');trace?.count('archiveBytes',data.length);
      yield data;
    }
    trace?.begin('completion');
    check(baseline===fence(await captureTables(db,trace),await inventory(bucket,trace)),'BACKUP_SOURCE_CHANGED');
    await authorize();const marker=bytes(end(2));trace?.count('archiveBytes',marker.length);yield marker;
  }
  trace?.begin('stream');
  const iter=parts();
  const body=new ReadableStream({
    async pull(controller){
      try{
        const next=await iter.next();
        if(next.done){trace?.finish();controller.close();}
        else controller.enqueue(next.value);
      }catch(error){controller.error(trace?trace.fail(error):error);}
    },
    async cancel(){trace?.cancel();await iter.return();}
  },{highWaterMark:0});
  return {size,digest:sha(header),manifest,body};
}
