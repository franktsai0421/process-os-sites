// Explicit isolated conversion format. Immutable snapshot bodies are separate
// from live aggregates; workflow requests need not reconstruct old history.
import {effectiveDeliveryValue} from './effective-delivery.mjs';
import {hasIndependentMasterLines} from './master-layout.mjs';
import {currentLinesFirstUse} from './master-current-lines';
import {beginBasis, parseBeginIdentity, recordBegin} from './workflow-begin';
import {createSharedDraft, DraftConflict, sameDraftValue} from './shared-draft';
type Bucket={get(key:string):Promise<{text():Promise<string>;size?:number;body?:{cancel():Promise<unknown>}}|null>;put(key:string,value:string,options?:{httpMetadata:{contentType:string};onlyIf?:{etagDoesNotMatch:string}}):Promise<unknown>};
type Ref={key:string;sha256:string};
export type AllocationIndex={version:1;errors:Record<string,string>[];items:Record<string,string>[];equipment:{assetCode:string;pieceMark:string}[];categories:{code:string}[]};
type Envelope={__processRecords:{version:1;values:Record<string,Ref>;legacySources?:Record<string,Ref>;allocations?:Record<string,Ref>};platformUsers?:string;maintenanceMode?:string};
export type RecordStorage={envelope:Envelope;originalValues:Record<string,string>;known:Set<string>;partial:boolean;models:Map<string,unknown>;allocations:Map<string,AllocationIndex>};
export type RecordRead={
 // Optional accounting for expanded bodies during the bounded diagnostic.
 chargeBodyUse?:(key:string)=>void;
 onInvalidBodyJson?:()=>void;
 deferHistory?:boolean;caseId?:string|null;saveId?:string|null;versionId?:string|null;keys?:string[];modelKey?:string;
 // Include dynamically named legacy editor workspaces in selected reference reads.
 includeProcessEditors?:boolean;
 // Equipment preview consumes several prepared owners in one read-only revision.
 readOnlyModelKeys?:string[];
 // An authorized receipt/basis or version-reference reader resolves only the
 // immutable bodies it actually delivers. Never use this state for a write.
 metadataOnlyModel?:boolean;
 // Server-owned, read-only projection after aggregate SHA verification, before
 // body hydration. It is never accepted from HTTP input or a write adapter.
 projectValue?:(key:string,raw:string)=>string|undefined|Promise<string|undefined>;
 // Read-only delivery projection. Never use as a write/backup baseline. Dedicated
 // workflow and history routes retain the complete original decoding contract.
 effectiveOnly?:boolean;
 // Workflow adapters consume dependencies' effective/open content, not legacy
 // historical parsers. Opt-in only; ordinary/public reads retain their contract.
 deferDependencyHistory?:boolean;allocationKey?:string;
 // Opaque server-created request token; never supplied by HTTP or a write path.
 identityReadToken?:object;
 // Server-only FQC opt-in. Reads the same selected aggregates in bounded windows;
 // authority/business phases and independent snapshots never share a reader.
 aggregateReadAhead?:boolean};
