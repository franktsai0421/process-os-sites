import {masterCatalogRowId} from './master-document-boundary';
import {DraftConflict} from './shared-draft';

type Row=Record<string,unknown>;
const rows=(value:unknown):Row[]=>Array.isArray(value)?value:[];

// Owner records retain their full route. Filter only the approved selection DTO.
export function selectableMasterCatalog(catalog:Row,validation=false):Row {
  const inactive=new Set(rows(catalog.lines).flatMap(line=>rows(line.stages).filter(stage=>stage.active===false).map(stage=>stage.code)));
  if(!inactive.size && !validation)return catalog;
  const filtered=(value:unknown)=>Array.isArray(value)?value.filter(code=>!inactive.has(code)):value;
  return {...catalog,lines:rows(catalog.lines).map(line=>({...line,stages:rows(line.stages).filter(stage=>stage.active!==false)})),
    products:rows(catalog.products).map(row=>({...row,stages:filtered(row.stages),
      ...(validation?{inactiveStages:Array.isArray(row.stages)?row.stages.filter(code=>inactive.has(code)):[]}:{})})),
    categoryGroups:rows(catalog.categoryGroups).map(row=>Array.isArray(row.defaultStages)?{...row,defaultStages:filtered(row.defaultStages)}:row)};
}

export function inactiveMasterStages(lines:unknown):Set<string>{
  return new Set(rows(lines).flatMap(line=>rows(line.stages).filter(stage=>stage.active===false).map(stage=>String(stage.code))));
}

// Compare bindings, never names or row positions. A fixed pending case may
// retain its original links, but cannot activate a newly bound inactive stage.
export function checkNewStageReferences(scope:string,before:Row,after:Row,inactive:Set<string>){
  if(!inactive.size)return;
  const refuse=(stage:string):never=>{throw new DraftConflict('INACTIVE_STAGE_REFERENCE',409,{stage});};
  if(scope==='PROCESS'){
    for(const stage of inactive){
      if(Object.hasOwn(after,stage)&&!Object.hasOwn(before,stage))refuse(stage);
      const known=new Set(rows(before[stage]).map(template=>template.id));
      if(rows(after[stage]).some(template=>!known.has(template.id)))refuse(stage);
    }
    return;
  }
  for(const [key,field] of [['products','stages'],['categoryGroups','defaultStages']] as const){
    const old=new Map(rows(before[key]).map(row=>[masterCatalogRowId(key,row),row]));
    for(const row of rows(after[key])){
      const prior=old.get(masterCatalogRowId(key,row)),route=row[field];
      if(!Array.isArray(route))continue;
      const previous=prior?.line===row.line && Array.isArray(prior?.[field])?prior[field] as unknown[]:[];
      for(const code of route)if(typeof code==='string' && inactive.has(code) && !previous.includes(code))refuse(code);
    }
  }
}
