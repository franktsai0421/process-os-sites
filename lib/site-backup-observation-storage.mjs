// Directory checkpoints and rolling digests stay inside the encrypted
// continuation. Individual objects are addressed only by authenticated walks.
import {createHash} from 'node:crypto';
import {DirectBudgetError} from './site-backup-direct-budget.mjs';
import {Buffer} from 'node:buffer';
import {BackupError,check,sha,limits} from './site-backup-format.mjs';
import {sourceGraph} from './site-backup-source.mjs';
import {storageOnly} from './site-backup-graph.mjs';
import {isMediaKey,jsonResource,attachmentMetadata} from './site-backup-attachments.mjs';
import {photoTypeMatches} from '../public/process/photo-policy.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const MiB=1024**2;
const graphReadLimit=64;
export const rangeBytes=512*1024;
export const emptyHash=sha('');
export const chain=(previous,value)=>sha(JSON.stringify([previous,value]));
export const mediaPath=key=>isMediaKey(key)||jsonResource.test(key);
// Expose only codes constructed here. Never serialize a provider exception,
// object key, bucket cursor, metadata value or byte count to diagnose a refusal.
export class DirectoryError extends Error {}
const refuse=code=>{throw new DirectoryError(code);};
const present=value=>typeof value==='string'&&value.length>0;
export function describe(obj,source='list'){
  const prefix=source==='head'?'OBS_DIR_HEAD_':'OBS_DIR_LIST_';
  if(!obj||typeof obj.key!=='string')refuse(prefix+'KEY');
  if(obj.key.length>512)refuse(prefix+'KEY_LIMIT');
  if(!obj.etag)refuse(prefix+'ETAG');
  if(!Number.isSafeInteger(obj.size)||obj.size<0)refuse(prefix+'SIZE');
  if(!obj.version)refuse(prefix+'VERSION');
  check(storageOnly.test(obj.key)||mediaPath(obj.key),'OBS_UNKNOWN_OBJECT');
  return {key:obj.key,size:obj.size,version:obj.version,etag:obj.etag,type:obj.httpMetadata?.contentType?.split(';')[0]||'',customMetadata:obj.customMetadata||{}};
}
export async function describeListed(bucket,obj){
  try{return describe(obj,'list');}
  catch(error){
    if(!(error instanceof DirectoryError)||error.message!=='OBS_DIR_LIST_VERSION'||!present(obj.etag)||
      !(storageOnly.test(obj.key)||mediaPath(obj.key)))throw error;
    // Failure-only metadata probe. Even a matching HEAD cannot establish
    // which upload a versionless LIST row represented. Always refuse.
    let head;try{head=await bucket.head(obj.key);}catch{refuse('OBS_DIR_LIST_VERSION_HEAD_FAILED');}
    if(!head)refuse('OBS_DIR_LIST_VERSION_HEAD_MISSING');
    if(head.key!==obj.key||head.etag!==obj.etag||head.size!==obj.size)refuse('OBS_DIR_LIST_VERSION_HEAD_DIFFERS');
    refuse(present(head.version)?'OBS_DIR_LIST_VERSION_HEAD_HAS_VERSION':'OBS_DIR_LIST_VERSION_HEAD_NO_VERSION');
  }
}
function fingerprint(pin){
  return [pin.key,pin.version,pin.etag,pin.size,pin.type,Object.entries(pin.customMetadata).sort(([a],[b])=>a<b?-1:a>b?1:0)];
}
const compareKeys=(left,right)=>Buffer.compare(Buffer.from(left),Buffer.from(right));
export const newScan=()=>({cursor:null,offset:0,pages:0,count:0,digest:emptyHash});