const prefix='state-records/v1/',encoder=new TextEncoder();
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const valid=(r:unknown):r is Ref=>object(r)&&typeof r.sha256==='string'&&/^[a-f0-9]{64}$/.test(r.sha256)&&r.key===prefix+r.sha256+'.json';
const reference=(v:unknown):v is {__immutableBody:Ref}=>object(v)&&Object.keys(v).length===1&&valid(v.__immutableBody);
// Only prepared models produced by this decoder may pass these references to
// adapters. Raw/client payloads must still undergo their ordinary validation.
export const isImmutableRecordBody=reference;
async function read(bucket:Bucket,ref:Ref){if(!valid(ref))throw Error('Invalid immutable record reference');const object=await bucket.get(ref.key);if(!object)throw Error('Immutable record missing');const raw=await object.text();if(await hash(raw)!==ref.sha256)throw Error('Immutable record corrupt');return raw;}
export const readImmutableRecord=read;
// A bootstrap may reuse only previously SHA-verified raw identity aggregates
// between its first and selected reads. No parsed objects or authority results
// are cached; its final read MUST omit the token and reread storage independently.
const identityReadKeys=new Set(['platformUsers','processCustomRoles','processRoleTemplateOverrides','maintenanceMode']);
type IdentityReadContext={revision:number|null;manifest:string;bucket:Bucket|null;phase:'collect'|'reuse'|'disabled';raws:Map<string,string>};
const identityReadContexts=new WeakMap<object,IdentityReadContext>();
export function createIdentityReadToken(){const token=Object.freeze({});identityReadContexts.set(token,{revision:null,manifest:'',bucket:null,phase:'collect',raws:new Map()});return token;}
export function pinIdentityReadToken(token:object|undefined,revision:number,manifest:string,bucket:Bucket){
 const c=token&&identityReadContexts.get(token);if(!c)return;
 if(c.revision!==null&&(c.revision!==revision||c.manifest!==manifest||c.bucket!==bucket)){c.raws.clear();c.phase='disabled';}
 c.revision=revision;c.manifest=manifest;c.bucket=bucket;
}
export function allowIdentityReadReuse(token:object){
 const c=identityReadContexts.get(token);if(!c||c.phase!=='collect')return false;
 // Identity-only destinations have no other media/BOM dependencies. Opt out if
 // these raw values could introduce deferred-media I/O before the final fence.
 try{const override=JSON.parse(c.manifest).maintenanceMode;for(const raw of [...c.raws.values(),...(override===undefined?[]:[override])]){const normalized=JSON.stringify(JSON.parse(raw));if(/data:(?:image|video)\//.test(normalized)||normalized.includes('"__immutableBody"'))throw Error('NOT_REUSABLE');}}catch{c.raws.clear();c.phase='disabled';return false;}
 c.phase='reuse';return true;
}
async function readIdentityAggregate(bucket:Bucket,key:string,ref:Ref,token?:object,loadRaw=()=>read(bucket,ref)){
 if(!valid(ref))throw Error('Invalid immutable record reference');
 const c=token&&identityReadContexts.get(token),name=key+'\0'+ref.key+'\0'+ref.sha256;
 if(c?.phase==='reuse'&&c.bucket===bucket&&identityReadKeys.has(key)&&c.raws.has(name))return c.raws.get(name)!;
 const raw=await loadRaw();
 if(c?.phase==='collect'&&c.bucket===bucket&&identityReadKeys.has(key)){
  // Bound retained strings by UTF-16 code units, not UTF-8 bytes.
  if(raw.length>262144){c.raws.clear();c.phase='disabled';}else c.raws.set(name,raw);
 }
 return raw;
}
const allocationKeys=new Set(['qualityMasterControl','ipqcABMasterControl','ipqcCMasterControl','routineEquipmentControl']);
function checkedAllocation(value:unknown):AllocationIndex{
 if(!object(value)||value.version!==1||!['errors','items','equipment','categories'].every(k=>Array.isArray(value[k])&&(value[k] as unknown[]).every(row=>object(row)&&Object.values(row).every(v=>typeof v==='string'))))throw Error('Invalid allocation index');
 return value as AllocationIndex;
}
// Derived, immutable storage metadata. It is not a business snapshot or a new
// saved draft. Keep every historical/reserved number without loading photo/text
// bodies for each allocation. Original JSON remains in legacySources unchanged.
function allocationIndex(value:unknown,previous?:AllocationIndex):AllocationIndex{
 const result:AllocationIndex={version:1,errors:[],items:[],equipment:[],categories:[]},sets=new Map<string,Set<string>>();
 const add=(kind:keyof Omit<AllocationIndex,'version'>,row:Record<string,string>)=>{const key=JSON.stringify(row),seen=sets.get(kind)||new Set<string>();sets.set(kind,seen);if(!seen.has(key)){seen.add(key);(result[kind] as Record<string,string>[]).push(row);}};
 if(previous)for(const kind of ['errors','items','equipment','categories'] as const)for(const row of previous[kind])add(kind,row);
 function visit(v:unknown){if(reference(v))return;if(Array.isArray(v)){for(const item of v)visit(item);return;}if(!object(v))return;
  for(const [key,child]of Object.entries(v)){
   if(['errors','items','equipment','categories'].includes(key)&&Array.isArray(child))for(const row of child.filter(object)){
    const names=key==='equipment'?['assetCode','pieceMark']:key==='categories'?['code']:key==='errors'?['id','code','category','line']:['code','checkNo','errorId'];
    const projected=Object.fromEntries(names.filter(name=>typeof row[name]==='string').map(name=>[name,row[name] as string]));
    if(key==='equipment'?!!projected.assetCode&&!!projected.pieceMark:!!projected.code||!!projected.checkNo)add(key as keyof Omit<AllocationIndex,'version'>,projected);
   }
   if(key==='groups'&&Array.isArray(child))for(const group of child.filter(object))if(typeof group.categoryCode==='string'&&group.categoryCode)add('categories',{code:group.categoryCode});
   visit(child);
  }
 }visit(value);return result;
}
export async function encodeRecordValues(bucket:Bucket,values:Record<string,string>,previous?:RecordStorage,updatedModels?:Map<string,unknown>){
 if(previous?.partial)throw Error('Partial read cannot be saved');
 return encodeRecordValuesCore(bucket,values,previous,updatedModels);
}
// Private encoding primitive. The ordinary writer above always rejects partial
// state; the FQC overlay below supplies a server-issued, single-target handle.
async function encodeRecordValuesCore(bucket:Bucket,values:Record<string,string>,previous?:RecordStorage,updatedModels?:Map<string,unknown>){
 const refs:Record<string,Ref>={},allocations:Record<string,Ref>={...previous?.envelope.__processRecords.allocations},legacySources:Record<string,Ref>=previous?.envelope.__processRecords.legacySources||{},written=new Set<string>(),known=new Set(previous?.known||[]);
 const put=async(raw:string)=>{const sha256=await hash(raw),ref={key:prefix+sha256+'.json',sha256};if(!written.has(sha256)&&!known.has(sha256)){await bucket.put(ref.key,raw,{httpMetadata:{contentType:'application/json'}});written.add(sha256);}return ref;};
 const bodies=new WeakMap<object,Ref>();
 const putBody=async(value:object)=>{let ref=bodies.get(value);if(!ref){ref=await put(JSON.stringify(value));bodies.set(value,ref);}return ref;};
 let replaced=false;
 async function visit(v:unknown,parent='',equipmentModule=false):Promise<unknown>{
  if(reference(v)){if(!known.has(v.__immutableBody.sha256))throw Error('Untrusted immutable record reference');return v;}
  if(Array.isArray(v)){
   const next=[];
   for(const item of v)next.push(item!==null&&typeof item==='object'?await visit(item,parent==='versions'?'equipment-version':'',equipmentModule):item);
   return next;
  }
  if(object(v)){const next:Record<string,unknown>={};for(const [k,value]of Object.entries(v)){
    // All snapshots are immutable objects; their selection is handled on read.
    if(k==='active'&&Array.isArray(v.versions)&&value&&typeof value==='object'){
      const active:Record<string,unknown>={};for(const [scope,content]of Object.entries(value)){if(reference(content)){if(!known.has(content.__immutableBody.sha256))throw Error('Untrusted immutable record reference');active[scope]=content;}else {replaced=true;active[scope]={__immutableBody:await putBody(content as object)};}}next[k]=active;
    }else if((['snapshot','content','before','working'].includes(k)||equipmentModule&&parent==='equipment-version'&&['equipment','groups','categories','subcategories','issues'].includes(k))&&value&&typeof value==='object'){
      if(reference(value)){if(!known.has(value.__immutableBody.sha256))throw Error('Untrusted immutable record reference');next[k]=value;}
      else {replaced=true;next[k]={__immutableBody:await putBody(value)};}
    }else next[k]=value!==null&&typeof value==='object'?await visit(value,k,equipmentModule):value;
   }return next;
  }return v;
 }
 for(const [key,value]of Object.entries(values)){
  if(!updatedModels?.has(key)&&previous?.originalValues[key]===value){refs[key]=previous.envelope.__processRecords.values[key];continue;}
  if(typeof value!=='string')throw Error('Invalid shared-state value');
  if(!previous)legacySources[key]=await put(value);
  // Trusted request-local models avoid expanding all live aliases into a JSON
  // string and parsing independent copies immediately before record encoding.
  const parsed=updatedModels?.has(key)?updatedModels.get(key):JSON.parse(value);
  if(allocationKeys.has(key)){
   const priorRef=allocations[key],prior=previous?.allocations.get(key)||(priorRef?checkedAllocation(JSON.parse(await read(bucket,priorRef))):undefined);
   if(priorRef)known.add(priorRef.sha256);
   // Older records manifests have no index. Do not manufacture a partial index
   // from a deferred model; allocation requests use full-history compatibility.
   const hasDeferred=(v:unknown):boolean=>reference(v)||Array.isArray(v)&&v.some(hasDeferred)||object(v)&&Object.values(v).some(hasDeferred);
   const deferred=hasDeferred(parsed);
   if(prior||!deferred)allocations[key]=await put(JSON.stringify(allocationIndex(parsed,prior)));
  }
  replaced=false;
  const compact=await visit(parsed,'',key==='routineEquipmentControl');
  refs[key]=await put(!replaced&&!updatedModels?.has(key)?value:JSON.stringify(compact));
 }
 return JSON.stringify({__processRecords:{version:1,values:refs,legacySources,...(Object.keys(allocations).length?{allocations}:{})},platformUsers:values.platformUsers,...(values.maintenanceMode!==undefined?{maintenanceMode:values.maintenanceMode}:{})});
}
// Request-local FQC I/O overlap. Keep decoding, SHA/JSON checks and failures in
// manifest order; never retain content across snapshots or authorization phases.
type StoredObject = {text():Promise<string>;body?:{cancel():Promise<unknown>}}|null;
type Outcome = {ok:true;value:StoredObject}|{ok:false;error:unknown};

function aggregateReadAhead(bucket:Bucket, entries:[string,Ref][], valid:(ref:unknown)=>boolean) {
  const pending = new Map<number,Promise<Outcome>>();
  let closed = false;
  function start(index:number) {
    if (closed || pending.has(index) || !entries[index] || !valid(entries[index][1])) return;
    const request:Promise<Outcome> = Promise.resolve().then(()=>bucket.get(entries[index][1].key))
      .then(value=>({ok:true,value}),error=>({ok:false,error}));
    pending.set(index,request);
  }
  return {
    async get(index:number) {
      if (closed || !entries[index] || !valid(entries[index][1])) throw Error('Invalid immutable record reference');
      // At most five aggregate GETs/streams, and no speculative
      // text, SHA or JSON allocation for the next (possibly large) aggregate.
      if (!pending.has(index)) {
        const keys=new Set<string>();
        // Stop at malformed or repeated refs: a later observation of the same
        // object cannot mask an earlier transient fault. No selected key is
        // skipped, and current text/body decoding still finishes in order.
        for(let next=index;next<Math.min(index+5,entries.length);next++){
          const ref=entries[next][1];
          if(!valid(ref)||keys.has(ref.key))break;
          keys.add(ref.key);start(next);
        }
      }
      const result = await pending.get(index)!;
      pending.delete(index);
      if (!result.ok) throw result.error;
      return result.value;
    },
    close() {
      closed = true;
      for (const request of pending.values()) {
        // Do not wait for a slow speculative GET before reporting the earlier
        // failure. Release its stream when it arrives; cleanup cannot mask it.
        void request.then(async result=>{if(result.ok&&result.value?.body)await result.value.body.cancel();}).catch(()=>{});
      }
      pending.clear();
    }
  };
}

export async function decodeRecordValues(bucket:Bucket,envelope:Envelope,options:RecordRead={}){
 return decodeRecordValuesCore(bucket,envelope,options);
}
// Only the dedicated FQC mutation reader may supply a body hydration boundary.
async function decodeRecordValuesCore(bucket:Bucket,envelope:Envelope,options:RecordRead={},bodyKeys?:ReadonlySet<string>,validateHydrated?:(raw:string)=>void,linesOwnerWrite=false){
 if(envelope.__processRecords?.version!==1||!envelope.__processRecords.values||Array.isArray(envelope.__processRecords.values))throw Error('Invalid record manifest');
 const values:Record<string,string>={},known=new Set<string>(),cache=new Map<string,unknown>(),models=new Map<string,unknown>(),allocations=new Map<string,AllocationIndex>();
 const allocationRef=options.allocationKey?envelope.__processRecords.allocations?.[options.allocationKey]:null;
 if(allocationRef){known.add(allocationRef.sha256);allocations.set(options.allocationKey!,checkedAllocation(JSON.parse(await read(bucket,allocationRef))));}
 // These legacy parsers validate/normalize every version snapshot. Keep those
 // snapshots hydrated until their adapters support trusted lazy projections;
 // never skip their validation merely to report lower memory consumption.
 const fullVersionReaders=new Set(['qualityMasterControl','iqcMasterControl','ipqcCMasterControl','ipqcABMasterControl','routineEquipmentControl']);
 let deferVersions=true, readingMaster=false;
 // Bound to object identities in this request's verified compact master root. A
 // hash shared with the active workflow still hydrates wherever it is required.
 const archivedBodies=linesOwnerWrite?new WeakSet<object>():undefined;
 function retainOtherOwnerHistory(master:unknown){
  if(!archivedBodies||!object(master)||!hasIndependentMasterLines(master))return;
  const flows=object(master.workflowScopes)?master.workflowScopes:{};
  const originalOwners=['AB','C','PROCESS'];
  const retain=(body:unknown)=>{if(reference(body))archivedBodies.add(body);};
  for(const owner of originalOwners){
   const flow=flows[owner];
   if(!object(flow)||flow.scope!=='master:'+owner)continue;
   if(Array.isArray(flow.saves))for(const save of flow.saves)if(object(save))retain(save.content);
   if(Array.isArray(flow.cases))for(const item of flow.cases){
    if(object(item)&&['approved','withdrawn','returned'].includes(String(item.status))){retain(item.content);retain(item.before);}
   }
  }
  if(Array.isArray(master.versions))for(const version of master.versions){
   if(object(version)&&originalOwners.includes(String(version.scope))&&version.status==='superseded')retain(version.snapshot);
  }
 }
 async function body(ref:Ref){
  known.add(ref.sha256);
  if(!cache.has(ref.sha256)){
   const raw=await read(bucket,ref);
   try{cache.set(ref.sha256,JSON.parse(raw));}
   catch(error){options.onInvalidBodyJson?.();throw error;}
  }
  options.chargeBodyUse?.(ref.key);
  return cache.get(ref.sha256);
 }
 async function visit(v:unknown,parent='',activeIds:string[]=[],inheritedDeferred=false):Promise<unknown>{
  if(reference(v)){if(inheritedDeferred||archivedBodies?.has(v)){known.add(v.__immutableBody.sha256);return v;}return body(v.__immutableBody);}
  if(Array.isArray(v)){const next=[];for(const item of v){if(!object(item)){next.push(item);continue;}
     const row={...item},deferred=inheritedDeferred||options.deferHistory&&(
      parent==='versions'&&deferVersions&&!['draft','pending','pending-test'].includes(typeof row.status==='string'?row.status:'')&&!activeIds.includes(typeof row.id==='string'?row.id:'')&&row.id!==options.versionId||
      parent==='cases'&&row.status!=='pending'&&row.id!==options.caseId||
      parent==='saves'&&row.id!==options.saveId);
    for(const key of Object.keys(row))if(reference(row[key])){known.add(row[key].__immutableBody.sha256);if(!deferred&&!archivedBodies?.has(row[key]))row[key]=await body(row[key].__immutableBody);}else if(row[key]!==null&&typeof row[key]==='object')row[key]=await visit(row[key],key,activeIds,!!deferred);
    next.push(row);
   }return next;}
  if(object(v)){const next:Record<string,unknown>={},active=object(v.active)?v.active:{},ids=typeof v.activeVersionId==='string'?[v.activeVersionId]:Array.isArray(v.versions)&&v.active?v.versions.filter(object).filter(row=>{const source=typeof row.scope==='string'?active[row.scope]:null;return reference(row.snapshot)&&reference(source)&&row.snapshot.__immutableBody.sha256===source.__immutableBody.sha256;}).map(row=>typeof row.id==='string'?row.id:''):activeIds;
   // Legacy readers still consume version snapshots directly. Only adopted
   // scopes have the authorized on-demand history endpoint needed for laziness.
    if(Array.isArray(v.versions))for(const row of v.versions.filter(object)){
    const adopted=!!v.workflow||(typeof row.scope==='string'&&object(v.workflowScopes)&&!!v.workflowScopes[row.scope]);
    // Matching active and approved content can have different immutable hashes
    // (for example, a legacy writer reordered object properties). Compare all
    // approvals after hydration, retaining the normal archival policy for dependencies.
    const mixedApproval=readingMaster&&parent===''&&Object.hasOwn(v,'linesDraftLayout')&&row.status==='approved';
    if((!adopted||mixedApproval)&&typeof row.id==='string'&&!ids.includes(row.id))ids.push(row.id);
   }
    for(const [key,value]of Object.entries(v))next[key]=value!==null&&typeof value==='object'?await visit(value,key,ids,inheritedDeferred):value;
    return next;}return v;
 }
 // Prefetch only adjacent selected identity aggregates, never token reads.
 // GET metadata may overlap; speculative text/SHA is limited to two provider-
 // sized objects <=256KiB each. Large/unknown sizes consume text in old order.
 const entries=Object.entries(envelope.__processRecords.values).filter(([key])=>!options.keys||options.keys.includes(key)||(options.includeProcessEditors&&key.startsWith('processEditor:')));
 type StoredObject=Awaited<ReturnType<Bucket['get']>>;
 type Outcome<T>={ok:true;value:T}|{ok:false;error:unknown};
 const settle=<T,>(promise:Promise<T>):Promise<Outcome<T>>=>promise.then(value=>({ok:true,value}),error=>({ok:false,error}));
 const unwrap=<T,>(result:Outcome<T>):T=>{if(!result.ok)throw result.error;return result.value;};
 const small=(value:StoredObject)=>!!value&&Number.isSafeInteger(value.size)&&value.size!>=0&&value.size!<=262144;
 async function consume(value:StoredObject,ref:Ref){if(!value)throw Error('Immutable record missing');const raw=await value.text();if(await hash(raw)!==ref.sha256)throw Error('Immutable record corrupt');return raw;}
 // The bootstrap's first, identity-only pass may overlap GET headers. Keep
 // SHA validation and token collection in manifest order, and never prefetch a
 // cache hit during the selected pass. Unpinned and mixed token reads stay serial.
 const token=options.identityReadToken,context=token&&identityReadContexts.get(token);
 const collecting=context?.phase==='collect'&&context.bucket===bucket&&
   entries.every(([key])=>identityReadKeys.has(key)||key==='processAccessControl');
 const readAhead=options.aggregateReadAhead&&(!token||collecting)?aggregateReadAhead(bucket,entries,valid):null;
 let pendingIdentity:{key:string;ref:Ref;object:Promise<Outcome<StoredObject>>;raw?:Promise<Outcome<string>>;released?:boolean}|undefined;
 async function aggregate(index:number){
  const [key,ref]=entries[index];
  if(token)return readIdentityAggregate(bucket,key,ref,token,readAhead?async()=>consume(await readAhead.get(index),ref):undefined);
  if(readAhead)return consume(await readAhead.get(index),ref);
  if(pendingIdentity?.key===key){const pending=pendingIdentity;pendingIdentity=undefined;const object=await pending.object;return pending.raw?unwrap(await pending.raw):consume(unwrap(object),ref);}
  const next=entries[index+1];
  if(identityReadKeys.has(key)&&valid(ref)&&next&&identityReadKeys.has(next[0])&&valid(next[1])){
   const current=settle(Promise.resolve().then(()=>bucket.get(ref.key)));pendingIdentity={key:next[0],ref:next[1],object:settle(Promise.resolve().then(()=>bucket.get(next[1].key)))};
   const first=unwrap(await current);
   if(small(first)){
    const pending=pendingIdentity;
    // Never delay the first text/SHA/failure on a slow second GET. Metadata
    // admission for speculative second text is independent and rejection-safe.
    void pending.object.then(second=>{if(!pending.released&&second.ok&&small(second.value))pending.raw=settle(consume(second.value,next[1]));}).catch(()=>{});
   }
   return consume(first,ref);
  }
  return read(bucket,ref);
 }
 function releasePendingIdentity(){
  const pending=pendingIdentity;pendingIdentity=undefined;
  // A late GET or cleanup rejection cannot replace the original traversal
  // failure. No additional fetch/write; release an unused provider stream.
  if(pending){pending.released=true;void pending.object.then(async result=>{if(result.ok&&result.value?.body)await result.value.body.cancel();}).catch(()=>{});}
 }
 // Serial module loading bounds transient allocation. Per-request body sharing
 // avoids duplicate R2 reads; no bucket handles/content survive a request.
 try{for(let index=0;index<entries.length;index++){const [key,ref]=entries[index];deferVersions=key===options.allocationKey&&!allocationRef?false:!fullVersionReaders.has(key)||options.modelKey===key||!!options.deferDependencyHistory&&key!==options.modelKey;const original=await aggregate(index);
  // Preserve the original manifest traversal/error order: required bodies are
  // hydrated before consuming the next aggregate text. FQC may prefetch that
  // next GET, but never its text/validation. Excluded bodies alone are
  // the approved fault-policy change; aggregate SHA/JSON still fail closed.
  if(bodyKeys&&!bodyKeys.has(key)){if(original.includes('"__immutableBody"'))JSON.parse(original);continue;}
  known.add(ref.sha256);const raw=options.projectValue?await options.projectValue(key,original):original;
  if(raw===undefined)continue;
  readingMaster=key==='masterDataControl'&&!options.effectiveOnly&&!options.projectValue;
  if((key===options.modelKey||options.readOnlyModelKeys?.includes(key))&&!options.effectiveOnly&&!options.projectValue){const parsed=JSON.parse(raw);
   if(linesOwnerWrite&&key==='masterDataControl')retainOtherOwnerHistory(parsed);
   models.set(key,await visit(parsed,'',[],options.metadataOnlyModel===true&&key===options.modelKey));values[key]=raw;}
  else values[key]=options.effectiveOnly?JSON.stringify(await visit(effectiveDeliveryValue(JSON.parse(raw),key))):raw.includes('"__immutableBody"')?JSON.stringify(await visit(JSON.parse(raw))):raw;
  // Private FQC authority validation must run before an inline maintenance
  // overlay can replace the hydrated aggregate. Other readers are unchanged.
  validateHydrated?.(values[key]);
 }}finally{readAhead?.close();releasePendingIdentity();}
 if(envelope.maintenanceMode!==undefined)values.maintenanceMode=envelope.maintenanceMode;
  return{values,recordStorage:{envelope,originalValues:{...values},known,partial:!!options.metadataOnlyModel||!!options.readOnlyModelKeys||!!bodyKeys||!!options.keys||!!options.effectiveOnly||!!options.projectValue,models,allocations} satisfies RecordStorage};
}

// Prepare only the IQC calendar target. Keep other modules' immutable refs
// intact. The general encoder continues to reject partial state writes.
export async function prepareRoutineIqcStart(bucket:Bucket,raw:string,authority:string[],
 projectMaster:(raw:string,values:Record<string,string>)=>string){
 const selected=await prepareRoutineStart(bucket,raw,'routineIqcControl',{keys:[...authority,'routineIqcControl'],aggregateReadAhead:true});
 if(!selected)return null;
 const master=await decodeRecordValues(bucket,JSON.parse(raw),{keys:['iqcMasterControl'],
  projectValue:(_key,value)=>projectMaster(value,selected.values)});
 return {...selected,values:{...selected.values,...master.values}};
}

// Legacy routine schedules consume the effective AB product catalog. Page-v1
// resolves both AB and LINES approvals and their unique version identities.
export function routineFqcStartMaster(raw:string){
 const master=JSON.parse(raw);
 if(!object(master)||'pageDraftLayout' in master||!object(master.active))return raw;
 const active=master.active,ab=active.AB;
 if(Object.keys(active).some(key=>key.includes('.'))||!object(ab)||(!Array.isArray(ab.products)&&!reference(ab)))return raw;
 return JSON.stringify({active:{AB:ab}});
}

export function prepareRoutineFqcStart(bucket:Bucket,raw:string,action:'configure'|'generate'='configure'){
 const keys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','routineFqcEnabled','routineFqcControl','qualityMasterControl','masterDataControl'];
 return prepareRoutineStart(bucket,raw,'routineFqcControl',{keys,aggregateReadAhead:true,projectValue:(key,raw)=>{
  if(key==='masterDataControl')return routineFqcStartMaster(raw);
  if(key!=='qualityMasterControl')return raw;
  const lib=JSON.parse(raw)?.libraries?.fqc;
  if(!Array.isArray(lib?.versions))return raw;
  const versions=lib.versions.filter((v:{id:string;status:string})=>v.id===lib.activeVersionId&&v.status==='approved');
  return JSON.stringify({libraries:{fqc:{activeVersionId:lib.activeVersionId,versions}}});
 }},action==='generate');
}

// Retirement advances the routine revision only. No catalog or document from
// another module is a dependency of this single-key canonical overlay.
export function prepareFirstStartRetirement(bucket:Bucket,raw:string,scope:'fqc'|'iqc'){
 const key=scope==='fqc'?'routineFqcControl':'routineIqcControl';
 return prepareRoutineStart(bucket,raw,key,{keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','routineFqcEnabled',key],aggregateReadAhead:true});
}

async function canonicalOverlayEnvelope(raw:string){
 const original:Envelope=JSON.parse(raw), manifest=original.__processRecords;
 if(!manifest)return null;
 // Only the canonical records-v1 writer's envelope can be overlaid. Older or
 // extended envelopes and divergent mirrors retain the existing full writer.
 if(!object(original)||Object.keys(original).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||
   !object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','allocations','legacySources'].includes(k))||
   !object(manifest.values)||!object(manifest.legacySources)||!valid(manifest.values.platformUsers)||
   typeof original.platformUsers!=='string'||await hash(original.platformUsers)!==manifest.values.platformUsers.sha256)return null;
 const maintenance=manifest.values.maintenanceMode;
 if(maintenance!==undefined||original.maintenanceMode!==undefined){
   if(!valid(maintenance)||typeof original.maintenanceMode!=='string'||await hash(original.maintenanceMode)!==maintenance.sha256)return null;
 }
 for(const refs of [manifest.values,manifest.allocations,manifest.legacySources]){
   if(refs!==undefined&&(!object(refs)||!Object.values(refs).every(valid)))throw Error('Invalid record manifest');
 }
 return original;
}

// A narrow, single-use writer owning only the mold ledger reference at the pinned
// application revision. In particular, it cannot sync a master or change an auth
// record. Reject unproven inline/chunk/snapshot formats, never migrate them here.
export async function prepareMoldInspectionRecords(bucket:Bucket,row:{revision:number;values:string}){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const manifest=original.__processRecords,ledgerKey='moldInspectionLedger';
 const selected=await decodeRecordValuesCore(bucket,original,{keys:[ledgerKey],aggregateReadAhead:true});
 let consumed=false;
 return {
  ledger:selected.values[ledgerKey],
  async encode(ledger:string){
   if(consumed)throw Error('Mold inspection write already consumed');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[ledgerKey]:ledger},selected.recordStorage));
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[ledgerKey]:encoded.__processRecords.values[ledgerKey]}}});
  },
 };
}

