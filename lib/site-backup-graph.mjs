import {check,decode,hex,limits,privateField,sha,sameKeys} from './site-backup-format.mjs';
import {photoStateModules} from './snapshot-photo-references.mjs';

const recordPath=/^(snapshots|state-records\/v1)\/([a-f0-9]{64})\.json$/;
const collections=new Set(['photos','mediaItems','methodPhotos','standardPhotos']);
const ownerModules=photoStateModules;
export const storageOnly=/^(?:(?:snapshots|state-records\/v1|delivery\/v1)\/[a-f0-9]{64}\.json|state-chunks\/v1\/(?:packs\/[a-f0-9]{64}|manifests\/[a-f0-9]{64}\.json)|process-import\/v1\/[a-f0-9]{64}\/(?:manifest\.json|chunks\/c(?:0|[1-9][0-9]*)))$/;
const resourcePath=/^(?:[-\w]+\/(?:photos|photo-uploads|page-uploads)\/|process-authoring\/photos\/|company-assets\/|delivery\/media\/|canonical-images\/|piece-calibration\/recovery\/|web-feedback\/v1\/|access-events\/v1\/exports\/)/;
const photoURL=/^\/api\/(iqc|ipqc-ab|ipqc-c|routine-equipment|routine-fqc(?:\/page)?|routine-iqc|tooling|mold-inspection|piece-calibration)\/photo\?id=([0-9a-f]{64})$/;
export function createGraph({read,keys,decodeChunks}){
  const documents=new Map(),required=new Set(),cache=new Map();
  let documentBytes=0;
  function requireKey(key){
    check(keys.has(key),'BACKUP_REFERENCE_MISSING');check(!storageOnly.test(key),'BACKUP_UNSUPPORTED_REFERENCE');
    required.add(key);
  }
  async function record(ref,module,depth){
    const match=recordPath.exec(ref?.key);
    check(match&&ref.sha256===match[2]&&sameKeys(ref,['key','sha256']),'BACKUP_RECORD_REFERENCE');
    const token=ref.key+'@'+module;
    if(cache.has(token))return cache.get(token);
    const data=await read(ref.key);check(sha(data)===ref.sha256,'BACKUP_SOURCE_HASH');
    const original=decode(data),parsed=JSON.parse(original);
    if(module==='platformUsers')check(Array.isArray(parsed)&&parsed.every(u=>u&&typeof u.id==='string'),'BACKUP_ACCOUNT_LAYOUT');
    const next=await visit(parsed,module,'',depth+1);
    const text=JSON.stringify(parsed)===JSON.stringify(next)?original:JSON.stringify(next);
    const digest=sha(text),key=match[1]+'/'+digest+'.json';
    if(!documents.has(key)){documentBytes+=new TextEncoder().encode(text).length;check(documentBytes<=limits.header,'BACKUP_DOCUMENT_CAPACITY');documents.set(key,text);}
    const result={key,sha256:digest};cache.set(token,result);return result;
  }
  async function visit(value,module='',field='',depth=0){
    check(depth<=64,'BACKUP_DEPTH');
    if(Array.isArray(value)){
      const out=[];
      for(const item of value){
        if(module&&collections.has(field)){
          const id=typeof item==='string'?item:item?.id;
          if(hex.test(id))requireKey(module+'/photos/'+id);
          else if(['mold-inspection','piece-calibration'].includes(module)&&field==='photos')throw Error('BACKUP_PHOTO_REFERENCE');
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
      if(recordPath.test(value.key||''))return record(value,module,depth);
      if(Object.hasOwn(value,'__immutableBody'))check(sameKeys(value,['__immutableBody'])&&recordPath.test(value.__immutableBody?.key||''),'BACKUP_RECORD_REFERENCE');
      if(Object.hasOwn(value,'__processR2'))check(recordPath.test(value.__processR2?.key||''),'BACKUP_RECORD_REFERENCE');
      if(Object.hasOwn(value,'__processRecords')){
        const m=value.__processRecords;
        check(m?.version===1&&m.values&&Object.keys(m).every(k=>['version','values','legacySources','allocations'].includes(k)),'BACKUP_RECORD_REFERENCE');
        for(const group of [m.values,m.legacySources||{},m.allocations||{}])for(const ref of Object.values(group))check(recordPath.test(ref?.key||''),'BACKUP_RECORD_REFERENCE');
      }
      if(module==='routine-equipment'&&value.photoSource?.webSha256&&!value.photoId&&!value.photoHidden)requireKey('routine-equipment/photos/'+value.photoSource.webSha256);
      const out=Object.create(null);
      for(const [k,v] of Object.entries(value)){
        check(!['__proto__','prototype','constructor'].includes(k),'BACKUP_JSON_KEY');
        if(privateField(k))continue;
        if(k==='platformUsers'&&typeof v==='string'){
          let list;try{list=JSON.parse(v);}catch{throw Error('BACKUP_ACCOUNT_LAYOUT');}
          check(Array.isArray(list)&&list.every(u=>u&&typeof u.id==='string'),'BACKUP_ACCOUNT_LAYOUT');
        }
        out[k]=await visit(v,k==='platformUsers'?k:ownerModules[k]||module,k,depth+1);
      }
      return out;
    }
    if(typeof value!=='string')return value;
    if(/^\s*[[{]/.test(value)){
      let parsed;try{parsed=JSON.parse(value);}catch{return value;}
      const next=await visit(parsed,module,field,depth+1);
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
      const matches=[...keys].filter(key=>key.startsWith('canonical-images/'+value.slice(6)+'/'));
      check(matches.length,'BACKUP_REFERENCE_MISSING');matches.forEach(requireKey);
    }else if(/^\/api\/(?:[^?]+\/photo|state-media|canonical-assets)(?:\?|$)/.test(value))throw Error('BACKUP_UNSUPPORTED_REFERENCE');
    else if(resourcePath.test(value)||keys.has(value))requireKey(value);
    else if(recordPath.test(value)||value.startsWith('state-chunks/'))throw Error('BACKUP_UNSUPPORTED_REFERENCE');
    return value;
  }
  return {visit,required,requireKey,documents};
}
