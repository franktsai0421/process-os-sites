// Source frames live in the business store. Only projectBusinessRow may put
// redacted frames into the private backup catalog.
import {encodeRecordValues,decodeRecordValues,checkedAllocation} from './state-records';
import {encodeChunkedValues,decodeChunkedValues} from './state-chunks';
import {maintenanceValues,boundedValues,maintenanceRowLimit} from './site-backup-maintenance-values.mjs';
import {bytes,check,decode,hex,sameKeys,sha} from './site-backup-format.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const frameLimit=32, byteLimit=1024*1024, linkLimit=2048;
const absoluteKey=/^(?:state-records\/v1\/([a-f0-9]{64})\.json|state-chunks\/v1\/(?:packs\/([a-f0-9]{64})|manifests\/([a-f0-9]{64})\.json))$/;
const dictionary=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function digest(key){
  const match=absoluteKey.exec(key);
  check(match,'PREP_SOURCE_REF');return match[1]||match[2]||match[3];
}
function sourceIO(bucket){
  const cache=new Map();let total=0,written=0,puts=0;
  async function read(key,hash){
    const obj=await bucket.get(key);
    if(!obj?.body||!Number.isSafeInteger(obj.size)||obj.size<=0||obj.size>byteLimit-total){
      if(obj?.body)void obj.body.cancel().catch(()=>{});
      throw Error('PREP_DOCUMENT_LIMIT');
    }
    total+=obj.size;
    const raw=await readBoundedBody(obj.body,obj.size);
    check(raw.length===obj.size&&sha(raw)===hash,'PREP_SOURCE_CHANGED');
    return decode(raw);
  }
  function load(key){
    if(!cache.has(key)){
      check(cache.size<frameLimit,'PREP_DOCUMENT_LIMIT');
      cache.set(key,read(key,digest(key)));
    }
    return cache.get(key);
  }
  return {load,get:async key=>{const text=await load(key);return {text:async()=>text};},
    async put(key,text){
      check(typeof text==='string'&&sha(text)===digest(key),'PREP_SOURCE_CHANGED');
      if(cache.has(key)){check(await cache.get(key)===text,'PREP_SOURCE_CHANGED');return;}
      written+=bytes(text).length;
      check(++puts<=frameLimit&&written<=byteLimit&&cache.size<frameLimit,'PREP_DOCUMENT_LIMIT');
      await bucket.put(key,text,{httpMetadata:{contentType:'application/json'},onlyIf:{etagDoesNotMatch:'*'}});
      check(await load(key)===text,'PREP_SOURCE_CHANGED');
    }};
}
function strictNames(map){
  check(dictionary(map)&&Object.keys(map).every(k=>!['__proto__','constructor','prototype'].includes(k)),'PREP_SOURCE_REF');
}
async function verifyRecords(io,manifest){
  check(manifest?.version===1&&Object.keys(manifest).every(k=>['version','values','allocations','legacySources'].includes(k)),'PREP_SOURCE_REF');
  let links=0,expanded=0;
  async function member(ref,depth){
    check(++links<=linkLimit&&depth<=32&&sameKeys(ref||{},['key','sha256'])&&hex.test(ref.sha256)&&ref.key==='state-records/v1/'+ref.sha256+'.json','PREP_SOURCE_REF');
    const raw=await io.load(ref.key);
    expanded+=bytes(raw).length;check(expanded<=byteLimit,'PREP_DOCUMENT_LIMIT');
    const stack=[[JSON.parse(raw),0]];
    while(stack.length){
      const [v,n]=stack.pop();if(!v||typeof v!=='object')continue;
      check(n<=64,'PREP_DOCUMENT_LIMIT');
      if(Object.hasOwn(v,'__immutableBody')){
        check(sameKeys(v,['__immutableBody']),'PREP_SOURCE_REF');await member(v.__immutableBody,depth+1);
      }else if(typeof v.key==='string'&&v.key.startsWith('state-records/v1/')){
        await member(v,depth+1);
      }else{
        for(const child of Object.values(v))if(child&&typeof child==='object')stack.push([child,n+1]);
      }
    }
  }
  for(const group of ['values','legacySources','allocations']){
    if(group!=='values'&&!Object.hasOwn(manifest,group))continue;
    const refs=manifest[group];strictNames(refs);
    for(const ref of Object.values(refs)){
      await member(ref,0);
      if(group==='allocations')checkedAllocation(JSON.parse(await io.load(ref.key)));
    }
  }
}
// A valid older body can have whitespace that native re-encoding normalizes.
// Keep the exact prior reference for unchanged content in the same aggregate
// and member. Identified array rows can move without changing their lineage.
async function retainRecordMembers(io,prior,encoded){
  const envelope=JSON.parse(encoded),refs=envelope.__processRecords.values;
  let comparedBytes=0;
  async function compare(old,next,depth){
    if(!old||!next||typeof old!=='object'||typeof next!=='object')return false;
    check(depth<=64,'PREP_DOCUMENT_LIMIT');
    if(old.__immutableBody&&next.__immutableBody){
      const a=old.__immutableBody,b=next.__immutableBody;
      if(a.key===b.key)return false;
      const before=await io.load(a.key),after=await io.load(b.key);
      comparedBytes+=bytes(before).length+bytes(after).length;
      check(comparedBytes<=byteLimit,'PREP_DOCUMENT_LIMIT');
      if(JSON.stringify(JSON.parse(before))!==JSON.stringify(JSON.parse(after)))return false;
      next.__immutableBody=a;
      return true;
    }
    let changed=false;
    if(Array.isArray(next)){
      if(!Array.isArray(old))return false;
      const byId=new Map();
      for(const item of old){
        if(typeof item?.id==='string')byId.set(item.id,byId.has(item.id)?null:item);
      }
      for(const [i,item] of next.entries()){
        const prior=typeof item?.id==='string'?byId.get(item.id):old[i];
        if(prior===null)check(old[i]?.id===item.id,'PREP_AMBIGUOUS_HISTORY');
        if(await compare(prior===null?old[i]:prior,item,depth+1))changed=true;
      }
    }else if(!Array.isArray(old)){
      for(const key of Object.keys(next)){
        if(Object.hasOwn(old,key)&&await compare(old[key],next[key],depth+1))changed=true;
      }
    }
    return changed;
  }
  for(const [slot,ref] of Object.entries(refs)){
    if(!Object.hasOwn(prior.values,slot))continue;
    const original=prior.values[slot];
    if(!original||original.key===ref.key)continue;
    const old=JSON.parse(await io.load(original.key)),next=JSON.parse(await io.load(ref.key));
    if(await compare(old,next,0)){
      const text=JSON.stringify(next),sha256=sha(text),key='state-records/v1/'+sha256+'.json';
      await io.put(key,text);refs[slot]={key,sha256};
    }
  }
  return JSON.stringify(envelope);
}
function verifyChunks(manifest){
  check(sameKeys(manifest,['version','values','blocks'])&&manifest.version===1,'PREP_SOURCE_REF');
  strictNames(manifest.values);strictNames(manifest.blocks);
  let logical=0,links=0;const used=new Set();
  for(const entry of Object.values(manifest.values)){
    check(sameKeys(entry||{},['bytes','chunks','sha256'])&&hex.test(entry.sha256)&&Number.isSafeInteger(entry.bytes)&&entry.bytes>=0&&Array.isArray(entry.chunks)&&entry.chunks.length,'PREP_SOURCE_REF');
    logical+=entry.bytes;links+=entry.chunks.length;
    check(logical<=maintenanceRowLimit&&links<=linkLimit,'PREP_DOCUMENT_LIMIT');
    let chars=0;
    for(const id of entry.chunks){
      const location=manifest.blocks[id];
      check(hex.test(id)&&sameKeys(location||{},['pack','index','chars'])&&hex.test(location.pack)&&Number.isSafeInteger(location.index)&&location.index>=0&&Number.isSafeInteger(location.chars)&&location.chars>=0,'PREP_SOURCE_REF');
      chars+=location.chars;check(chars<=entry.bytes,'PREP_DOCUMENT_LIMIT');used.add(id);
    }
  }
  check(used.size===Object.keys(manifest.blocks).length,'PREP_SOURCE_REF');
}