// Calibration changes its ledger and two derived top-level equipment fields.
// Its owned writer cannot replace an equipment version, another module, or an allocation index.
export async function preparePieceCalibrationRecords(bucket:Bucket,row:{revision:number;values:string},documentMaster?:(raw:string)=>string){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const manifest=original.__processRecords,masterKey='routineEquipmentControl',ledgerKey='pieceCalibrationLedger';
 // Older records without an equipment index keep their existing full-writer behavior.
 if(!manifest.values[masterKey]||!manifest.allocations?.[masterKey])return null;
 const selected=await decodeRecordValuesCore(bucket,original,{keys:[...identityReadKeys,'processAccessControl',masterKey,ledgerKey],aggregateReadAhead:true,
  ...(documentMaster&&{projectValue:(key:string,raw:string)=>key===masterKey?documentMaster(raw):raw})});
 let consumed=false;
 return {
  state:{revision:row.revision,values:selected.values},
  async standardAggregate(key:'qualityMasterControl'|'iqcMasterControl'|'ipqcCMasterControl'|'ipqcABMasterControl'){
   const ref=manifest.values[key];
   return ref?read(bucket,ref):undefined;
  },
  async encode(ledger:string,fields:{calibrationApprovedDates?:unknown;calibrationUnavailable?:unknown}|null){
   if(consumed)throw Error('Calibration write already consumed');
   consumed=true;
   const replacements:Record<string,Ref>={};
   if(fields){
    // Verify the existing index as the full writer does; date and eligibility fields do not allocate IDs.
    checkedAllocation(JSON.parse(await read(bucket,manifest.allocations![masterKey])));
    const source=JSON.parse(await read(bucket,manifest.values[masterKey]));
    for(const key of ['calibrationApprovedDates','calibrationUnavailable'] as const){
     if(fields[key]===undefined)delete source[key];else source[key]=fields[key];
    }
    const raw=JSON.stringify(source),sha256=await hash(raw),key=prefix+sha256+'.json';
    if(sha256!==manifest.values[masterKey].sha256){
     const reference={key,sha256};
     const existing=await bucket.get(key);
     if(existing){if(await existing.text()!==raw)throw Error('Immutable record corrupt');}
     else await bucket.put(key,raw,{httpMetadata:{contentType:'application/json'}});
     replacements[masterKey]=reference;
    }
   }
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[ledgerKey]:ledger},selected.recordStorage));
   replacements[ledgerKey]=encoded.__processRecords.values[ledgerKey];
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,...replacements}}});
  }
 };
}

async function prepareRoutineStart(bucket:Bucket,raw:string,key:'routineIqcControl'|'routineFqcControl',options:RecordRead,calendarGeneration=false){
 const original=await canonicalOverlayEnvelope(raw);
 if(!original)return null;
 const manifest=original.__processRecords;
 if(calendarGeneration){
  // Inspect the control covered by this exact shared_state revision before
  // selecting calendar dependencies. Legacy/page layouts retain their reader.
  const ref=manifest.values[key];
  if(!ref)return null;
  const control=JSON.parse(await read(bucket,ref));
  if(!object(control)||control.schemaVersion!==1||'pageDraftLayout' in control||'page' in control||
    !object(control.calendarPolicy)||control.calendarPolicy.version!==2||
    !Array.isArray(control.jobs)||!Array.isArray(control.documents)||!Array.isArray(control.cases))return null;
 }
 const selected=await decodeRecordValuesCore(bucket,original,options);
 let consumed=false;
 return {values:selected.values,async encode(control:string){
   if(consumed||/"__(?:immutableBody|liveContent)":/.test(control))throw Error('Invalid routine start encoding');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:control},selected.recordStorage));
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:encoded.__processRecords.values[key]}}});
 }};
}

