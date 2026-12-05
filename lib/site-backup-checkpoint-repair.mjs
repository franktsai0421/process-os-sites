import {check} from './site-backup-format.mjs';
import {rehydrateMissingCheckpointPhotos} from './piece-calibration-checkpoint.mjs';
import {verifyAttachment} from './site-backup-attachments.mjs';

// Adapt the real recovery writer's HEAD/conditional PUT/read-back sequence.
// Originals remain private to this transaction until its D1 witness succeeds.
// Archive reads are limited to the caller's previously validated evidence set.
export async function stageCheckpointRepairs({media,readArchive,lookup,readVersion}){
  const archived=new Set(),originals=new Map(),prepared=new Map();
  check(Array.isArray(media)&&media.length>0&&media.length<=8,'CUT_REPAIR_LIMIT');
  let total=0;
  for(const item of media){
    check(/^(piece-calibration|routine-equipment)\/photos\/[a-f0-9]{64}$/.test(item.key)&&
      !originals.has(item.key)&&Number.isSafeInteger(item.size)&&item.size>0,'CUT_REPAIR_MEDIA');
    total+=item.size;check(total<=1024*1024,'CUT_REPAIR_LIMIT');
    const previous=await lookup(item.key);
    check(previous,'CUT_REPAIR_UNENROLLED');
    originals.set(item.key,previous.descriptor?JSON.parse(previous.descriptor):null);
    archived.add('piece-calibration/recovery/v1/media/'+item.key);
  }
  const description=key=>prepared.get(key)?.descriptor||originals.get(key);
  const metadata=d=>({size:d.size,httpMetadata:{contentType:d.type}});
  const overlay={
    async head(key){const d=description(key);return d?metadata(d):null;},
    async get(key,options){
      if(archived.has(key))return readArchive(key,options);
      const d=description(key);check(d,'CUT_REPAIR_MEDIA');
      const raw=prepared.get(key)?.raw||await readVersion(d);
      return {...metadata(d),body:new Response(raw).body};
    },
    async put(key,input,options){
      check(originals.has(key)&&!description(key)&&options.onlyIf?.etagDoesNotMatch==='*','CUT_REPAIR_CONFLICT');
      const raw=input.slice(),type=options.httpMetadata.contentType;
      const digest=await verifyAttachment({key,size:raw.length,type},raw,{});
      prepared.set(key,{raw,descriptor:{sha256:digest,size:raw.length,type,metadata:{}}});
    }
  };
  await rehydrateMissingCheckpointPhotos(overlay,media);
  return {prepared,paths:[...originals.keys()]};
}