export async function maintenanceState(stored,bucket){
  check(typeof stored==='string'&&stored.length<=maintenanceRowLimit&&bytes(stored).length<=maintenanceRowLimit,'PREP_ROW_LIMIT');
  const e=JSON.parse(stored);
  strictNames(e);
  const record=Object.hasOwn(e,'__processRecords'),chunk=Object.hasOwn(e,'__processChunks');
  if(!record&&!chunk){
    const values=await maintenanceValues(stored,k=>bucket.get(k));
    return {values,encoded:false,encode(next){const raw=JSON.stringify(next);boundedValues(raw);return raw;}};
  }
  const marker=record?'__processRecords':'__processChunks';
  check(Object.keys(e).every(k=>[marker,'platformUsers','maintenanceMode'].includes(k))&&
    (e.maintenanceMode===undefined||typeof e.maintenanceMode==='string'),'PREP_ROW_LAYOUT');
  const io=sourceIO(bucket);
  let values,storage,encode;
  if(record){
    await verifyRecords(io,e[marker]);
    ({values,recordStorage:storage}=await decodeRecordValues(io,e));encode=encodeRecordValues;
  }else{
    const ref=e[marker];
    check(ref&&sameKeys(ref,['version','key','sha256'])&&ref.version===1&&hex.test(ref.sha256)&&ref.key==='state-chunks/v1/manifests/'+ref.sha256+'.json','PREP_SOURCE_REF');
    verifyChunks(JSON.parse(await io.load(ref.key)));
    ({values,storage}=await decodeChunkedValues(io,e));encode=encodeChunkedValues;
  }
  boundedValues(JSON.stringify(values));
  check(e.platformUsers===undefined||values.platformUsers===e.platformUsers,'PREP_ACCOUNT_MIRROR');
  return {values,encoded:true,async encode(next){
    boundedValues(JSON.stringify(next));
    check(next.platformUsers===values.platformUsers,'PREP_ACCOUNT_MIRROR');
    let raw=await encode(io,next,storage);
    if(record)raw=await retainRecordMembers(io,e[marker],raw);
    const verified=await maintenanceState(raw,bucket);
    check(sameKeys(verified.values,Object.keys(next)),'PREP_SOURCE_CHANGED');
    for(const [key,value] of Object.entries(next)){
      if(verified.values[key]===value)continue;
      // Record hydration can normalize JSON whitespace in a compact aggregate.
      check(record&&JSON.stringify(JSON.parse(verified.values[key]))===JSON.stringify(JSON.parse(value)),'PREP_SOURCE_CHANGED');
    }
    return raw;
  }};
}