// The PROCESS master owns its versioned control and the approved catalog mirror.
// Retain all other manifest entries by reference under the route's revision CAS.
// A replacement is an ordinary guarded Save on exactly one quality owner.
// The canonical manifest, including all sibling references, stays pinned to the D1 CAS.
export async function prepareEquipmentTransfer(bucket:Bucket,row:{revision:number;values:string},key:string){
 const targets=['qualityMasterControl','iqcMasterControl','ipqcABMasterControl','ipqcCMasterControl'];
 if(!targets.includes(key))throw Error('Invalid equipment transfer owner');
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original||!original.__processRecords.values[key])return null;
 const manifest=original.__processRecords;
 const keys=[...identityReadKeys,'processAccessControl','routineEquipmentControl',key];
 if(key!=='iqcMasterControl')keys.push('masterDataControl');
 const selected=await decodeRecordValues(bucket,original,{keys,modelKey:key,deferHistory:true,
   deferDependencyHistory:true,aggregateReadAhead:true,
   ...(['ipqcABMasterControl','ipqcCMasterControl'].includes(key)?{allocationKey:key}:{})});
 let consumed=false;
 return {state:{revision:row.revision,...selected},async encode(model:unknown){
   if(consumed||!object(model))throw Error('Invalid equipment transfer mutation');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:selected.values[key]},
     selected.recordStorage,new Map([[key,model]])));
   const updated=encoded.__processRecords;
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:updated.values[key]},
     ...(updated.allocations?.[key]?{allocations:{...manifest.allocations,[key]:updated.allocations[key]}}:{})}});
 }};
}

export async function prepareProcessMasterWrite(bucket:Bucket,row:{revision:number;values:string},caseId?:string){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const key='masterDataControl',mirror='processMasterData',manifest=original.__processRecords;
 const selected=await decodeRecordValues(bucket,original,{keys:[...identityReadKeys,'processAccessControl',key],
   modelKey:key,deferHistory:true,deferDependencyHistory:true,caseId});
 let consumed=false;
 return {state:{revision:row.revision,...selected},async encode(model:unknown){
   if(consumed||!object(model)||!object(model.active)||!object(model.active.PROCESS))throw Error('Invalid PROCESS master write');
   consumed=true;
   const owned={[key]:selected.values[key]??'null',[mirror]:JSON.stringify(model.active.PROCESS)};
   const updated:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,owned,selected.recordStorage,new Map([[key,model]])));
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,...updated.__processRecords.values}}});
 }};
}

// Private first-use intake only inserts stage rows, appends photo positions,
// or fences a known uncommitted write. It must not load unrelated business
// aggregates (for example a large BOM) or publish a PROCESS mirror.
export async function preparePrivateProcessDraftWrite(bucket:Bucket,row:{revision:number;values:string},metadataOnly=false){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const key='masterDataControl',manifest=original.__processRecords;
 if(!manifest.values[key]||manifest.allocations?.[key])return null;
 const selected=await decodeRecordValues(bucket,original,{keys:[...identityReadKeys,'processAccessControl',key],
   modelKey:key,deferHistory:true,deferDependencyHistory:true,metadataOnlyModel:metadataOnly});
 const model=selected.recordStorage.models.get(key);
 if(!object(model)||model.rebuildFirstUse!=='private-empty-v1'||!object(model.active)||!object(model.active.PROCESS)||
    Object.keys(model.active.PROCESS).length)return null;
 let consumed=false;
 return {state:{revision:row.revision,...selected},async encode(next:unknown){
   if(consumed||next!==model||!object(model.active)||!object(model.active.PROCESS)||Object.keys(model.active.PROCESS).length)
    throw Error('Invalid private PROCESS draft write');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:selected.values[key]??'null'},
    selected.recordStorage,new Map([[key,next]])));
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:encoded.__processRecords.values[key]}}});
 }};
}

// AB/C catalog review owns only this manifest entry when the saved target
// retains every external reference identity and needs no PROCESS transition.
// Submit/approval retain full master history. Withdraw/return retain the ordinary
// writer's deferred history and hydrate the selected case for its decision.
export async function prepareCatalogReview(bucket:Bucket,row:{revision:number;values:string},closingCaseId?:string){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const key='masterDataControl',manifest=original.__processRecords;
 const selected=await decodeRecordValues(bucket,original,{keys:[...identityReadKeys,'processAccessControl',key],modelKey:key,
   ...(closingCaseId?{deferHistory:true,caseId:closingCaseId}:{})});
 let consumed=false;
 return {state:{revision:row.revision,...selected},async encode(model:unknown){
   if(consumed||!object(model)||!object(model.active))throw Error('Invalid catalog review');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:selected.values[key]},selected.recordStorage,new Map([[key,model]])));
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:encoded.__processRecords.values[key]}}});
 }};
}

