import {Buffer} from 'node:buffer';
import {check,decode,limits,sha} from './site-backup-format.mjs';
import {photoTypeMatches} from '../public/process/photo-policy.mjs';
import {startupCase} from './startup-assets.mjs';
import {problemExportReadme} from './problem-export';
import {zipFiles} from './web-feedback-zip';
import {prepareFeedbackArchive} from './snapshot-format-plan.mjs';

const mediaKey=/^(?:(?:iqc|ipqc-ab|ipqc-c|tooling|routine-equipment|routine-fqc|routine-iqc|mold-inspection|piece-calibration)\/photos|process-authoring\/photos\/[A-Za-z0-9_-]{1,64}|company-assets\/objects|delivery\/media|piece-calibration\/recovery\/v1\/media\/(?:piece-calibration|routine-equipment)\/photos)\/([a-f0-9]{64})$/;
const canonicalKey=/^canonical-images\/([a-f0-9]{64})\/([a-f0-9]{64})\.webp$/;
export const jsonResource=/^(?:company-assets\/index\.json|(?:routine-fqc\/page-uploads|ipqc-ab\/photo-uploads)\/[A-Za-z0-9_%.-]+\/[a-f0-9-]{36,64}|piece-calibration\/recovery\/v1\/[a-f0-9]{64}\.json)$/;
export const isMediaKey=k=>mediaKey.test(k)||canonicalKey.test(k)||/^web-feedback\/v1\/(?:ATT-[\w-]{10,100}|H-[\w-]{10,100}\.zip)$/.test(k)||/^access-events\/v1\/exports\/AE-[\da-f-]{36}\.zip$/.test(k);
export function checkAssetIndex(index,validate){
  validate(index);
  for(const asset of index.assets.filter(a=>a.contentType==='application/javascript')){
    check(startupCase.files.some(f=>asset.key==='company-assets/objects/'+f.sha256&&asset.path==='/process/data/'+f.name&&asset.bytes===f.bytes),'BACKUP_UNSUPPORTED_EXECUTABLE');
  }
}
function approvedZip(raw,source,ids,checkOriginalJson){
  const view=new DataView(raw.buffer,raw.byteOffset,raw.length),entries=[],names=new Set();let at=0;
  while(at+30<=raw.length&&view.getUint32(at,true)===0x04034b50){
    const size=view.getUint32(at+18,true),n=view.getUint16(at+26,true),start=at+30+n;
    check(n>0&&n<=150&&start+size<=raw.length&&entries.length<512,'BACKUP_ZIP_LAYOUT');
    const path=decode(raw.subarray(at+30,start));
    check(!names.has(path)&&(['problems.json','manifest.json','README.txt'].includes(path)||source==='helper'&&/^images\/\d{3}-\d{2}\.(png|jpg|webp)$/.test(path)),'BACKUP_ZIP_MEMBER');
    names.add(path);entries.push({path,bytes:raw.subarray(start,start+size)});at=start+size;
  }
  check(sha(zipFiles(entries))===sha(raw),'BACKUP_ZIP_LAYOUT');
  const get=name=>{const entry=entries.find(e=>e.path===name);check(entry,'BACKUP_ZIP_MEMBER');return entry.bytes;};
  check(decode(get('README.txt'))===problemExportReadme,'BACKUP_ZIP_MEMBER');
  const infoText=decode(get('problems.json')),manifestText=decode(get('manifest.json'));
  const info=JSON.parse(infoText),manifest=JSON.parse(manifestText);
  checkOriginalJson?.(infoText,info);checkOriginalJson?.(manifestText,manifest);
  check(info.schemaVersion===1&&info.source===source&&info.scope==='selected-records-only'&&Array.isArray(info.records)&&info.count===info.records.length&&JSON.stringify(info.records.map(r=>r.id))===JSON.stringify(ids),'BACKUP_REPORT_RELATION');
  check(manifest.schemaVersion===1&&manifest.source===source&&manifest.generatedAt===info.generatedAt&&manifest.files.length===entries.length-1&&new Set(manifest.files.map(f=>f.path)).size===manifest.files.length,'BACKUP_ZIP_MANIFEST');
  for(const f of manifest.files){const data=get(f.path);check(f.path!=='manifest.json'&&data.length===f.size&&sha(data)===f.sha256,'BACKUP_ZIP_MANIFEST');}
  const images=new Set();
  for(const item of info.records)for(const a of item.attachments||[]){
    const data=get(a.path);check(a.path.startsWith('images/')&&data.length===a.size&&sha(data)===a.sha256,'BACKUP_REPORT_RELATION');check(photoTypeMatches(data,{'jpg':'image/jpeg','png':'image/png','webp':'image/webp'}[a.path.split('.').at(-1)]),'BACKUP_UNSUPPORTED_CONTAINER');images.add(a.path);
  }
  check(entries.filter(e=>e.path.startsWith('images/')).every(e=>images.has(e.path)),'BACKUP_REPORT_RELATION');
  return {info,manifest};
}
export async function verifyAttachment(item,raw,{feedback,events,tables,keys,visit,checkOriginalJson}){
  const {key,type}=item,digest=sha(raw);check(raw.length===item.size&&raw.length<=limits.object,'BACKUP_OBJECT_SIZE');
  const image=mediaKey.exec(key),canonical=canonicalKey.exec(key);
  if(image||canonical){
    if(key.startsWith('delivery/media/')){
      check(sha('data:'+type+';base64,'+Buffer.from(raw).toString('base64'))===image[1],'BACKUP_MEDIA_HASH');
    }else check(digest===(canonical?.[2]||image[1]),'BACKUP_MEDIA_HASH');
    if(type==='application/javascript'){
      check(key.startsWith('company-assets/objects/')&&startupCase.files.some(f=>f.sha256===digest&&f.bytes===raw.length),'BACKUP_UNSUPPORTED_EXECUTABLE');
    }else if(type==='application/json'&&key.startsWith('company-assets/objects/')){
      const text=decode(raw),obj=JSON.parse(text);checkOriginalJson?.(text,obj);check(JSON.stringify(await visit(obj))===JSON.stringify(obj),'BACKUP_UNSAFE_ATTACHMENT');
    }else if(!photoTypeMatches(raw,type)){
      const brand=Buffer.from(raw.subarray(4,12)).toString('latin1');
      check(type==='image/avif'&&/^ftyp(?:avif|avis)/.test(brand)||key.startsWith('delivery/media/')&&(
        ['video/mp4','video/quicktime'].includes(type)&&brand.startsWith('ftyp')||type==='video/webm'&&Buffer.from(raw.subarray(0,4)).toString('hex')==='1a45dfa3'||type==='video/ogg'&&decode(raw.subarray(0,4))==='OggS'),'BACKUP_UNSUPPORTED_CONTAINER');
    }
  }else if(key.startsWith('web-feedback/v1/')&&!key.endsWith('.zip')){
    const row=feedback.attachments.find(a=>key==='web-feedback/v1/'+a.id);
    check(row&&row.sha256===digest&&row.size===raw.length&&row.type===type&&photoTypeMatches(raw,type),'BACKUP_ATTACHMENT_RELATION');
  }else{
    const access=key.startsWith('access-events/v1/exports/'),row=access?events.find(r=>key==='access-events/v1/exports/'+r.id+'.zip'):feedback.handoffs.find(r=>key==='web-feedback/v1/'+r.id+'.zip');
    check(row&&row.sha256===digest&&row.size===raw.length&&type==='application/zip','BACKUP_REPORT_RELATION');
    if(access||row.profile==='approved-helper-v1'){
      const {info,manifest}=approvedZip(raw,access?'access':'helper',access?JSON.parse(row.ids):row.issues.map(i=>i.id),checkOriginalJson);
      for(const value of [info,manifest])check(JSON.stringify(await visit(value))===JSON.stringify(value),'BACKUP_UNSAFE_ATTACHMENT');
    }else{
      const plan=await prepareFeedbackArchive({object:{key,size:raw.length},tables,knownKeys:keys,readRange:async(_key,o,n)=>raw.subarray(o,o+n)});
      // Only the existing redactor's canonical byte representation is portable.
      check(plan.sha256===digest,'BACKUP_LEGACY_REPORT_REQUIRES_NORMALIZATION');
    }
  }
  if(item.sha256)check(digest===item.sha256,'BACKUP_MEDIA_HASH');
  return digest;
}
export function attachmentMetadata(pin){
  const original=pin.customMetadata||{},meta={};
  // Preserve business lookup metadata without forwarding arbitrary private metadata.
  for(const key of ['sha256','sourceSha256','webSha256','inputHash','uploadId','actorId','provenanceVersion','createdBy','createdAt']){
    if(original[key]!==undefined){check(typeof original[key]==='string'&&original[key].length<=120,'BACKUP_METADATA');meta[key]=original[key];}
  }
  check(Object.keys(original).every(k=>Object.hasOwn(meta,k)),'BACKUP_UNSUPPORTED_METADATA');
  return meta;
}