async function directoryPage(bucket,cursor){
  let page;
  try{page=await bucket.list({limit:128,...(cursor===null?{}:{cursor}),include:['httpMetadata','customMetadata']});}
  catch(error){if(error instanceof DirectBudgetError)throw error;refuse(cursor===null?'OBS_DIR_LIST_API_FIRST':'OBS_DIR_LIST_API_RESUME');}
  if(!Array.isArray(page?.objects)||(page.delimitedPrefixes!==undefined&&
    (!Array.isArray(page.delimitedPrefixes)||page.delimitedPrefixes.length)))refuse('OBS_DIR_PAGE_SHAPE');
  if(page.objects.length>128)refuse('OBS_DIR_PAGE_LIMIT');
  if(typeof page.truncated!=='boolean')refuse('OBS_DIR_PAGE_TRUNCATED_FLAG');
  if((page.truncated||cursor!==null)&&!page.objects.length)refuse('OBS_DIR_PAGE_NO_PROGRESS');
  if(page.truncated&&(!present(page.cursor)||page.cursor===cursor))refuse('OBS_DIR_CURSOR');
  const pins=[];
  for(const obj of page.objects)pins.push(await describeListed(bucket,obj));
  // Canonicalize the contents of this provider page, never the pagination position.
  pins.sort((a,b)=>compareKeys(a.key,b.key));
  for(let i=1;i<pins.length;i++)if(pins[i-1].key===pins[i].key)refuse('OBS_DIR_DUPLICATE');
  const next=page.truncated?page.cursor:null;
  return {pins,next,record:sha(JSON.stringify([cursor,next,pins.map(fingerprint)]))};
}

// A partial member batch reopens the original opaque cursor. Check every pin
// and the successor before resuming its canonical offset. No object bodies or
// directory entries need to be persisted on the source or sent to the client.
export async function readDirectoryPage(bucket,scan){
  const page=await directoryPage(bucket,scan.cursor);
  if(scan.record&&scan.record!==page.record)refuse('OBS_SOURCE_CHANGED');
  scan.record=page.record;
  // Disjoint byte ranges prove uniqueness cheaply. Interleaved ranges need
  // an exact intersection check against the already authenticated prefix.
  // Replay one prior page per request and verify its count and digest before
  // admitting any member from the new page.
  if(!scan.offset&&page.pins.length&&scan.high&&compareKeys(page.pins[0].key,scan.high)<=0){
    const audit=scan.audit??={cursor:null,pages:0,count:0,digest:emptyHash};
    const prior=await directoryPage(bucket,audit.cursor);
    const keys=new Set(page.pins.map(pin=>pin.key));
    for(const pin of prior.pins){
      if(keys.has(pin.key))refuse('OBS_DIR_DUPLICATE');
      audit.digest=chain(audit.digest,fingerprint(pin));audit.count++;
    }
    audit.pages++;audit.cursor=prior.next;
    if(audit.cursor===null)refuse('OBS_SOURCE_CHANGED');
    if(audit.pages<scan.pages)return null;
    if(audit.cursor!==scan.cursor||audit.digest!==scan.digest||audit.count!==scan.count)refuse('OBS_SOURCE_CHANGED');
    delete scan.audit;
  }
  return page;
}

