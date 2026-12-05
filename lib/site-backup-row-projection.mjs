// Bounded candidate writer projection. Only committed, independently known
// media identities may be supplied. External state objects are content-addressed.
import {bytes,check,decode,sha} from './site-backup-format.mjs';
import {createGraph,recordPath} from './site-backup-graph.mjs';
import {attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';
import {decodeChunkedValues} from './state-chunks';

const budget=1024*1024, maxReads=32, maxFrames=24;
const chunkPath=/^state-chunks\/v1\/(?:packs\/([a-f0-9]{64})|manifests\/([a-f0-9]{64})\.json)$/;
export async function projectBusinessRow({table,row,readSource,dependencies,canResolve}){
  const frames=new Map(),keys=new Set(dependencies);
  const envelope=row.values&&JSON.parse(row.values);
  const formats=envelope?['__processR2','__processRecords','__processChunks'].filter(k=>Object.hasOwn(envelope,k)):[];
  if(formats.length){
    const [format]=formats;
    check(formats.length===1&&Object.keys(envelope).every(k=>[format,'platformUsers','maintenanceMode'].includes(k)),'CUT_ROW_ENVELOPE');
    if(format==='__processRecords'){
      const groups=envelope[format];
      for(const map of [groups?.values,groups?.legacySources??{},groups?.allocations??{}])check(map&&typeof map==='object'&&!Array.isArray(map),'CUT_ROW_ENVELOPE');
    }
    if(format==='__processRecords'&&envelope.platformUsers!==undefined)
      check(typeof envelope.platformUsers==='string'&&sha(envelope.platformUsers)===envelope[format]?.values?.platformUsers?.sha256,'CUT_ROW_AUTH_MIRROR');
  }
  let reads=0,input=0,output=0;
  async function read(key){
    const ref=key.match(recordPath),chunk=key.match(chunkPath),digest=ref?.[2]||chunk?.[1]||chunk?.[2];
    check(digest&&readSource&&++reads<=maxReads,'CUT_ROW_SOURCE_LIMIT');
    const object=await readSource(key);
    if(!object?.body||!Number.isSafeInteger(object.size)||object.size<0||object.size>budget-input){
      if(object?.body)void object.body.cancel().catch(()=>{});
      check(false,'CUT_ROW_SOURCE');
    }
    input+=object.size;
    const raw=await readBoundedBody(object.body,object.size);
    check(raw.length===object.size&&sha(raw)===digest,'CUT_ROW_SOURCE_HASH');
    if(envelope?.__processR2?.key===key&&envelope.platformUsers!==undefined)
      check(JSON.parse(decode(raw)).platformUsers===envelope.platformUsers,'CUT_ROW_AUTH_MIRROR');
    return raw;
  }
  const graph=createGraph({keys,read,records:{portableStrings:true,deferMediaCheck:canResolve,save(key,text){
    if(frames.has(key))return;
    const raw=bytes(text);output+=raw.length;
    check(frames.size<maxFrames&&output<=budget,'CUT_ROW_FRAME_LIMIT');
    frames.set(key,{raw,descriptor:{sha256:sha(raw),size:raw.length,type:'application/json',metadata:{}}});
  }},decodeChunks:async stored=>{
    const bucket={get:async key=>{
      const text=decode(await read(key));
      if(key===stored.__processChunks.key){
        const m=JSON.parse(text);
        let logical=0,links=0;
        for(const entry of Object.values(m.values||{})){
          check(Number.isSafeInteger(entry.bytes)&&entry.bytes>=0&&Array.isArray(entry.chunks),'CUT_ROW_CHUNK_LIMIT');
          logical+=entry.bytes;links+=entry.chunks.length;
          check(logical<=budget&&links<=2048,'CUT_ROW_CHUNK_LIMIT');
          let chars=0;
          for(const id of entry.chunks){
            const n=m.blocks?.[id]?.chars;check(Number.isSafeInteger(n)&&n>=0,'CUT_ROW_CHUNK_LIMIT');
            chars+=n;check(chars<=entry.bytes,'CUT_ROW_CHUNK_LIMIT');
          }
        }
      }
      return {text:async()=>text};
    }};
    const {values}=await decodeChunkedValues(bucket,stored);
    if(stored.platformUsers!==undefined)check(values.platformUsers===stored.platformUsers,'CUT_ROW_AUTH_MIRROR');
    return values;
  }});
  const portable=await graph.visit(row,'',table,2);
  check(bytes(JSON.stringify(portable)).length<=128*1024,'CUT_ROW_LIMIT');
  if(table==='web_feedback_store'){
    const feedback=JSON.parse(portable.payload);
    check(['issues','batches','attachments','handoffs'].every(k=>Array.isArray(feedback[k])),'CUT_FEEDBACK_ROOT');
    const ids=new Set(feedback.attachments.map(a=>a.id));
    check(ids.size===feedback.attachments.length&&new Set(feedback.handoffs.map(h=>h.id)).size===feedback.handoffs.length,'CUT_FEEDBACK_ROOT');
    for(const issue of feedback.issues)for(const id of issue.attachments||[])check(ids.has(id),'CUT_FEEDBACK_ROOT');
    const items=[...feedback.attachments.map(a=>({key:'web-feedback/v1/'+a.id,type:a.type,size:a.size})),
      ...feedback.handoffs.map(h=>({key:'web-feedback/v1/'+h.id+'.zip',type:'application/zip',size:h.size}))];
    check(items.length<=8,'CUT_FEEDBACK_LIMIT');
    const knownKeys=new Set([...keys,...items.map(item=>item.key)]);
    for(const item of items){
      check(/^web-feedback\/v1\/(?:ATT-[\w-]{10,100}|H-[\w-]{10,100}\.zip)$/.test(item.key)&&readSource,'CUT_FEEDBACK_ROOT');
      const obj=await readSource(item.key);
      if(!obj?.body||obj.size!==item.size||obj.size>budget-input||obj.httpMetadata?.contentType!==item.type){
        if(obj?.body)void obj.body.cancel().catch(()=>{});
        check(false,'CUT_FEEDBACK_SOURCE');
      }
      input+=obj.size;const raw=await readBoundedBody(obj.body,obj.size);
      const digest=await verifyAttachment(item,raw,{feedback,visit:graph.visit,keys:knownKeys,tables:{web_feedback_store:[portable]}});
      frames.set(item.key,{raw,descriptor:{sha256:digest,size:raw.length,type:item.type,metadata:attachmentMetadata(obj)}});
    }
  }
  return {portable,frames,required:graph.required};
}
