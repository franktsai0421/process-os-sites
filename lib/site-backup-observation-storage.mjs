// One inventory page per step. The rolling digest stays inside the encrypted
// continuation. Individual objects are addressed only by authenticated walks.
import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {check,sha,limits} from './site-backup-format.mjs';
import {sourceGraph} from './site-backup-source.mjs';
import {storageOnly} from './site-backup-graph.mjs';
import {isMediaKey,jsonResource,attachmentMetadata} from './site-backup-attachments.mjs';
import {photoTypeMatches} from '../public/process/photo-policy.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const MiB=1024**2;
export const rangeBytes=512*1024;
export const emptyHash=sha('');
export const chain=(previous,value)=>sha(JSON.stringify([previous,value]));
export const mediaPath=key=>isMediaKey(key)||jsonResource.test(key);
export function describe(obj){
  check(obj&&typeof obj.key==='string'&&obj.key.length<=512&&obj.etag&&obj.version&&Number.isSafeInteger(obj.size)&&obj.size>=0,'OBS_DIRECTORY');
  check(storageOnly.test(obj.key)||mediaPath(obj.key),'OBS_UNKNOWN_OBJECT');
  return {key:obj.key,size:obj.size,version:obj.version,etag:obj.etag,type:obj.httpMetadata?.contentType?.split(';')[0]||'',customMetadata:obj.customMetadata||{}};
}
function fingerprint(pin){
  return [pin.key,pin.version,pin.etag,pin.size,pin.type,Object.entries(pin.customMetadata).sort(([a],[b])=>a<b?-1:a>b?1:0)];
}
export function advanceScan(scan,pin){
  check(pin.key>scan.after,'OBS_DIRECTORY');
  scan.after=pin.key;scan.count++;
  scan.digest=chain(scan.digest,fingerprint(pin));
}
export const newScan=()=>({after:'',count:0,digest:emptyHash});
export async function listAfter(bucket,after){
  const page=await bucket.list({limit:128,...(after?{startAfter:after}:{}),include:['httpMetadata','customMetadata']});
  check(Array.isArray(page.objects)&&page.objects.length<=128&&(!page.truncated||page.objects.length),'OBS_DIRECTORY');
  return page;
}
async function pinnedGet(bucket,pin,range){
  const obj=await bucket.get(pin.key,{onlyIf:{etagMatches:pin.etag},...(range?{range}:{})});
  if(!obj?.body||obj.version!==pin.version||obj.etag!==pin.etag||obj.size!==pin.size||
     range&&(obj.range?.offset!==range.offset||obj.range?.length!==range.length)){
    await obj?.body?.cancel();throw Error('OBS_SOURCE_CHANGED');
  }
  return obj;
}
export function pageGraph(bucket,initial){
  const pins=new Map(initial?[[initial.key,initial]]:[]),documents=new Map();
  let calls=0,input=0,output=0;
  const budget=()=>check(++calls<=64,'OBS_GRAPH_LIMIT');
  const lookup=async key=>{
    check(typeof key==='string'&&(mediaPath(key)||storageOnly.test(key)),'BACKUP_UNSUPPORTED_REFERENCE');
    if(!pins.has(key)){
      budget();const obj=await bucket.head(key);check(obj,'BACKUP_REFERENCE_MISSING');pins.set(key,describe(obj));
    }
    return pins.get(key);
  };
  const read=async key=>{
    const pin=await lookup(key);input+=pin.size;budget();
    check(input<=8*MiB&&pin.size<=6*MiB,'OBS_GRAPH_LIMIT');
    const obj=await pinnedGet(bucket,pin),data=await readBoundedBody(obj.body,pin.size);
    check(data.length===pin.size,'OBS_SOURCE_CHANGED');return data;
  };
  // This membership test only discovers syntactically eligible resources.
  // Every discovered reference must pass a real HEAD before exposing the page;
  // the complete offline validator verifies membership and hashes again.
  const discovered=new Set();
  const referenceKeys={has(key){if(!mediaPath(key))return false;discovered.add(key);return true;}};
  const graph=sourceGraph(pins,read,{portableStrings:true,referenceKeys,lookupPin:lookup,
    async assetVersions(prefix){
      budget();const result=await bucket.list({prefix,limit:64});
      check(!result.truncated,'OBS_GRAPH_LIMIT');return result.objects.map(o=>o.key);
    },
    inputSize:k=>pins.get(k)?.size||0,save(key,text){
      if(documents.has(key))return;
      output+=Buffer.byteLength(text);
      check(documents.size<128&&output<=6*MiB,'OBS_GRAPH_LIMIT');documents.set(key,text);
    }});
  async function verifySlice(progress,previouslyChecked=new Set()){
    const required=[...new Set([...graph.required,...discovered])].filter(k=>!previouslyChecked.has(k)).sort();
    const digest=sha(JSON.stringify(required));
    check(!progress||progress.digest===digest,'OBS_SOURCE_CHANGED');
    let offset=progress?.offset||0;
    const through=Math.min(required.length,offset+32);
    const start=offset;
    while(offset<through&&calls<64)await lookup(required[offset++]);
    check(offset===required.length||offset>start,'OBS_GRAPH_LIMIT');
    return offset===required.length?null:{digest,offset};
  }
  return {graph,documents,lookup,read,keys:referenceKeys,verifySlice,
    async verify(checked){
      let progress=null;
      do{progress=await verifySlice(progress,checked);}while(progress);
    }};
}

// Only content-addressed photos with the normal image signature may enter
// range transfer. Containers requiring structured redaction take the existing
// bounded full-object validator or refuse. No bytes leave before full SHA-256.
export async function admitPhoto(bucket,pin){
  const digest=pin.key.split('/').at(-1);
  check(isMediaKey(pin.key)&&pin.key.includes('/photos/')&&/^[a-f0-9]{64}$/.test(digest)&&
    ['image/jpeg','image/png','image/gif','image/webp'].includes(pin.type)&&pin.size<=limits.object,'OBS_MEMBER_LIMIT');
  const obj=await pinnedGet(bucket,pin),reader=obj.body.getReader(),hash=createHash('sha256');
  let n=0,signature=Buffer.alloc(0);
  try{
    for(;;){
      const part=await reader.read();if(part.done)break;
      n+=part.value.length;check(n<=pin.size,'OBS_SOURCE_CHANGED');
      if(signature.length<16)signature=Buffer.concat([signature,part.value.subarray(0,16-signature.length)]);
      hash.update(part.value);
    }
  }finally{await reader.cancel();reader.releaseLock();}
  check(n===pin.size&&photoTypeMatches(signature,pin.type)&&hash.digest('hex')===digest,'BACKUP_MEDIA_HASH');
  return {key:pin.key,type:pin.type,size:pin.size,sha256:digest,customMetadata:attachmentMetadata(pin)};
}

export async function photoRange(bucket,member){
  const {pin,item,offset}=member,length=Math.min(rangeBytes,pin.size-offset);
  const obj=await pinnedGet(bucket,pin,{offset,length});
  const raw=await readBoundedBody(obj.body,length);
  check(raw.length===length,'OBS_SOURCE_CHANGED');
  member.offset+=length;
  return {kind:'media-range',item,offset,digest:sha(raw),body:Buffer.from(raw).toString('base64')};
}
