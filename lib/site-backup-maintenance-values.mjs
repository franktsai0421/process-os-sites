import {bytes,check,decode,sha,sameKeys} from './site-backup-format.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

export const maintenanceRowLimit=384*1024;
export function boundedValues(text){
  check(typeof text==='string'&&text.length<=maintenanceRowLimit&&bytes(text).length<=maintenanceRowLimit,'PREP_ROW_LIMIT');
  const value=JSON.parse(text);
  check(value&&typeof value==='object'&&!Array.isArray(value)&&!['__processR2','__processChunks','__processRecords'].some(k=>Object.hasOwn(value,k))&&Object.values(value).every(v=>typeof v==='string'),'PREP_ROW_LAYOUT');
  return value;
}
export async function maintenanceValues(stored,open){
  check(typeof stored==='string'&&stored.length<=maintenanceRowLimit,'PREP_ROW_LIMIT');
  const envelope=JSON.parse(stored);
  if(!Object.hasOwn(envelope,'__processR2'))return boundedValues(stored);
  const r=envelope.__processR2;
  check(r&&sameKeys(r,['sha256','key'])&&/^snapshots\/[a-f0-9]{64}\.json$/.test(r.key)&&r.key==='snapshots/'+r.sha256+'.json'&&
    Object.keys(envelope).every(k=>['__processR2','platformUsers','maintenanceMode'].includes(k)),'PREP_ROW_LAYOUT');
  const obj=await open(r.key);
  if(!obj?.body||!Number.isSafeInteger(obj.size)||obj.size<=0||obj.size>maintenanceRowLimit){
    if(obj?.body)void obj.body.cancel().catch(()=>{});
    throw Error('PREP_ROW_LIMIT');
  }
  const raw=await readBoundedBody(obj.body,obj.size);
  check(raw.length===obj.size&&sha(raw)===r.sha256,'PREP_SOURCE_CHANGED');
  const values=boundedValues(decode(raw));
  check(envelope.platformUsers===undefined||envelope.platformUsers===values.platformUsers,'PREP_ACCOUNT_MIRROR');
  if(envelope.maintenanceMode!==undefined){
    check(typeof envelope.maintenanceMode==='string','PREP_ROW_LAYOUT');values.maintenanceMode=envelope.maintenanceMode;
  }
  return values;
}
