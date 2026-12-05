// Bounded candidate writer projection. Only committed, independently known
// media identities may be supplied. External state objects are content-addressed.
import {bytes,check,decode,sha} from './site-backup-format.mjs';
import {createGraph,portableJson,recordPath} from './site-backup-graph.mjs';
import {attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';
import {slotRefs} from './site-backup-retained.mjs';
import {decodeChunkedValues} from './state-chunks';

const budget=1024*1024, maxReads=32, maxFrames=24;
const chunkPath=/^state-chunks\/v1\/(?:packs\/([a-f0-9]{64})|manifests\/([a-f0-9]{64})\.json)$/;
export async function projectBusinessRow({table,row,rowLimit=128*1024,readSource,dependencies,canResolve,retained}){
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
    let object;
    try{object=await readSource(key);}catch{check(false,'CUT_ROW_SOURCE_UNAVAILABLE');}
    if(!object?.body||!Number.isSafeInteger(object.size)||object.size<0||object.size>budget-input){
      if(object?.body)void object.body.cancel().catch(()=>{});
      check(false,'CUT_ROW_SOURCE');
    }
    input+=object.size;
    let raw;
    try{raw=await readBoundedBody(object.body,object.size);}catch{check(false,'CUT_ROW_SOURCE_UNAVAILABLE');}
    check(raw.length===object.size&&sha(raw)===digest,'CUT_ROW_SOURCE_HASH');
    if(envelope?.__processR2?.key===key&&envelope.platformUsers!==undefined)
      check(JSON.parse(decode(raw)).platformUsers===envelope.platformUsers,'CUT_ROW_AUTH_MIRROR');
    return raw;
  }
  const prepared=new Map();
  function graphFor(target){return createGraph({keys,read,records:{portableStrings:true,deferMediaCheck:canResolve,save(key,text){
    let frame=prepared.get(key);
    if(!frame){
      const raw=bytes(text);output+=raw.length;
      check(prepared.size<maxFrames&&output<=budget,'CUT_ROW_FRAME_LIMIT');
      frame={raw,descriptor:{sha256:sha(raw),size:raw.length,type:'application/json',metadata:{}}};
      prepared.set(key,frame);
    }
    target.set(key,frame);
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
  }});}
  const graph=graphFor(frames);
  let portable;
  if(retained?.slots.length){
    const m=envelope.__processRecords,remaining=structuredClone(envelope),outputs=new Map();
    // Split only these named direct slots. Nested values, historical maps, account
    // mirrors and all other records still pass through the original graph visitor.
    for(const slot of retained.slots){
      for(const group of Object.keys(slotRefs(m,slot)))delete remaining.__processRecords[group][slot];
    }
    const rest=await graph.visit({...row,values:JSON.stringify(remaining)},'',table,2);
    // Resolve required changes before attempting any unverified unchanged slot.
    for(const slot of retained.slots){
      const source=slotRefs(m,slot),part={version:1,values:{}};
      for(const [group,ref] of Object.entries(source))part[group]={[slot]:ref};
      const projected=await retained.resolve(slot,source,async()=>{
        const files=new Map(),child=graphFor(files);
        const result=await child.visit({__processRecords:part},'','values',4);
        return {portable:slotRefs(result.__processRecords,slot),frames:files,required:child.required};
      });
      outputs.set(slot,projected);
    }
    const value=JSON.parse(rest.values);
    for(const group of ['values','legacySources','allocations']){
      if(!m[group])continue;
      const next=Object.create(null);
      for(const slot of Object.keys(m[group])){
        if(outputs.has(slot)){
          const ref=outputs.get(slot)?.[group];
          if(ref)next[slot]=ref;
        }else if(Object.hasOwn(value.__processRecords[group],slot))next[slot]=value.__processRecords[group][slot];
      }
      value.__processRecords[group]=next;
    }
    portable={...rest,values:portableJson(row.values,value)};
    for(const item of retained.saved.values()){
      for(const [path,frame] of item?.frames??[])frames.set(path,frame);
      for(const path of item?.required??[])graph.required.add(path);
    }
  }else portable=await graph.visit(row,'',table,2);
  check(bytes(JSON.stringify(portable)).length<=rowLimit,'CUT_ROW_LIMIT');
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
