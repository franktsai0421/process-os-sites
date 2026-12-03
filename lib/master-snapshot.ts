import {masterCatalogRowId} from './master-document-boundary';
import {cloneDraft, DraftConflict} from './shared-draft';
type Snapshot=Record<string,unknown>;
type Entity=Record<string,unknown>&{id:string};
const rows=(value:unknown):Entity[]=>{if(!Array.isArray(value))throw new DraftConflict('CATALOG_ARRAY_REQUIRED',422);return value;};
const str=(value:unknown)=>typeof value==='string'?value:'';

// Stable IDs are additive V3 working metadata. Legacy version payloads are not rewritten.
export function normalizeMasterSnapshot(snapshot:Snapshot,scope:string):Snapshot{
 const next=cloneDraft(snapshot);
 if(scope!=='PROCESS'){
  for(const key of ['products','lines','categoryGroups'] as const){
   const list=key==='categoryGroups'?next[key]||[]:next[key];
   next[key]=rows(list).map(row=>({...row,id:masterCatalogRowId(key,row),
    ...(key==='lines'?{stages:rows(row.stages).map(stage=>({...stage,id:stage.id||'stage:'+str(stage.code)}))}:{})}));
  }
 }else for(const templates of Object.values(next))for(const template of rows(templates)){
   if(['machine-assembly','machine-setting'].includes(str(template.presetKey)))template.equipment ||= [];
 }
 return next;
}