export function consumeDirectoryPage(scan,page,used){
  const end=scan.offset+used;
  for(let i=scan.offset;i<end;i++)scan.digest=chain(scan.digest,fingerprint(page.pins[i]));
  scan.count+=used;scan.offset=end;
  if(end<page.pins.length)return;
  const max=page.pins.at(-1)?.key;
  if(max&&(!scan.high||compareKeys(scan.high,max)<0))scan.high=max;
  scan.cursor=page.next;scan.pages++;scan.offset=0;delete scan.record;
  scan.done=page.next===null;
}
async function pinnedGet(bucket,pin,range){
  const obj=await bucket.get(pin.key,{onlyIf:{etagMatches:pin.etag},...(range?{range}:{})});
  if(!obj?.body||obj.version!==pin.version||obj.etag!==pin.etag||obj.size!==pin.size||
     range&&(obj.range?.offset!==range.offset||obj.range?.length!==range.length)){
    await obj?.body?.cancel();throw Error('OBS_SOURCE_CHANGED');
  }
  return obj;
}
// The output count is a separate defensive bound, even when the native I/O
// budget normally fires first for distinct immutable documents.
export function checkGraphOutput(count,bytes){
  check(count<128,'OBS_GRAPH_DOCUMENT_COUNT');
  check(bytes<=6*MiB,'OBS_GRAPH_OUTPUT_BYTES');
}
export function pageGraph(bucket,initial,slice,callLimit=graphReadLimit){
  const pins=new Map(initial?[[initial.key,initial]]:[]),documents=new Map();
  let calls=0,input=0,output=0;
  const counts={head:0,get:0,list:0};
  function budget(kind){
    if(calls===callLimit){
      const error=new BackupError('OBS_GRAPH_READ_CALLS');error.readCounts={...counts};throw error;
    }
    calls++;counts[kind]++;
  }
  const lookup=async key=>{
    check(typeof key==='string'&&(mediaPath(key)||storageOnly.test(key)),'BACKUP_UNSUPPORTED_REFERENCE');
    if(!pins.has(key)){
      budget('head');const obj=await bucket.head(key);check(obj,'BACKUP_REFERENCE_MISSING');pins.set(key,describe(obj,'head'));
    }
    return pins.get(key);
  };
  const read=async key=>{
    const pin=await lookup(key);input+=pin.size;budget('get');
    check(pin.size<=6*MiB,'OBS_GRAPH_OBJECT_BYTES');
    check(input<=8*MiB,'OBS_GRAPH_INPUT_BYTES');
    const obj=await pinnedGet(bucket,pin),data=await readBoundedBody(obj.body,pin.size);
    check(data.length===pin.size,'OBS_SOURCE_CHANGED');return data;
  };
  // This membership test only discovers syntactically eligible resources.
  // Every discovered reference must pass a real HEAD before exposing the page;
  // the complete offline validator verifies membership and hashes again.
  const discovered=new Set();
  const referenceKeys={has(key){if(!mediaPath(key))return false;discovered.add(key);return true;}};
  // Multiple views of one legacy workspace can repeat the same asset. Check
  // the exact native listing again before disclosure if it was reused.
  const assets=new Map(),repeated=new Set();
  async function listVersions(prefix){
    budget('list');const result=await bucket.list({prefix,limit:64});
    check(!result.truncated,'OBS_GRAPH_ASSET_LIST_TRUNCATED');
    const rows=result.objects.map(o=>{
      const p=describe(o);
      check(p.key.startsWith(prefix),'OBS_SOURCE_CHANGED');
      return [p.key,p.version,p.etag,p.size];
    }).sort(([a],[b])=>compareKeys(a,b));
    check(rows.every((r,i)=>!i||r[0]!==rows[i-1][0]),'OBS_SOURCE_CHANGED');
    return {keys:rows.map(r=>r[0]),record:sha(JSON.stringify(rows))};
  }
  const graph=sourceGraph(pins,read,{portableStrings:true,immutable:slice?.visit,cacheLane:slice?.cacheLane,referenceKeys,lookupPin:lookup,
    async assetVersions(prefix){
      if(assets.has(prefix))repeated.add(prefix);
      else assets.set(prefix,await listVersions(prefix));
      return assets.get(prefix).keys;
    },
    inputSize:k=>pins.get(k)?.size||0,save(key,text){
      slice?.saved(key);
      if(documents.has(key))return;
      output+=Buffer.byteLength(text);
      checkGraphOutput(documents.size,output);documents.set(key,text);
    }});
  async function verifySlice(progress,previouslyChecked=new Set()){
    for(const prefix of repeated)check((await listVersions(prefix)).record===assets.get(prefix).record,'OBS_SOURCE_CHANGED');
    repeated.clear();
    const required=[...new Set([...graph.required,...discovered])].filter(k=>!previouslyChecked.has(k)).sort();
    const digest=sha(JSON.stringify(required));
    check(!progress||progress.digest===digest,'OBS_SOURCE_CHANGED');
    let offset=progress?.offset||0;
    const through=Math.min(required.length,offset+32);
    const start=offset;
    while(offset<through&&calls<callLimit)await lookup(required[offset++]);
    check(offset===required.length||offset>start,'OBS_GRAPH_VERIFY_STALLED');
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
const imageTypes=new Set(['image/jpeg','image/png','image/gif','image/webp']);
export const companyImage=pin=>/^company-assets\/objects\/[a-f0-9]{64}$/.test(pin.key)&&imageTypes.has(pin.type);
export async function admitPhoto(bucket,pin){
  const digest=pin.key.split('/').at(-1);
  check(isMediaKey(pin.key)&&(pin.key.includes('/photos/')||companyImage(pin))&&/^[a-f0-9]{64}$/.test(digest)&&
    imageTypes.has(pin.type)&&pin.size<=limits.object,'OBS_MEMBER_LIMIT');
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