// The first Begin is additive. Read the original index, preserve every historical
// slot as stored, and open only the bodies that prove today's three approvals.
const originalMasterScopes=['AB','C','PROCESS'];
const firstUseMaster='masterDataControl';
const firstUseAuth=[...identityReadKeys,'processAccessControl'];
const firstUseUnavailable=():never=>{throw new DraftConflict('MASTER_PAGE_CUTOVER_REQUIRED',409);};
function firstUseShape(root:unknown): asserts root is {active:Record<string,unknown>;versions:Record<string,unknown>[];workflowScopes?:Record<string,unknown>;[k:string]:unknown}{
 if(!object(root)||!object(root.active)||!Array.isArray(root.versions)||!root.versions.every(object)||
    Object.hasOwn(root,'workflowScopes')&&!object(root.workflowScopes))firstUseUnavailable();
}
function currentStoredBody(value:unknown){
 if(!reference(value)||Object.keys(value.__immutableBody).length!==2)return firstUseUnavailable();
 return value.__immutableBody;
}
const oversizedFirstUseProbe=Symbol('unclassified oversized master');
function firstUseRecordBudget(bucket:Bucket){
 const cache=new Map<string,string>();let bytes=0;
 async function get(ref:Ref,probeLayout=false){
  if(!valid(ref)||Object.keys(ref).length!==2)return firstUseUnavailable();
  const hit=cache.get(ref.key);if(hit!==undefined)return hit;
  if(cache.size>=48)return firstUseUnavailable();
  const object=await bucket.get(ref.key);if(!object)return firstUseUnavailable();
  const fits=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=4*1024**2&&bytes+n<=16*1024**2;
  if(object.size!==undefined&&!fits(object.size)){
   void object.body?.cancel().catch(()=>{});if(probeLayout)throw oversizedFirstUseProbe;return firstUseUnavailable();
  }
  const raw=await object.text(),n=encoder.encode(raw).length;
  if(probeLayout&&!fits(n))throw oversizedFirstUseProbe;
  if(!fits(n)||object.size!==undefined&&n!==object.size||await hash(raw)!==ref.sha256)return firstUseUnavailable();
  cache.set(ref.key,raw);bytes+=n;return raw;
 }
 return get;
}
// Reuse the verified per-request limits for on-demand checks of approval evidence.
export const boundedImmutableRecords=firstUseRecordBudget;
function hasStoredMarker(value:unknown):boolean{
 if(!value||typeof value!=='object')return false;
 if(['__immutableBody','__immutableComponents','__liveContent','__processRecords','__processR2','__processChunks'].some(key=>Object.hasOwn(value,key)))return true;
 return Object.values(value).some(hasStoredMarker);
}
function validFirstUseCompact(value:unknown):boolean{
 if(!value||typeof value!=='object')return true;
 if(Object.hasOwn(value,'__immutableBody'))return !!currentStoredBody(value);
 if(['__immutableComponents','__liveContent','__processRecords','__processR2','__processChunks'].some(key=>Object.hasOwn(value,key)))return false;
 return Object.values(value).every(validFirstUseCompact);
}
async function newFirstUseRecord(bucket:Bucket,value:unknown){
 const raw=JSON.stringify(value),bytes=encoder.encode(raw).length;
 if(bytes>4*1024**2)return firstUseUnavailable();
 const sha256=await hash(raw),ref={key:prefix+sha256+'.json',sha256};
 // A pre-existing key is reusable only if the stored bytes actually match.
 // A concurrent creator may win the conditional put; verify its bytes too.
 const existing=await bucket.get(ref.key);
 if(existing){
  if(existing.size!==undefined&&existing.size!==bytes){void existing.body?.cancel().catch(()=>{});return firstUseUnavailable();}
  if(await existing.text()!==raw)return firstUseUnavailable();
 }else{
  await bucket.put(ref.key,raw,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
  const saved=await bucket.get(ref.key);
  if(!saved||saved.size!==undefined&&saved.size!==bytes){void saved?.body?.cancel().catch(()=>{});return firstUseUnavailable();}
  if(await saved.text()!==raw)return firstUseUnavailable();
 }
 return ref;
}
export async function prepareCurrentLinesFirstUse(bucket:Bucket,row:{revision:number;values:string}){
 if(!Number.isSafeInteger(row.revision)||row.revision<0||row.revision>=Number.MAX_SAFE_INTEGER)return firstUseUnavailable();
 // Null delegates to the established-owner adapter, which requires a real
 // marker. Unsupported storage can never enable a virtual first-use owner.
 if(encoder.encode(row.values).length>4*1024**2)return null;
 const stored=JSON.parse(row.values),get=firstUseRecordBudget(bucket);
 if(!object(stored))return firstUseUnavailable();
 if(Object.hasOwn(stored,'__processR2')||Object.hasOwn(stored,'__processChunks'))return null;
 const records=Object.hasOwn(stored,'__processRecords');
 // Inspect the layout before any historical decoding or compatibility fallback.
 const head=records&&object(stored.__processRecords)&&object(stored.__processRecords.values)
  ?stored.__processRecords.values[firstUseMaster]:undefined;
 let raw:unknown;
 try{raw=records?(valid(head)?await get(head,true):firstUseUnavailable()):stored[firstUseMaster];}
 catch(error){if(error===oversizedFirstUseProbe)return null;throw error;}
 if(typeof raw!=='string')return firstUseUnavailable();
 if(encoder.encode(raw).length>4*1024**2)return null;
 const original=JSON.parse(raw);firstUseShape(original);
 let adopted=false;
 try{adopted=hasIndependentMasterLines(original);}catch{return firstUseUnavailable();}
 if(adopted){
  // Incomplete markers cannot force the generic reader to hydrate old history.
  const pages=original.pageDraftLayout==='page-v1'?['LINES','AB.catalog','C.catalog']:['LINES'];
  if(pages.some(owner=>!object(original.active[owner])||!original.versions.some(v=>v.scope===owner&&v.status==='approved')))return firstUseUnavailable();
  return null;
 }
 if(['linesDraftLayout','pageDraftLayout','page','legacyPageSources'].some(k=>Object.hasOwn(original,k))||
    Object.keys(original.active).some(s=>!originalMasterScopes.includes(s))||
    Object.keys(original.workflowScopes||{}).some(s=>!originalMasterScopes.includes(s))||
    original.versions.some(v=>!originalMasterScopes.includes(String(v.scope))))return firstUseUnavailable();
 const envelope=records?await canonicalOverlayEnvelope(row.values):null;
 if(records&&(!envelope||envelope.__processRecords.allocations?.[firstUseMaster]||!validFirstUseCompact(original))||
    !records&&(Object.keys(stored).some(k=>typeof stored[k]!=='string')||hasStoredMarker(original)))return firstUseUnavailable();
 const selections=originalMasterScopes.map(scope=>{
  const flow=original.workflowScopes?.[scope],approved=original.versions.filter(v=>v.scope===scope&&v.status==='approved');
  if(flow!==undefined&&(!object(flow)||!object(flow.active)))return firstUseUnavailable();
  const pinned=object(flow)&&object(flow.active)?flow.active.id:undefined;
  const matching=flow===undefined?approved:approved.filter(v=>v.id===pinned);
  if(matching.length!==1||!object(original.active[scope]))return firstUseUnavailable();
  return {scope,index:original.versions.indexOf(matching[0])};
 });
 const model=JSON.parse(raw) as typeof original;
 if(records){
  const parsed=new Map<string,unknown>();
  const open=async(slot:unknown)=>{
   const ref=currentStoredBody(slot);
   if(!parsed.has(ref.key)){
    const decoded=JSON.parse(await get(ref));if(!object(decoded)||hasStoredMarker(decoded))return firstUseUnavailable();
    parsed.set(ref.key,decoded);
   }
   return parsed.get(ref.key);
  };
  for(const {scope,index} of selections){
   model.active[scope]=await open(model.active[scope]);
   model.versions[index].snapshot=await open(model.versions[index].snapshot);
   const flow=model.workflowScopes?.[scope];
   if(object(flow)&&object(flow.active)){
    flow.active.content=await open(flow.active.content);
    flow.working=await open(flow.working);
    if(!Array.isArray(flow.cases))return firstUseUnavailable();
    const reviews=flow.cases.filter(c=>object(c)&&c.id===model.versions[index].id);
    if(reviews.length>1)return firstUseUnavailable();
    if(reviews.length){
     const reviewed=reviews[0];
     // Use this selected approval's already verified body. An unrelated
     // archive object cannot impersonate the immutable approved snapshot.
     if(!sameDraftValue(currentStoredBody(reviewed.content),currentStoredBody(original.versions[index].snapshot)))return firstUseUnavailable();
     reviewed.content=model.versions[index].snapshot;
    }
    const liveVersions=model.versions.filter(v=>v.scope===scope&&['draft','pending'].includes(String(v.status)));
    if(liveVersions.length>1)return firstUseUnavailable();
    if(scope==='PROCESS'){
     if(liveVersions.length){
      const draft=liveVersions[0],rawFlow=original.workflowScopes?.PROCESS;
      // The native open projection stores the very same working snapshot.
      // Reuse verified bytes; a different handle must never open an archive.
      if(!object(rawFlow)||draft.status!=='draft'||draft.id!=='shared-'+flow.generation||
         draft.baseVersionId!==flow.active.id||draft.revision!==flow.revision||flow.pendingId!==null||
         flow.saved!==null||!sameDraftValue(currentStoredBody(draft.snapshot),currentStoredBody(rawFlow.working)))return firstUseUnavailable();
      draft.snapshot=flow.working;
     }
     continue;
    }
    // Only matching open slots can prove live unrelated catalog work. Never
    // open historical saves, closed cases, linked PROCESS or attachment bodies.
    if(flow.saved!==null){
     if(!object(flow.saved)||typeof flow.saved.id!=='string'||!Array.isArray(flow.saves))return firstUseUnavailable();
     const savedId=flow.saved.id,archives=flow.saves.filter(s=>object(s)&&s.id===savedId);
     if(archives.length!==1)return firstUseUnavailable();
     flow.saved.content=await open(flow.saved.content);
     archives[0].content=await open(archives[0].content);
    }
    for(const version of liveVersions)version.snapshot=await open(version.snapshot);
    const pending=flow.cases.filter(c=>object(c)&&c.status==='pending');
    if(flow.pendingId===null?pending.length!==0:pending.length!==1||pending[0].id!==flow.pendingId||
       liveVersions[0]?.id!==flow.pendingId||Object.hasOwn(pending[0],'linkedProcess'))return firstUseUnavailable();
    for(const review of pending){
     review.content=await open(review.content);
     review.before=await open(review.before);
    }
   }
  }
 }
 const proof=JSON.stringify(model);
 const authValues:Record<string,string>={};
 let recordStorage:RecordStorage|undefined;
 if(envelope){
  // Keep normal authorization decoding and restrict its storage capability to
  // explicitly selected identity/policy roots and their genuine dependencies.
  const authBucket={...bucket,get:async(key:string)=>{
   const sha256=key.slice(prefix.length,-5),raw=await get({key,sha256});return {text:async()=>raw};
  }};
  const identity=await decodeRecordValues(authBucket,envelope,{keys:firstUseAuth,deferHistory:true});
  Object.assign(authValues,identity.values);recordStorage=identity.recordStorage;
  recordStorage.models.set(firstUseMaster,model);
 }else for(const key of firstUseAuth)if(typeof stored[key]==='string')authValues[key]=stored[key] as string;
 const state={revision:row.revision,values:{...authValues,[firstUseMaster]:raw},recordStorage};
 let consumed=false;
 return {state,expectedStoredValues:row.values,async encode(next:unknown){
  if(consumed)return firstUseUnavailable();consumed=true;firstUseShape(next);
  const prior=JSON.parse(proof),candidate=currentLinesFirstUse(prior);
  if(!candidate||!object(candidate.active)||!Array.isArray(candidate.versions)||next.linesDraftLayout!=='lines-v1'||
     !object(next.workflowScopes)||!object(next.workflowScopes.LINES))return firstUseUnavailable();
  const scope='LINES',flow=next.workflowScopes.LINES,baseline=candidate.versions.at(-1),
   own=next.versions.filter(v=>v.scope===scope),draft=own[1],approved=candidate.active.LINES;
  if(own.length!==2||!sameDraftValue(own[0],baseline)||!sameDraftValue(next.active.LINES,approved)||
     !object(baseline)||!object(flow.active)||flow.scope!=='master:LINES'||flow.schemaVersion!==3||
     flow.revision!==0||flow.active.id!==baseline.id||flow.baseId!==baseline.id||!sameDraftValue(flow.active.content,approved)||
     !sameDraftValue(flow.working,approved)||flow.saved!==null||flow.pendingId!==null||!Array.isArray(flow.saves)||flow.saves.length||
     !Array.isArray(flow.cases)||flow.cases.length||!object(flow.receipts)||Object.keys(flow.receipts).length!==1||
     draft?.id!=='shared-'+flow.generation||draft.status!=='draft'||draft.baseVersionId!==baseline.id||
     draft.revision!==0||!sameDraftValue(draft.snapshot,approved))return firstUseUnavailable();
  const [operationId]=Object.keys(flow.receipts);
  const seed={activeVersionId:baseline.id as string,versions:[]};
  const begin=parseBeginIdentity({action:'begin-v1',begin:{operationId,basis:beginBasis(seed)}});
  if(!begin||typeof flow.generation!=='string'||typeof draft.creatorId!=='string'||!draft.creatorId||
     prior.versions.some((v:Record<string,unknown>)=>v.id===draft.id))return firstUseUnavailable();
  const expectedFlow=createSharedDraft('master:LINES',approved,seed.activeVersionId,flow.generation);
  recordBegin({...seed,workflow:expectedFlow},begin,draft.creatorId,false);
  if(!sameDraftValue(flow,expectedFlow))return firstUseUnavailable();
  const restore={...next,active:{...next.active},versions:next.versions.filter(v=>v.scope!==scope),workflowScopes:{...next.workflowScopes}};
  Reflect.deleteProperty(restore,'linesDraftLayout');delete restore.active.LINES;delete restore.workflowScopes.LINES;
  if(!Object.hasOwn(prior,'workflowScopes'))Reflect.deleteProperty(restore,'workflowScopes');
  if(!sameDraftValue(restore,JSON.parse(proof)))return firstUseUnavailable();
  if(!envelope)return JSON.stringify({...stored,[firstUseMaster]:JSON.stringify(next)});
  const content={__immutableBody:await newFirstUseRecord(bucket,approved)};
  // Encode only two new version bodies (identical), the new active and the
  // empty first workflow. Every existing slot is copied from its compact source.
  const newRoot={...original,linesDraftLayout:'lines-v1',active:{...original.active,LINES:content},
   versions:[...original.versions,...own.map(v=>({...v,snapshot:content}))],
   workflowScopes:{...original.workflowScopes,LINES:{...flow,working:content,active:{...flow.active,content}}}};
  const newHead=await newFirstUseRecord(bucket,newRoot);
  return JSON.stringify({...envelope,__processRecords:{...envelope.__processRecords,
   values:{...envelope.__processRecords.values,[firstUseMaster]:newHead}}});
 }};
}

// An independent LINES command writes only the master root. All own versions,
// saves and cases remain fully hydrated for equality, ID and receipt checks.
// Protected catalog and PROCESS working, saved and pending bodies stay live.
export async function prepareLinesOwnerWrite(bucket:Bucket,row:{revision:number;values:string},needsEditor:(model:unknown)=>boolean){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const manifest=original.__processRecords,key='masterDataControl';
 // The current writer has no master allocation index. Let the compatibility
 // reader fully verify any older or extended index before admitting a write.
 if(!manifest.values[key]||manifest.allocations?.[key])return null;
 const selected=await decodeRecordValuesCore(bucket,original,{keys:[...identityReadKeys,'processAccessControl',key],modelKey:key},undefined,undefined,true);
 const model=selected.recordStorage.models.get(key);
 if(!object(model)||!hasIndependentMasterLines(model))return null;
 let values=selected.values;
 if(needsEditor(model)){
  // An adopted editor owns its active/open operation references. The earlier
  // store instead uses the approval ledger and dynamically named workspaces.
  const hasOwner=!!manifest.values.processAuthoringControl;
  const source=await decodeRecordValues(bucket,original,hasOwner
   ?{keys:['processAuthoringControl'],deferHistory:true,deferDependencyHistory:true}
   :{keys:['approvalVersions'],includeProcessEditors:true});
  // The reference collector falls back on a falsy stored owner value. An
  // empty non-JSON owner must never suppress the original ledger/workspaces.
  if(hasOwner&&!source.values.processAuthoringControl)return null;
  values={...values,...source.values};
 }
 let consumed=false;
 return {state:{revision:row.revision,...selected,values},async encode(next:unknown){
  if(consumed||next!==model)throw Error('Invalid LINES writer');
  consumed=true;
  const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:selected.values[key]},selected.recordStorage,new Map([[key,next]])));
  return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:encoded.__processRecords.values[key]}}});
 }};
}

// Equipment owns one aggregate. Save needs the quality controls only when
// removing equipment. Submit/approval validate active references, and Restore
// and equipment removal retain the existing full reference-history checks.
export async function prepareEquipmentWrite(bucket:Bucket,row:{revision:number;values:string},
  options:{referenceHistory:boolean;validateReferences:boolean;allocate:boolean;caseId?:string;saveId?:string;separateFixtureStandards?:boolean;needsEffectiveStandards?:(model:unknown)=>boolean}){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const key='routineEquipmentControl',manifest=original.__processRecords;
 const keys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode',key,'pieceCalibrationLedger'];
 const standards=['qualityMasterControl','iqcMasterControl','ipqcCMasterControl','ipqcABMasterControl'];
 if(options.referenceHistory&&!options.separateFixtureStandards)keys.push(...standards);
 const selected=await decodeRecordValues(bucket,original,{keys,modelKey:key,
   deferHistory:!options.referenceHistory,deferDependencyHistory:!options.referenceHistory,
   allocationKey:options.allocate?key:undefined,caseId:options.caseId,saveId:options.saveId});
 // Submit/approve consume only effective standards. Never use the read-only
 // projection as the encoding basis; deletion/restore still need full history.
 const effective=options.validateReferences&&!options.referenceHistory&&(options.needsEffectiveStandards?.(selected.recordStorage.models.get(key))??true)
   ? await decodeRecordValues(bucket,original,{keys:standards,effectiveOnly:true}) : null;
 let consumed=false;
 return {state:{revision:row.revision,...selected,values:{...selected.values,...effective?.values}},async encode(model:unknown){
   if(consumed||!object(model))throw Error('Invalid equipment write');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:selected.values[key]??'null'},selected.recordStorage,new Map([[key,model]])));
   const allocation=encoded.__processRecords.allocations?.[key];
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:encoded.__processRecords.values[key]},
     ...(allocation?{allocations:{...manifest.allocations,[key]:allocation}}:{})}});
 }};
}

