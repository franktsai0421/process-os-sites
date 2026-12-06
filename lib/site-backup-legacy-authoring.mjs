// The adoption writer stores commitments to the original UTF-8 strings. A
// portable copy may keep this representation only when those bytes survive.
import {check,hex,privateField,sha} from './site-backup-format.mjs';

const recovery='processAuthoringRecovery',prefix='processEditor:';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const sameKeys=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export const oldEditor=name=>/^processEditor:[A-Za-z0-9_-]{1,64}(?::[A-Za-z0-9_-]{1,64})?$/.test(name);
const segment=/^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_-]*(?: [\p{L}\p{N}_-][\p{L}\p{M}\p{N}_-]*)*$/u;
const safePart=p=>p.length<=64&&p===p.normalize('NFKC')&&!/\p{Default_Ignorable_Code_Point}/u.test(p)&&segment.test(p)&&
  !['constructor','prototype','__proto__'].includes(p.toLowerCase())&&!privateField(p);
export function legacyEditor(name){
  if(!name.startsWith(prefix)||oldEditor(name)||privateField(name))return false;
  const parts=name.slice(prefix.length).split(':');
  return parts.length===2&&parts.every(safePart);
}
export const historicalSlot=name=>name===recovery||legacyEditor(name);
function identities(names){
  const folded=new Set();
  for(const n of names.filter(k=>k.startsWith(prefix))){
    const f=n.normalize('NFKC').toUpperCase().toLowerCase();
    check(!folded.has(f),'BACKUP_EDITOR_COLLISION');folded.add(f);
  }
}
export function authoringGroups(manifest){
  check(!object(manifest.allocations)||!Object.keys(manifest.allocations).some(historicalSlot),'OBS_SCOPE_ALLOCATIONS');
  const groups=[manifest.values,manifest.legacySources].filter(object);
  const names=[...new Set(groups.flatMap(Object.keys))];
  // The normal graph drops protected fields. Refuse ambiguous new editor
  // identities before redaction can make a historical workspace disappear.
  for(const n of names)if(n.startsWith(prefix)&&!oldEditor(n))check(!privateField(n),'BACKUP_EDITOR_IDENTITY');
  if(names.some(legacyEditor))identities(names);
}
export function authoringGroup(group,original=false){
  const names=Object.keys(group).filter(legacyEditor);
  if(names.length)check(Object.hasOwn(group,recovery)&&names.length<=256,'BACKUP_EDITOR_PROVENANCE');
  return names.map(name=>[name,original?group[name].sha256:null]);
}
export function authoringContext(key,editors){
  if(key===recovery)return 'recovery:'+JSON.stringify(editors);
  if(legacyEditor(key))return 'editor:'+key;
  return '';
}
const code='BACKUP_RECOVERY_LAYOUT';
function parse(raw,error=code){
  check(typeof raw==='string',error);
  try{return JSON.parse(raw);}catch{check(false,error);}
}
function editorDocument(key,doc){
  const [category,line]=key.slice(prefix.length).split(':');
  check(object(doc)&&doc.category===category&&doc.line===line&&object(doc.stages)&&
    Object.keys(doc).every(k=>['category','line','stages','savedAt'].includes(k))&&
    (!Object.hasOwn(doc,'savedAt')||typeof doc.savedAt==='string')&&
    Object.values(doc.stages).every(ops=>Array.isArray(ops)&&ops.every(op=>object(op)&&typeof op.id==='string')),'BACKUP_EDITOR_IDENTITY');
}
// The native codec can replace these object-valued fields with exact-body
// references. The ordinary graph separately fetches and verifies each body.
function matchesDraft(stored,original,field='',depth=0){
  check(depth<=64,code);
  if(stored===original)return true;
  if(!original||typeof original!=='object'||!stored||typeof stored!=='object')return false;
  if(sameKeys(stored,['__immutableBody'])&&['before','content','snapshot','working'].includes(field)){
    const ref=stored.__immutableBody,digest=sha(JSON.stringify(original));
    return sameKeys(ref,['key','sha256'])&&ref.sha256===digest&&ref.key==='state-records/v1/'+digest+'.json';
  }
  if(Array.isArray(stored)!==Array.isArray(original))return false;
  const keys=Object.keys(original);
  return keys.length===Object.keys(stored).length&&keys.every(k=>Object.hasOwn(stored,k)&&matchesDraft(stored[k],original[k],k,depth+1));
}
export function validateAuthoring(context,doc){
  if(context.startsWith('editor:')){editorDocument(context.slice(7),doc);return;}
  check(sameKeys(doc,['sourceRevision','sourceDigest','sourceHashes','recoveryValues','preservedSavedDrafts'])&&
    Number.isSafeInteger(doc.sourceRevision)&&doc.sourceRevision>=0&&object(doc.recoveryValues)&&object(doc.sourceHashes)&&Array.isArray(doc.preservedSavedDrafts),code);
  const values=doc.recoveryValues,hashes=doc.sourceHashes,names=Object.keys(values);
  check(names.length<=1024&&Object.hasOwn(values,'approvalVersions')&&sameKeys(hashes,names),code);
  identities(names);
  for(const name of names){
    check((name==='approvalVersions'||name==='publishedProcess'||oldEditor(name)||legacyEditor(name))&&!privateField(name)&&
      typeof values[name]==='string'&&hex.test(hashes[name])&&sha(values[name])===hashes[name],'BACKUP_RECOVERY_HASH');
    if(name.startsWith(prefix)){
      const parts=name.slice(prefix.length).split(':');
      check(parts.length===2&&parts.every(safePart),'BACKUP_EDITOR_IDENTITY');editorDocument(name,parse(values[name]));
    }
    if(name==='publishedProcess'){const v=parse(values[name]);check(v===null||typeof v==='object',code);}
  }
  // stableDraftJSON for a flat string->SHA map, including non-ASCII keys.
  const stable='{'+Object.keys(hashes).sort().map(k=>JSON.stringify(k)+':'+JSON.stringify(hashes[k])).join(',')+'}';
  check(sha(stable)===doc.sourceDigest,'BACKUP_RECOVERY_HASH');
  for(const [name,original] of JSON.parse(context.slice(9))){
    check(Object.hasOwn(values,name)&&(original===null||hashes[name]===original),'BACKUP_EDITOR_PROVENANCE');
  }
  const versions=parse(values.approvalVersions);
  check(Array.isArray(versions)&&versions.every(object),code);
  const drafts=new Map();
  for(const v of versions)if(v.status==='draft'){
    check(typeof v.id==='string'&&!drafts.has('version:'+v.id),code);drafts.set('version:'+v.id,v);
  }
  for(const saved of doc.preservedSavedDrafts){
    check(sameKeys(saved,['scope','sourceId','updatedAt','stages','legacyVersion']),code);
    const v=drafts.get(saved.sourceId);
    check(v&&saved.scope===JSON.stringify([v.category,v.line])&&saved.updatedAt===String(v.updatedAt||v.createdAt||'')&&
      matchesDraft(saved.stages,v.stages)&&matchesDraft(saved.legacyVersion,v),code);
    drafts.delete(saved.sourceId);
  }
  check(drafts.size===0,code);
}
