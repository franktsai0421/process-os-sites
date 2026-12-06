import {BackupError,check,decode,hex,limits,privateField,sha,sameKeys} from './site-backup-format.mjs';
import {authoringContext,authoringGroup,authoringGroups,historicalSlot,validateAuthoring} from './site-backup-legacy-authoring.mjs';
import {photoStateModules} from './snapshot-photo-references.mjs';

export const recordPath=/^(snapshots|state-records\/v1)\/([a-f0-9]{64})\.json$/;
const collections=new Set(['photos','mediaItems','methodPhotos','standardPhotos']);
const ownerModules=photoStateModules;
export const storageOnly=/^(?:(?:snapshots|state-records\/v1|delivery\/v1)\/[a-f0-9]{64}\.json|state-chunks\/v1\/(?:packs\/[a-f0-9]{64}|manifests\/[a-f0-9]{64}\.json)|process-import\/v1\/[a-f0-9]{64}\/(?:manifest\.json|chunks\/c(?:0|[1-9][0-9]*)))$/;
const resourcePath=/^(?:[-\w]+\/(?:photos|photo-uploads|page-uploads)\/|process-authoring\/photos\/|company-assets\/|delivery\/media\/|canonical-images\/|piece-calibration\/recovery\/|web-feedback\/v1\/|access-events\/v1\/exports\/)/;
const photoURL=/^\/api\/(iqc|ipqc-ab|ipqc-c|routine-equipment|routine-fqc(?:\/page)?|routine-iqc|tooling|mold-inspection|piece-calibration)\/photo\?id=([0-9a-f]{64})$/;
// Preserve formatting when its JSON tokens match the sanitized serialization.
// Parsing alone loses duplicate members; never carry discarded input bytes
// into the portable frame merely because the parsed objects compare equal.
export function portableJson(raw,value){
  const safe=JSON.stringify(value);
  if(raw===safe)return raw;
  let offset=0,quoted=false,escaped=false;
  for(let i=0;i<raw.length;i++){
    const c=raw[i];
    if(!quoted&&(c===' '||c==='\n'||c==='\r'||c==='\t'))continue;
    if(c!==safe[offset++])return safe;
    if(escaped)escaped=false;
    else if(quoted&&c==='\\')escaped=true;
    else if(c==='"')quoted=!quoted;
  }
  return offset===safe.length?raw:safe;
}
// A JSON parser alone loses duplicate members. A newly admitted manifest
// must have an unambiguous source representation, including on slot replay.
export function checkAuthoringRoot(raw,parsed){
  const manifest=parsed?.__processRecords;
  if(manifest&&[manifest.values,manifest.legacySources,manifest.allocations].some(group=>
    group&&typeof group==='object'&&Object.keys(group).some(historicalSlot))){
    check(portableJson(raw,parsed)===raw,'BACKUP_AUTHORING_AMBIGUOUS');
  }
}
export function createGraph({read,keys,decodeChunks,records={}}){
  const documents=new Map(),required=new Set(),cache=new Map();
  let documentBytes=0,activeBytes=0;
  function requireKey(key){
    check(keys.has(key),'BACKUP_REFERENCE_MISSING');check(!storageOnly.test(key),'BACKUP_UNSUPPORTED_REFERENCE');
    required.add(key);
  }
  async function render(ref,module,depth){
    const size=records.inputSize?.(ref.key)||0;
    check(activeBytes+size<=limits.document,'BACKUP_DOCUMENT_WORKING_CAPACITY');
    activeBytes+=size;
    try{
      const data=await read(ref.key);check(sha(data)===ref.sha256,'BACKUP_SOURCE_HASH');
      const original=decode(data),parsed=JSON.parse(original);
      if(records.portableStrings)checkAuthoringRoot(original,parsed);
      if(module==='platformUsers')check(Array.isArray(parsed)&&parsed.every(u=>u&&typeof u.id==='string'),'BACKUP_ACCOUNT_LAYOUT');
      const next=await visit(parsed,module,'',depth+1);
      if(module.startsWith('recovery:')||module.startsWith('editor:'))check(portableJson(original,next)===original,'BACKUP_AUTHORING_REDACTION');
      if(records.portableStrings)return portableJson(original,next);
      const serialized=JSON.stringify(next);
      return JSON.stringify(parsed)===serialized?original:serialized;
    }finally{activeBytes-=size;}
  }
  async function record(ref,module,depth,immutable=false){
    const match=recordPath.exec(ref?.key);
    check(match&&ref.sha256===match[2]&&sameKeys(ref,['key','sha256']),'BACKUP_RECORD_REFERENCE');
    if(immutable&&records.immutable)return records.immutable(ref,module,depth,()=>record(ref,module,depth));
    if(records.defer?.(ref.key,module,depth))return ref;
    const token=ref.key+'@'+module+(records.cacheLane?.()||'');
    const previous=cache.get(token);
    if(previous&&previous.depth>=depth)return previous.result;
    const text=await render(ref,module,depth),digest=sha(text),key=match[1]+'/'+digest+'.json';
    if(records.save)records.save(key,text,ref,module,depth);
    else if(!documents.has(key)){
      documentBytes+=new TextEncoder().encode(text).length;
      check(documentBytes<=limits.header,'BACKUP_DOCUMENT_CAPACITY');documents.set(key,text);
    }
    check(previous||cache.size<limits.objects*16,'BACKUP_RECORD_CONTEXT_CAPACITY');
    const result={key,sha256:digest};cache.set(token,{depth,result});return result;
  }
  async function visit(value,module='',field='',depth=0,layout=''){
    check(depth<=64,'BACKUP_DEPTH');
    if(module.startsWith('recovery:')||module.startsWith('editor:')){
      validateAuthoring(module,value);
      const safe=await visit(value,'',field,depth);
      check(JSON.stringify(safe)===JSON.stringify(value),'BACKUP_AUTHORING_REDACTION');
      return safe;
    }
    if(Array.isArray(value)){
      const out=[];
      for(const item of value){
        if(module&&collections.has(field)){
          const id=typeof item==='string'?item:item?.id;
          if(hex.test(id))requireKey(module+'/photos/'+id);
          else if(['mold-inspection','piece-calibration'].includes(module)&&field==='photos')throw new BackupError('BACKUP_PHOTO_REFERENCE');
        }
        out.push(await visit(item,module,'',depth+1));
      }
      return out;
    }
    if(value&&typeof value==='object'){
      if(Object.hasOwn(value,'__processChunks')){
        check(typeof decodeChunks==='function','BACKUP_CHUNK_PROFILE');
        const logical=await decodeChunks(value);return visit(logical,module,'',depth+1);
      }
      if(recordPath.test(value.key||''))return record(value,module,depth,field==='__immutableBody');
      if(Object.hasOwn(value,'__immutableBody'))check(sameKeys(value,['__immutableBody'])&&recordPath.test(value.__immutableBody?.key||''),'BACKUP_RECORD_REFERENCE');
      if(Object.hasOwn(value,'__processR2'))check(recordPath.test(value.__processR2?.key||''),'BACKUP_RECORD_REFERENCE');
      if(Object.hasOwn(value,'__processRecords')){
        const m=value.__processRecords;
        check(m?.version===1&&m.values&&Object.keys(m).every(k=>['version','values','legacySources','allocations'].includes(k)),'BACKUP_RECORD_REFERENCE');
        for(const group of [m.values,m.legacySources||{},m.allocations||{}])for(const ref of Object.values(group))check(recordPath.test(ref?.key||''),'BACKUP_RECORD_REFERENCE');
      }
      if(module==='routine-equipment'&&value.photoSource?.webSha256&&!value.photoId&&!value.photoHidden)requireKey('routine-equipment/photos/'+value.photoSource.webSha256);
      const memberMap=layout==='values'||layout==='legacySources';
      const editors=memberMap?authoringGroup(value,layout==='legacySources'):[];
      if(records.portableStrings&&Object.hasOwn(value,'__processRecords'))authoringGroups(value.__processRecords);
      const out=Object.create(null);
      for(const [k,v] of Object.entries(value)){
        check(!['__proto__','prototype','constructor'].includes(k),'BACKUP_JSON_KEY');
        if(privateField(k))continue;
        if(k==='platformUsers'&&typeof v==='string'){
          let list;try{list=JSON.parse(v);}catch{throw new BackupError('BACKUP_ACCOUNT_LAYOUT');}
          check(Array.isArray(list)&&list.every(u=>u&&typeof u.id==='string'),'BACKUP_ACCOUNT_LAYOUT');
        }
        const context=memberMap?authoringContext(k,editors):'';
        if(context){
          check(recordPath.test(v?.key),'BACKUP_RECORD_REFERENCE');
          out[k]=await record(v,context,depth+1);
        }else{
          const nextLayout=records.portableStrings&&k==='__processRecords'?'manifest':
            layout==='manifest'&&(k==='values'||k==='legacySources')?k:'';
          out[k]=await visit(v,k==='platformUsers'?k:(Object.hasOwn(ownerModules,k)?ownerModules[k]:module),k,depth+1,nextLayout);
        }
      }
      return out;
    }
    if(typeof value!=='string')return value;
    if(/^\s*[[{]/.test(value)){
      let parsed;try{parsed=JSON.parse(value);}catch{return value;}
      if(records.portableStrings)checkAuthoringRoot(value,parsed);
      const next=await visit(parsed,module,field,depth+1);
      if(records.portableStrings)return portableJson(value,next);
      return JSON.stringify(parsed)===JSON.stringify(next)?value:JSON.stringify(next);
    }
    if(value&&((field==='photoId'&&['piece-calibration','routine-equipment'].includes(module))||
      (field==='referencePhotoId'&&module==='mold-inspection')||(field==='checkpoint'&&module==='piece-calibration'))){
      check(hex.test(value),'BACKUP_PHOTO_REFERENCE');
    }
    if(hex.test(value)){
      if(field==='photoId')requireKey((module==='routine-fqc'?'routine-fqc':'routine-equipment')+'/photos/'+value);
      if(field==='referencePhotoId'&&module==='mold-inspection')requireKey('tooling/photos/'+value);
      if(field==='checkpoint'&&module==='piece-calibration')requireKey('piece-calibration/recovery/v1/'+value+'.json');
    }
    const photo=photoURL.exec(value),canvas=/^\/api\/process-authoring\/photo\?line=([A-Za-z0-9_-]{1,64})&id=([a-f0-9]{64})$/.exec(value);
    const media=/^\/api\/state-media\?id=([a-f0-9]{64})$/.exec(value);
    const canonical=/^\/api\/canonical-assets\?id=([a-f0-9]{64})&version=([a-f0-9]{64})(?:#asset-\1)?$/.exec(value);
    if(photo)requireKey(photo[1].replace('/page','')+'/photos/'+photo[2]);
    else if(canvas)requireKey('process-authoring/photos/'+canvas[1]+'/'+canvas[2]);
    else if(media)requireKey('delivery/media/'+media[1]);
    else if(canonical)requireKey('canonical-images/'+canonical[1]+'/'+canonical[2]+'.webp');
    else if(/^asset:[a-f0-9]{64}$/.test(value)){
      const prefix='canonical-images/'+value.slice(6)+'/';
      const matches=records.assetVersions?await records.assetVersions(prefix):[...keys].filter(key=>key.startsWith(prefix));
      check(matches.length,'BACKUP_REFERENCE_MISSING');matches.forEach(requireKey);
    }else if(/^\/api\/(?:[^?]+\/photo|state-media|canonical-assets)(?:\?|$)/.test(value))throw new BackupError('BACKUP_UNSUPPORTED_REFERENCE');
    else if(resourcePath.test(value)||keys.has(value))requireKey(value);
    else if(recordPath.test(value)||value.startsWith('state-chunks/'))throw new BackupError('BACKUP_UNSUPPORTED_REFERENCE');
    return value;
  }
  return {visit,required,requireKey,documents,render};
}