// Tooling Save and Submit own a single aggregate. Only approved IQC parts can
// participate in tooling reference checks. Other aggregates stay under the same CAS.
export async function prepareToolingWrite(bucket:Bucket,row:{revision:number;values:string}){
 const original=await canonicalOverlayEnvelope(row.values);
 if(!original)return null;
 const key='toolingMasterControl',manifest=original.__processRecords;
 const selected=await decodeRecordValues(bucket,original,{keys:[...identityReadKeys,'processAccessControl',key,'moldInspectionLedger'],
   modelKey:key,deferHistory:true,deferDependencyHistory:true,
   projectValue:(name,raw)=>{
    if(name!=='moldInspectionLedger')return raw;
    const ledger=JSON.parse(raw);
    if(ledger?.schema!==1||!Array.isArray(ledger.docs)||!Array.isArray(ledger.plans)||!Array.isArray(ledger.retired)||
     ledger.plans.some((p:unknown)=>!object(p)||!Array.isArray(p.pieces)))return raw;
    // This independent master writer needs only identities protected by a round
    // or scrap, not mold evidence, dates, approvers, events or report bodies.
    return JSON.stringify({schema:1,docs:[],plans:ledger.plans.map((p:{pieces:{id?:unknown}[]})=>({pieces:p.pieces.map(r=>({id:r?.id}))})),
     retired:ledger.retired.map((r:{id?:unknown})=>({id:r?.id}))});
   }});
 const iqc=await decodeRecordValues(bucket,original,{keys:['iqcMasterControl'],effectiveOnly:true});
 let consumed=false;
 return {state:{revision:row.revision,...selected,values:{...selected.values,...iqc.values}},async encode(model:unknown){
   if(consumed||!object(model)||model.schemaVersion!==1)throw Error('Invalid tooling write');
   consumed=true;
   const encoded:Envelope=JSON.parse(await encodeRecordValuesCore(bucket,{[key]:selected.values[key]??'null'},selected.recordStorage,new Map([[key,model]])));
   const allocation=encoded.__processRecords.allocations?.[key];
   return JSON.stringify({...original,__processRecords:{...manifest,values:{...manifest.values,[key]:encoded.__processRecords.values[key]},
     ...(allocation?{allocations:{...manifest.allocations,[key]:allocation}}:{})}});
 }};
}

// B0 mutation boundary: all aggregates are verified, but only the fixed FQC
// dependency closure hydrates bodies. This is not a general partial-state writer.
const fqcMutationKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','qualityMasterControl','masterDataControl','routineEquipmentControl'];
export type FqcRecordMutationHandle={readonly __fqcRecordMutation:unique symbol};
type FqcMutationBinding={bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;values:Record<string,string>;visibleStorage:RecordStorage;visibleKnown:string[];model:unknown;siblings:string;consumed:boolean};
const fqcMutationHandles=new WeakMap<object,FqcMutationBinding>();
const fqcSiblings=(model:unknown)=>{if(!object(model)||!object(model.libraries))throw Error('Invalid FQC mutation model');return JSON.stringify({...model,libraries:Object.fromEntries(Object.entries(model.libraries).filter(([key])=>key!=='fqc'))});};
export async function readFqcRecordMutation(bucket:Bucket,envelope:Envelope,revision:number){
 const manifest=envelope?.__processRecords;
 if(!Number.isSafeInteger(revision)||revision<0||!object(envelope)||envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string'||Object.keys(envelope).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','legacySources','allocations'].includes(k))||!object(manifest.values)||!object(manifest.legacySources)||!object(manifest.allocations)||!valid(manifest.allocations.qualityMasterControl)||!valid(manifest.values.qualityMasterControl))return null;
 const original=JSON.stringify(envelope);
 const selected=await decodeRecordValuesCore(bucket,envelope,{modelKey:'qualityMasterControl',deferDependencyHistory:true,deferHistory:true},new Set(fqcMutationKeys));
 // Noncanonical mirrors are handled by the ordinary full reader/encoder;
 // this overlay never silently repairs or retains a divergent auth mirror.
 if(envelope.platformUsers!==selected.values.platformUsers||envelope.maintenanceMode!==selected.values.maintenanceMode)return null;
 const model=selected.recordStorage.models.get('qualityMasterControl');
 if(!object(model)||model.schemaVersion!==1||!object(model.libraries)||!object(model.libraries.fqc)||!object(model.libraries.fqc.workflow)||model.libraries.fqc.workflow.scope!=='fqc'||model.libraries.fqc.workflow.schemaVersion!==3)return null;
 const handle=Object.freeze({}) as FqcRecordMutationHandle;
 const privateStorage:RecordStorage={...selected.recordStorage,envelope:JSON.parse(original),originalValues:{...selected.recordStorage.originalValues},known:new Set(selected.recordStorage.known),models:new Map(selected.recordStorage.models),allocations:new Map(selected.recordStorage.allocations)};
 fqcMutationHandles.set(handle,{bucket,revision,manifest:original,envelope:privateStorage.envelope,storage:privateStorage,values:{...selected.values},visibleStorage:selected.recordStorage,visibleKnown:[...selected.recordStorage.known],model,siblings:fqcSiblings(model),consumed:false});
 return{...selected,handle};
}
export async function encodeFqcRecordMutation(bucket:Bucket,handle:FqcRecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown){
 const b=fqcMutationHandles.get(handle);
 if(!b||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visibleStorage!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||storage.known.size!==b.visibleKnown.length||b.visibleKnown.some(sha=>!storage.known.has(sha))||storage.models.size!==1||storage.models.get('qualityMasterControl')!==b.model||storage.allocations.size!==0||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value)||fqcSiblings(model)!==b.siblings)throw Error('Invalid FQC mutation handle');
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{qualityMasterControl:b.values.qualityMasterControl},b.storage,new Map([['qualityMasterControl',model]]))) as Envelope;
 const next:Envelope={...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,qualityMasterControl:encoded.__processRecords.values.qualityMasterControl},allocations:{...b.envelope.__processRecords.allocations,qualityMasterControl:encoded.__processRecords.allocations!.qualityMasterControl}}};
 return JSON.stringify(next);
}

// Process Save has its own capability, not an extension of the FQC Apply scope.
// All aggregate verification is retained; only unrelated body hydration differs.
const processSaveMutationKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','processAuthoringControl','masterDataControl'];
export type ProcessSaveRecordMutationHandle={readonly __processSaveRecordMutation:unique symbol};
type ProcessSaveMutationBinding={bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;values:Record<string,string>;visibleStorage:RecordStorage;visibleKnown:string[];model:unknown;consumed:boolean};
const processSaveMutationHandles=new WeakMap<object,ProcessSaveMutationBinding>();
export async function readProcessSaveRecordMutation(bucket:Bucket,envelope:Envelope,revision:number){
 const manifest=envelope?.__processRecords;
 if(!Number.isSafeInteger(revision)||revision<0||!object(envelope)||envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string'||Object.keys(envelope).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','legacySources','allocations'].includes(k))||!object(manifest.values)||!object(manifest.legacySources)||manifest.allocations!==undefined&&!object(manifest.allocations)||!valid(manifest.values.processAuthoringControl))return null;
 const original=JSON.stringify(envelope);
 const selected=await decodeRecordValuesCore(bucket,envelope,{modelKey:'processAuthoringControl',deferDependencyHistory:true,deferHistory:true},new Set(processSaveMutationKeys));
 if(envelope.platformUsers!==selected.values.platformUsers||envelope.maintenanceMode!==selected.values.maintenanceMode)return null;
 const model=selected.recordStorage.models.get('processAuthoringControl');
 if(!object(model)||!Array.isArray(model.versions)||!object(model.workflow)||model.workflow.scope!=='process:platform'||model.workflow.schemaVersion!==3)return null;
 const handle=Object.freeze({}) as ProcessSaveRecordMutationHandle;
 const privateStorage:RecordStorage={...selected.recordStorage,envelope:JSON.parse(original),originalValues:{...selected.recordStorage.originalValues},known:new Set(selected.recordStorage.known),models:new Map(selected.recordStorage.models),allocations:new Map(selected.recordStorage.allocations)};
 processSaveMutationHandles.set(handle,{bucket,revision,manifest:original,envelope:privateStorage.envelope,storage:privateStorage,values:{...selected.values},visibleStorage:selected.recordStorage,visibleKnown:[...selected.recordStorage.known],model,consumed:false});
 return{...selected,handle};
}
export async function encodeProcessSaveRecordMutation(bucket:Bucket,handle:ProcessSaveRecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown){
 const b=processSaveMutationHandles.get(handle);
 if(!b||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visibleStorage!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||storage.known.size!==b.visibleKnown.length||b.visibleKnown.some(sha=>!storage.known.has(sha))||storage.models.size!==1||storage.models.get('processAuthoringControl')!==b.model||storage.allocations.size!==0||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value))throw Error('Invalid Process Save mutation handle');
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{processAuthoringControl:b.values.processAuthoringControl},b.storage,new Map([['processAuthoringControl',model]]))) as Envelope;
 const next:Envelope={...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,processAuthoringControl:encoded.__processRecords.values.processAuthoringControl}}};
 return JSON.stringify(next);
}

// Process Apply/Submit/Approve has a distinct capability and full BOM/IPQC closure.
// All aggregate verification is retained; only unrelated body hydration differs.
const processFlowMutationKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','processAuthoringControl','masterDataControl','bomOverrides','ipqcABMasterControl','ipqcCMasterControl'];
export type ProcessFlowRecordMutationHandle={readonly __processFlowRecordMutation:unique symbol};
type ProcessFlowMutationBinding={bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;values:Record<string,string>;visibleStorage:RecordStorage;visibleKnown:string[];model:unknown;consumed:boolean};
const processFlowMutationHandles=new WeakMap<object,ProcessFlowMutationBinding>();
export async function readProcessFlowRecordMutation(bucket:Bucket,envelope:Envelope,revision:number,caseId?:string){
 const manifest=envelope?.__processRecords;
 if(!Number.isSafeInteger(revision)||revision<0||!object(envelope)||envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string'||Object.keys(envelope).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','legacySources','allocations'].includes(k))||!object(manifest.values)||!object(manifest.legacySources)||manifest.allocations!==undefined&&!object(manifest.allocations)||!valid(manifest.values.processAuthoringControl))return null;
 const original=JSON.stringify(envelope);
 const selected=await decodeRecordValuesCore(bucket,envelope,{modelKey:'processAuthoringControl',deferDependencyHistory:true,deferHistory:true,caseId},new Set(processFlowMutationKeys));
 if(envelope.platformUsers!==selected.values.platformUsers||envelope.maintenanceMode!==selected.values.maintenanceMode)return null;
 const model=selected.recordStorage.models.get('processAuthoringControl');
 if(!object(model)||!Array.isArray(model.versions)||!object(model.workflow)||model.workflow.scope!=='process:platform'||model.workflow.schemaVersion!==3)return null;
 const handle=Object.freeze({}) as ProcessFlowRecordMutationHandle;
 const privateStorage:RecordStorage={...selected.recordStorage,envelope:JSON.parse(original),originalValues:{...selected.recordStorage.originalValues},known:new Set(selected.recordStorage.known),models:new Map(selected.recordStorage.models),allocations:new Map(selected.recordStorage.allocations)};
 processFlowMutationHandles.set(handle,{bucket,revision,manifest:original,envelope:privateStorage.envelope,storage:privateStorage,values:{...selected.values},visibleStorage:selected.recordStorage,visibleKnown:[...selected.recordStorage.known],model,consumed:false});
 return{...selected,handle};
}
export async function encodeProcessFlowRecordMutation(bucket:Bucket,handle:ProcessFlowRecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown){
 const b=processFlowMutationHandles.get(handle);
 if(!b||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visibleStorage!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||storage.known.size!==b.visibleKnown.length||b.visibleKnown.some(sha=>!storage.known.has(sha))||storage.models.size!==1||storage.models.get('processAuthoringControl')!==b.model||storage.allocations.size!==0||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value))throw Error('Invalid Process Flow mutation handle');
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{processAuthoringControl:b.values.processAuthoringControl},b.storage,new Map([['processAuthoringControl',model]]))) as Envelope;
 const next:Envelope={...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,processAuthoringControl:encoded.__processRecords.values.processAuthoringControl}}};
 return JSON.stringify(next);
}

