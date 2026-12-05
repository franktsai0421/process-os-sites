// Candidate first-generation copy only. This function receives a read-only
// source capability. An individual copy cannot attest an entire legacy bucket.
import {check,hex} from './site-backup-format.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

export async function enrollEquipmentPhoto({readLegacy,catalog,operation,id,version,etag}){
  check(typeof id==='string'&&hex.test(id)&&typeof version==='string'&&version.length>0&&version.length<=256&&
    typeof etag==='string'&&etag.length>0&&etag.length<=256,'CUT_LEGACY_LOCATION');
  const path='routine-equipment/photos/'+id;
  const obj=await readLegacy(path,{onlyIf:{etagMatches:etag}});
  check(obj?.body&&obj.version===version&&obj.etag===etag&&obj.size>0&&obj.size<=5_000_000,'CUT_LEGACY_CHANGED');
  // The equipment producer writes a content type alone. Additional properties
  // require a defined portable representation before this adapter may proceed.
  check(typeof obj.httpMetadata?.contentType==='string'&&Object.entries(obj.httpMetadata).every(([key,value])=>value==null||key==='contentType')&&
    Object.keys(obj.customMetadata||{}).length===0,'CUT_LEGACY_METADATA');
  const raw=await readBoundedBody(obj.body,obj.size);
  check(raw.length===obj.size,'CUT_LEGACY_CHANGED');
  // Generation zero prevents a delayed baseline page from replacing an
  // already committed upload, metadata update, or tombstone at this path.
  return catalog.photo({operation,expectedSequence:0,path,raw,type:obj.httpMetadata.contentType});
}