// FQC lifecycle has a separate fixed eight-body capability. Existing-set B0
// remains unchanged; selected case hydration follows the original POST reader.
const fqcLifecycle8MutationKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','qualityMasterControl','masterDataControl','routineEquipmentControl'];
export type FqcLifecycle8RecordMutationHandle={readonly __fqcLifecycle8RecordMutation:unique symbol};
type FqcLifecycle8MutationBinding={selection:string;bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;values:Record<string,string>;visibleStorage:RecordStorage;visibleKnown:string[];model:unknown;siblings:string;consumed:boolean};
const fqcLifecycle8MutationHandles=new WeakMap<object,FqcLifecycle8MutationBinding>();
const fqcLifecycle8Siblings=(model:unknown)=>{if(!object(model)||!object(model.libraries))throw Error('Invalid FQC lifecycle mutation model');return JSON.stringify({...model,libraries:Object.fromEntries(Object.entries(model.libraries).filter(([key])=>key!=='fqc'))});};
export type FqcLifecycle8Selection={action:'save'|'submit'|'withdraw'|'return'|'approve';caseId?:string};
export async function readFqcLifecycle8RecordMutation(bucket:Bucket,envelope:Envelope,revision:number,selection:FqcLifecycle8Selection){
 if(!selection||!['save','submit','withdraw','return','approve'].includes(selection.action)||Object.keys(selection).some(k=>k!=='action'&&k!=='caseId'))return null;
 const review=['withdraw','return','approve'].includes(selection.action);
 if(review?typeof selection.caseId!=='string'||!selection.caseId:selection.caseId!==undefined)return null;
 const manifest=envelope?.__processRecords;
 if(!Number.isSafeInteger(revision)||revision<0||!object(envelope)||envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string'||Object.keys(envelope).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','legacySources','allocations'].includes(k))||!object(manifest.values)||!object(manifest.legacySources)||!object(manifest.allocations)||!valid(manifest.allocations.qualityMasterControl)||!valid(manifest.values.qualityMasterControl))return null;
 const original=JSON.stringify(envelope);
 const selected=await decodeRecordValuesCore(bucket,envelope,{modelKey:'qualityMasterControl',deferDependencyHistory:true,deferHistory:true,caseId:selection.caseId,aggregateReadAhead:selection.action==='submit'},new Set(fqcLifecycle8MutationKeys));
 // Noncanonical mirrors are handled by the ordinary full reader/encoder;
 // this overlay never silently repairs or retains a divergent auth mirror.
 if(envelope.platformUsers!==selected.values.platformUsers||envelope.maintenanceMode!==selected.values.maintenanceMode)return null;
 const model=selected.recordStorage.models.get('qualityMasterControl');
 if(!object(model)||model.schemaVersion!==1||!object(model.libraries)||!object(model.libraries.fqc)||!object(model.libraries.fqc.workflow)||model.libraries.fqc.workflow.scope!=='fqc'||model.libraries.fqc.workflow.schemaVersion!==3)return null;
 const handle=Object.freeze({}) as FqcLifecycle8RecordMutationHandle;
 const privateStorage:RecordStorage={...selected.recordStorage,envelope:JSON.parse(original),originalValues:{...selected.recordStorage.originalValues},known:new Set(selected.recordStorage.known),models:new Map(selected.recordStorage.models),allocations:new Map(selected.recordStorage.allocations)};
 fqcLifecycle8MutationHandles.set(handle,{selection:JSON.stringify(selection),bucket,revision,manifest:original,envelope:privateStorage.envelope,storage:privateStorage,values:{...selected.values},visibleStorage:selected.recordStorage,visibleKnown:[...selected.recordStorage.known],model,siblings:fqcLifecycle8Siblings(model),consumed:false});
 return{...selected,handle};
}
export async function encodeFqcLifecycle8RecordMutation(bucket:Bucket,handle:FqcLifecycle8RecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown,selection:FqcLifecycle8Selection){
 const b=fqcLifecycle8MutationHandles.get(handle);
 if(!b||b.selection!==JSON.stringify(selection)||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visibleStorage!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||storage.known.size!==b.visibleKnown.length||b.visibleKnown.some(sha=>!storage.known.has(sha))||storage.models.size!==1||storage.models.get('qualityMasterControl')!==b.model||storage.allocations.size!==0||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value)||fqcLifecycle8Siblings(model)!==b.siblings)throw Error('Invalid FQC lifecycle mutation handle');
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{qualityMasterControl:b.values.qualityMasterControl},b.storage,new Map([['qualityMasterControl',model]]))) as Envelope;
 const next:Envelope={...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,qualityMasterControl:encoded.__processRecords.values.qualityMasterControl},allocations:{...b.envelope.__processRecords.allocations,qualityMasterControl:encoded.__processRecords.allocations!.qualityMasterControl}}};
 return JSON.stringify(next);
}

// Fixed canonical IPQC-C Save capability; never a caller-provided write set.
const ipqcCSaveMutationKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','ipqcCMasterControl','masterDataControl','routineEquipmentControl'];
export type IpqcCSaveRecordMutationHandle={readonly __ipqcCSaveRecordMutation:unique symbol};
type IpqcCSaveMutationBinding={bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;values:Record<string,string>;visibleStorage:RecordStorage;visibleKnown:string[];model:unknown;allocation:string;consumed:boolean};
const ipqcCSaveMutationHandles=new WeakMap<object,IpqcCSaveMutationBinding>();
export async function readIpqcCSaveRecordMutation(bucket:Bucket,envelope:Envelope,revision:number){
 const manifest=envelope?.__processRecords;
 if(!Number.isSafeInteger(revision)||revision<0||!object(envelope)||envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string'||Object.keys(envelope).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','legacySources','allocations'].includes(k))||!object(manifest.values)||!object(manifest.legacySources)||!object(manifest.allocations)||!valid(manifest.allocations.ipqcCMasterControl)||!valid(manifest.values.ipqcCMasterControl))return null;
 const original=JSON.stringify(envelope);
 const selected=await decodeRecordValuesCore(bucket,envelope,{modelKey:'ipqcCMasterControl',deferDependencyHistory:true,deferHistory:true,allocationKey:'ipqcCMasterControl'},new Set(ipqcCSaveMutationKeys));
 if(envelope.platformUsers!==selected.values.platformUsers||envelope.maintenanceMode!==selected.values.maintenanceMode)return null;
 const model=selected.recordStorage.models.get('ipqcCMasterControl');
 if(!object(model)||!Array.isArray(model.versions)||!object(model.workflow)||model.workflow.scope!=='ipqc-c'||model.workflow.schemaVersion!==3)return null;
 const allocation=selected.recordStorage.allocations.get('ipqcCMasterControl');
 if(!allocation||JSON.stringify(allocationIndex(model,allocation))!==JSON.stringify(allocation))return null;
 const handle=Object.freeze({}) as IpqcCSaveRecordMutationHandle;
 const privateStorage:RecordStorage={...selected.recordStorage,envelope:JSON.parse(original),originalValues:{...selected.recordStorage.originalValues},known:new Set(selected.recordStorage.known),models:new Map(selected.recordStorage.models),allocations:new Map(selected.recordStorage.allocations)};
 ipqcCSaveMutationHandles.set(handle,{bucket,revision,manifest:original,envelope:privateStorage.envelope,storage:privateStorage,values:{...selected.values},visibleStorage:selected.recordStorage,visibleKnown:[...selected.recordStorage.known],model,allocation:JSON.stringify(allocation),consumed:false});
 return{...selected,handle};
}
export async function encodeIpqcCSaveRecordMutation(bucket:Bucket,handle:IpqcCSaveRecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown){
 const b=ipqcCSaveMutationHandles.get(handle);
 if(!b||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visibleStorage!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||storage.known.size!==b.visibleKnown.length||b.visibleKnown.some(sha=>!storage.known.has(sha))||storage.models.size!==1||storage.models.get('ipqcCMasterControl')!==b.model||storage.allocations.size!==1||JSON.stringify(storage.allocations.get('ipqcCMasterControl'))!==b.allocation||JSON.stringify(allocationIndex(model,JSON.parse(b.allocation)))!==b.allocation||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value))throw Error('Invalid IPQC-C Save mutation handle');
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{ipqcCMasterControl:b.values.ipqcCMasterControl},b.storage,new Map([['ipqcCMasterControl',model]]))) as Envelope;
 const next:Envelope={...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,ipqcCMasterControl:encoded.__processRecords.values.ipqcCMasterControl}}};
 return JSON.stringify(next);
}

// Fixed canonical IPQC-C create-item capability. Preserve every unrelated
// manifest pointer; only the C aggregate and its monotonic allocation index change.
const ipqcCCreateMutationKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','ipqcCMasterControl','masterDataControl','routineEquipmentControl'];
export type IpqcCCreateRecordMutationHandle={readonly __ipqcCCreateRecordMutation:unique symbol};
type IpqcCCreateMutationBinding={bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;values:Record<string,string>;visibleStorage:RecordStorage;visibleKnown:string[];model:unknown;allocation:string;consumed:boolean};
const ipqcCCreateMutationHandles=new WeakMap<object,IpqcCCreateMutationBinding>();
export async function readIpqcCCreateRecordMutation(bucket:Bucket,envelope:Envelope,revision:number){
 const manifest=envelope?.__processRecords;
 if(!Number.isSafeInteger(revision)||revision<0||!object(envelope)||envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string'||Object.keys(envelope).some(k=>!['__processRecords','platformUsers','maintenanceMode'].includes(k))||!object(manifest)||manifest.version!==1||Object.keys(manifest).some(k=>!['version','values','legacySources','allocations'].includes(k))||!object(manifest.values)||!object(manifest.legacySources)||!object(manifest.allocations)||!valid(manifest.allocations.ipqcCMasterControl)||!valid(manifest.values.ipqcCMasterControl))return null;
 const original=JSON.stringify(envelope);
 const selected=await decodeRecordValuesCore(bucket,envelope,{keys:ipqcCCreateMutationKeys,modelKey:'ipqcCMasterControl',deferDependencyHistory:true,deferHistory:true,allocationKey:'ipqcCMasterControl'},new Set(ipqcCCreateMutationKeys));
 if(envelope.platformUsers!==selected.values.platformUsers||envelope.maintenanceMode!==selected.values.maintenanceMode)return null;
 const model=selected.recordStorage.models.get('ipqcCMasterControl');
 if(!object(model)||!Array.isArray(model.versions)||!object(model.workflow)||model.workflow.scope!=='ipqc-c'||model.workflow.schemaVersion!==3)return null;
 const allocation=selected.recordStorage.allocations.get('ipqcCMasterControl');
 if(!allocation||JSON.stringify(allocationIndex(model,allocation))!==JSON.stringify(allocation))return null;
 const handle=Object.freeze({}) as IpqcCCreateRecordMutationHandle;
 const privateStorage:RecordStorage={...selected.recordStorage,envelope:JSON.parse(original),originalValues:{...selected.recordStorage.originalValues},known:new Set(selected.recordStorage.known),models:new Map(selected.recordStorage.models),allocations:new Map(selected.recordStorage.allocations)};
 ipqcCCreateMutationHandles.set(handle,{bucket,revision,manifest:original,envelope:privateStorage.envelope,storage:privateStorage,values:{...selected.values},visibleStorage:selected.recordStorage,visibleKnown:[...selected.recordStorage.known],model,allocation:JSON.stringify(allocation),consumed:false});
 return{...selected,handle};
}
export async function encodeIpqcCCreateRecordMutation(bucket:Bucket,handle:IpqcCCreateRecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown){
 const b=ipqcCCreateMutationHandles.get(handle);
 if(!b||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visibleStorage!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||storage.known.size!==b.visibleKnown.length||b.visibleKnown.some(sha=>!storage.known.has(sha))||storage.models.size!==1||storage.models.get('ipqcCMasterControl')!==b.model||storage.allocations.size!==1||JSON.stringify(storage.allocations.get('ipqcCMasterControl'))!==b.allocation||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value))throw Error('Invalid IPQC-C Create mutation handle');
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{ipqcCMasterControl:b.values.ipqcCMasterControl},b.storage,new Map([['ipqcCMasterControl',model]]))) as Envelope;
 const next:Envelope={...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,ipqcCMasterControl:encoded.__processRecords.values.ipqcCMasterControl},allocations:{...b.envelope.__processRecords.allocations,ipqcCMasterControl:encoded.__processRecords.allocations!.ipqcCMasterControl}}};
 return JSON.stringify(next);
}

// FQC Apply/Save alone: authorized dependency faults still fail closed; opaque
// unrelated aggregates remain unverified and are preserved, never fabricated.
const fqcRequiredAuth=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
type FqcRequiredSelection={action:'apply'|'save';allocate:boolean};
type FqcRequiredOperation={actorId:string;operationId:string;clientId:string;sequence:number};
type FqcRequiredState={revision:number;values:Record<string,string>;recordStorage:RecordStorage};
export type FqcRequiredRecordMutationHandle={readonly __fqcRequiredRecordMutation:unique symbol};
type FqcRequiredBinding={bucket:Bucket;revision:number;manifest:string;envelope:Envelope;storage:RecordStorage;visible:RecordStorage;values:Record<string,string>;known:string[];models:Map<string,unknown>;allocation:string;selection:FqcRequiredSelection;operation:FqcRequiredOperation;siblings:string|undefined;protectedFlow:string;flowRevision:number;saves:string[];saved:string|undefined;contributors:string|undefined;receipts:Record<string,string>;sequences:Record<string,unknown>;consumed:boolean};
const fqcRequiredHandles=new WeakMap<object,FqcRequiredBinding>();
function fqcRequiredFlow(model:unknown){return object(model)&&object(model.libraries)&&object(model.libraries.fqc)&&object(model.libraries.fqc.workflow)?model.libraries.fqc.workflow:null;}
function fqcRequiredSiblings(model:unknown){return object(model)&&object(model.libraries)?JSON.stringify({...model,libraries:Object.fromEntries(Object.entries(model.libraries).filter(([key])=>key!=='fqc'))}):JSON.stringify(model);}
function fqcProtectedFlow(flow:Record<string,unknown>|null,action:'apply'|'save'){
 const mutable=action==='apply'?['working','contributors','revision','receipts','sequences']:['saved','saves','contributors','revision','receipts','sequences'];
 return JSON.stringify(flow&&Object.fromEntries(Object.entries(flow).filter(([key])=>!mutable.includes(key))));
}
export async function readFqcRequiredRecordMutation(bucket:Bucket,envelope:Envelope,revision:number,selection:FqcRequiredSelection,authorize:(state:FqcRequiredState)=>Promise<FqcRequiredOperation>){
 const manifest=envelope?.__processRecords;
 if(!object(envelope)||!Object.hasOwn(envelope,'__processRecords'))return null;
 if(!object(manifest)||manifest.version!==1||!object(manifest.values))throw Error('Invalid record manifest');
 if(!Number.isSafeInteger(revision)||revision<0||manifest.legacySources!==undefined&&!object(manifest.legacySources)||manifest.allocations!==undefined&&!object(manifest.allocations)||!selection||!['apply','save'].includes(selection.action)||typeof selection.allocate!=='boolean'||selection.action==='save'&&selection.allocate||Object.keys(selection).some(key=>key!=='action'&&key!=='allocate'))throw Error('Invalid FQC required manifest');
 const original=JSON.stringify(envelope),selectionRaw=JSON.stringify(selection),selected=Object.freeze({...selection});
 if(envelope.platformUsers!==undefined&&typeof envelope.platformUsers!=='string'||envelope.maintenanceMode!==undefined&&typeof envelope.maintenanceMode!=='string')throw Error('Invalid FQC inline authority');
 // The optional users mirror is not identity authority; preserve its absence or
// staleness. Defined maintenance retains the existing inline override priority.
 if(envelope.platformUsers!==undefined)JSON.parse(envelope.platformUsers);if(envelope.maintenanceMode!==undefined)JSON.parse(envelope.maintenanceMode);
 // The ordinary writer externalizes audit.before (and other object bodies)
 // even in authority aggregates. Decode the pinned authority closure with the
 // same SHA-verifying reader as ordinary authorization, without deferred history.
 // Validate after hydration; never authorize using an unresolved body or retry
 // a failed authority read against another snapshot/reader.
 const validateAuthority=(raw:string)=>{JSON.parse(raw,(_name,value:unknown)=>{if(reference(value))throw Error('Invalid FQC authority body');return value;});};
 const auth=await decodeRecordValuesCore(bucket,envelope,{keys:fqcRequiredAuth,aggregateReadAhead:true,projectValue:(_key,raw)=>{
  // Validate even an aggregate subsequently shadowed by the maintenance overlay.
  JSON.parse(raw);return raw;
 }},undefined,validateAuthority);
 for(const raw of Object.values(auth.values))validateAuthority(raw);
 const state:FqcRequiredState={revision,...auth},authRaw=JSON.stringify(auth.values),authKnown=[...auth.recordStorage.known];
 const operation=Object.freeze({...await authorize(state)});
 if(JSON.stringify(selection)!==selectionRaw||typeof operation.actorId!=='string'||!operation.actorId||typeof operation.operationId!=='string'||!operation.operationId||typeof operation.clientId!=='string'||!operation.clientId||Object.keys(operation).some(key=>!['actorId','operationId','clientId','sequence'].includes(key))||!Number.isSafeInteger(operation.sequence)||operation.sequence<1||state.revision!==revision||state.values!==auth.values||state.recordStorage!==auth.recordStorage||!state.recordStorage.partial||JSON.stringify(state.values)!==authRaw||JSON.stringify(state.recordStorage.originalValues)!==authRaw||state.recordStorage.models.size||state.recordStorage.allocations.size||state.recordStorage.known.size!==authKnown.length||authKnown.some(sha=>!state.recordStorage.known.has(sha))||JSON.stringify(envelope)!==original)throw Error('FQC authorization basis changed');
 const target=await decodeRecordValuesCore(bucket,envelope,{keys:['qualityMasterControl','masterDataControl','routineEquipmentControl'],aggregateReadAhead:true,modelKey:'qualityMasterControl',deferHistory:true,deferDependencyHistory:true,...(selected.allocate?{allocationKey:'qualityMasterControl'}:{})});
 if(JSON.stringify(envelope)!==original||JSON.stringify(selection)!==selectionRaw)throw Error('FQC selected manifest changed');
 for(const raw of Object.values(target.values))JSON.parse(raw);
 state.values={...auth.values,...target.values};state.recordStorage={...target.recordStorage,originalValues:{...state.values},known:new Set([...auth.recordStorage.known,...target.recordStorage.known]),partial:true};
 const storage:RecordStorage={...state.recordStorage,envelope:JSON.parse(original),originalValues:{...state.values},known:new Set(state.recordStorage.known),models:new Map(state.recordStorage.models),allocations:new Map(state.recordStorage.allocations)};
 const model=storage.models.get('qualityMasterControl'),flow=fqcRequiredFlow(model),handle=Object.freeze({}) as FqcRequiredRecordMutationHandle;
 if(flow&&(flow.scope!=='fqc'||flow.schemaVersion!==3||typeof flow.generation!=='string'||!flow.generation||!Number.isSafeInteger(flow.revision)||Number(flow.revision)<0))throw Error('Invalid FQC required workflow');
 fqcRequiredHandles.set(handle,{bucket,revision,manifest:original,envelope:storage.envelope,storage,visible:state.recordStorage,values:{...state.values},known:[...storage.known],models:new Map(storage.models),allocation:JSON.stringify([...storage.allocations]),selection:selected,operation,siblings:fqcRequiredSiblings(model),protectedFlow:fqcProtectedFlow(flow,selected.action),flowRevision:typeof flow?.revision==='number'?flow.revision:-1,saves:Array.isArray(flow?.saves)?flow.saves.map(save=>JSON.stringify(save)):[],saved:JSON.stringify(flow?.saved),contributors:JSON.stringify(flow?.contributors),receipts:object(flow?.receipts)?Object.fromEntries(Object.entries(flow.receipts).map(([key,value])=>[key,JSON.stringify(value)])):{},sequences:object(flow?.sequences)?JSON.parse(JSON.stringify(flow.sequences)):{},consumed:false});
 return{state,handle};
}
export async function encodeFqcRequiredRecordMutation(bucket:Bucket,handle:FqcRequiredRecordMutationHandle,revision:number,values:Record<string,string>,storage:RecordStorage,model:unknown){
 const b=fqcRequiredHandles.get(handle),flow=fqcRequiredFlow(model);
 if(!b||b.consumed||b.bucket!==bucket||b.revision!==revision||b.visible!==storage||!storage.partial||JSON.stringify(storage.envelope)!==b.manifest||JSON.stringify(storage.originalValues)!==JSON.stringify(b.values)||Object.keys(values).length!==Object.keys(b.values).length||Object.entries(b.values).some(([key,value])=>values[key]!==value)||storage.known.size!==b.known.length||b.known.some(sha=>!storage.known.has(sha))||storage.models.size!==b.models.size||[...b.models].some(([key,value])=>storage.models.get(key)!==value)||JSON.stringify([...storage.allocations])!==b.allocation||fqcRequiredSiblings(model)!==b.siblings||!flow||fqcProtectedFlow(flow,b.selection.action)!==b.protectedFlow||!Number.isSafeInteger(flow.revision)||![b.flowRevision,b.flowRevision+1].includes(flow.revision as number)||!object(flow.receipts)||!object(flow.sequences))throw Error('Invalid FQC required mutation handle');
 if(Object.entries(b.receipts).some(([key,raw])=>!Object.hasOwn(flow.receipts as object,key)||JSON.stringify((flow.receipts as Record<string,unknown>)[key])!==raw))throw Error('FQC cannot change existing receipts');
 const receipts=flow.receipts,added=Object.keys(receipts).filter(key=>!Object.hasOwn(b.receipts,key)),client=JSON.stringify([b.operation.actorId,b.operation.clientId]);
 const entry=receipts[added[0]];
 if(added.length!==1||added[0]!==b.operation.operationId||!object(entry)||entry.actorId!==b.operation.actorId)throw Error('Invalid FQC receipt addition');
 const receipt=entry.result;
 if(!object(receipt)||receipt.operationId!==b.operation.operationId||receipt.generation!==flow.generation||receipt.revision!==flow.revision||receipt.savedId!==(object(flow.saved)?flow.saved.id:null)||receipt.caseId!==flow.pendingId||typeof receipt.unchanged!=='boolean'||flow.revision!==b.flowRevision+(receipt.unchanged?0:1))throw Error('Invalid FQC receipt transition');
 for(const key of new Set([...Object.keys(b.sequences),...Object.keys(flow.sequences)])){
  const prior=b.sequences[key],next=flow.sequences[key];if(JSON.stringify(prior)===JSON.stringify(next))continue;
  if(key!==client||next!==b.operation.sequence||!Number.isFinite(Number(prior||0))||b.operation.sequence<=Number(prior||0))throw Error('FQC cannot change another client sequence');
 }
 if(flow.sequences[client]!==b.operation.sequence)throw Error('FQC receipt requires its command sequence');
 if(b.selection.action==='save'){
  const saves=flow.saves;
  if(!Array.isArray(saves)||saves.length<b.saves.length||saves.length>b.saves.length+1||b.saves.some((raw,index)=>JSON.stringify(saves[index])!==raw))throw Error('FQC cannot change existing saves');
  if(saves.length===b.saves.length&&(JSON.stringify(flow.saved)!==b.saved||JSON.stringify(flow.contributors)!==b.contributors||flow.revision!==b.flowRevision))throw Error('Invalid unchanged FQC Save');
  if(saves.length>b.saves.length&&(flow.revision!==b.flowRevision+1||JSON.stringify(flow.contributors)!=='{}'||!object(flow.saved)||JSON.stringify(flow.saved)!==JSON.stringify(saves.at(-1))||JSON.stringify(flow.saved.content)!==JSON.stringify(flow.working)||!object(flow.saved.actor)||flow.saved.actor.id!==b.operation.actorId))throw Error('Invalid FQC Save');
 }
 b.consumed=true;
 const encoded=JSON.parse(await encodeRecordValuesCore(bucket,{qualityMasterControl:b.values.qualityMasterControl},b.storage,new Map([['qualityMasterControl',model]]))) as Envelope;
 // Preserve all opaque root/manifest metadata and every unrelated pointer. The
// known set is selected provenance, never an integrity claim for unread modules.
 return JSON.stringify({...b.envelope,__processRecords:{...b.envelope.__processRecords,values:{...b.envelope.__processRecords.values,qualityMasterControl:encoded.__processRecords.values.qualityMasterControl},...(encoded.__processRecords.allocations?.qualityMasterControl?{allocations:{...b.envelope.__processRecords.allocations,qualityMasterControl:encoded.__processRecords.allocations.qualityMasterControl}}:{})}});
}

