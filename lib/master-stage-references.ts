import {approvedMasterPageCatalog,approvedMasterProcessSource,isLinesOnlyMaster} from './master-approved-pages';
import {DraftConflict} from './shared-draft';
type Row=Record<string,unknown>;
const str=(v:unknown)=>typeof v==='string'?v:typeof v==='number'?String(v):'';
const object=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.map(object):[];
const parse=(raw:string|undefined):unknown=>raw?JSON.parse(raw):null;
export function masterStageCodes(catalog:unknown):string[]{
  return rows(object(catalog).lines).flatMap(line=>rows(line.stages).map(stage=>str(stage.code))).filter(Boolean);
}
export function removedMasterStages(before:unknown,after:unknown):string[]{
  const next=new Set(masterStageCodes(after));return masterStageCodes(before).filter(code=>!next.has(code));
}
// Code-only consumers bind to the original stage on its original line.
export function displacedStageCodes(before:unknown,after:unknown){
  const keys=(catalog:unknown)=>rows(object(catalog).lines).flatMap(line=>rows(line.stages).map(stage=>({
    code:str(stage.code),key:JSON.stringify([line.id,line.code,stage.id,stage.code])})));
  const next=new Set(keys(after).map(row=>row.key));
  return keys(before).filter(row=>!next.has(row.key)).map(row=>row.code);
}
export function removesLineWithStages(previous:unknown,next:unknown){
 const retained=rows(object(next).lines);
 return rows(object(previous).lines).some(line=>!retained.some(current=>line.id?current.id===line.id:current.code===line.code)&&rows(line.stages).length>0);
}
// Read every protected source from the same CAS revision. Client route cleanup
// cannot erase the evidence that a stage is still in use.
type ReferenceRow={stage:string;source:string;id:string;kind:string;module:string;recordId?:string};
function collectReferences(values:Record<string,string>,codes:string[],previous?:unknown,preparedMaster?:unknown,onRecord?:(row:ReferenceRow,record:Row,context:Row)=>void){
  if(!codes.length)return {total:0,references:[],truncated:false};
  const wanted=new Set(codes),result:ReferenceRow[]=[],seen=new Set<string>();
  const add=(stage:string,source:string,id:string,kind:string,module:string,record:Row,context:Row={})=>{const key=JSON.stringify([stage,source,id,kind]);if(wanted.has(stage)&&!seen.has(key)){seen.add(key);const row={stage,source,id,kind,module,recordId:str(record.id||id)};result.push(row);onRecord?.(row,record,context);}};
  const catalog=(value:unknown,source:string,module:string)=>{for(const p of rows(object(value).products))for(const stage of Array.isArray(p.stages)?p.stages:[])add(str(stage),source,str(p.code||p.id),'product-route',module,p);
    for(const group of rows(object(value).categoryGroups))for(const stage of Array.isArray(group.defaultStages)?group.defaultStages:[])add(str(stage),source,str(group.id||group.name),'group-route',module,group);};
  const operations=(value:unknown,source:string)=>{const record=object(value);for(const [stage,list]of Object.entries(object(record.stages)))for(const op of rows(list))add(stage,source,str(op.id||op.number),'operation','editor',op,record);
    for(const workspace of rows(record.workspaces))operations(workspace,source+'/'+str(workspace.id));};
  const master=object(preparedMaster??parse(values.masterDataControl));
  const mixed=isLinesOnlyMaster(master),independent=mixed||master.pageDraftLayout==='page-v1';
  const source=(scope:string,content:unknown,label:string)=>{
    if(independent&&scope==='PROCESS'){
      for(const [stage,templates] of Object.entries(object(content))){
        if(!Array.isArray(templates))throw Error('Invalid PROCESS stage');
        if(!templates.length)add(stage,label,stage,'process-stage','process',{id:stage});
        for(const template of rows(templates))add(stage,label,str(template.id),'process-template','process',template);
      }
    }else catalog(content,label,scope.toLowerCase());
  };
  if(independent){
    const process=approvedMasterProcessSource(master as Parameters<typeof approvedMasterProcessSource>[0]);
    source('PROCESS',process.content,'master:active:PROCESS');
  }
  if(independent){
    for(const scope of ['AB','C'] as const){
      const approved=approvedMasterPageCatalog(master as Parameters<typeof approvedMasterPageCatalog>[0],scope,'full');
      source(scope,approved.content,'master:active:'+scope);
    }
  }else for(const [scope,content]of Object.entries(object(master.active))){
    if(scope!=='PROCESS')source(scope,content,'master:active:'+scope);
  }
  const retired=(scope:unknown)=>master.pageDraftLayout==='page-v1'&&['AB','C'].includes(str(scope));
  for(const v of rows(master.versions))if(!retired(v.scope)&&['draft','pending','pending-test'].includes(String(v.status)))source(str(v.scope),v.snapshot,'master:'+String(v.id));
  for(const [scope,value]of Object.entries(object(master.workflowScopes))){
    if(retired(scope))continue;
    const flow=object(value);
    source(scope,flow.working,'master:working:'+scope);source(scope,object(flow.saved).content,'master:saved:'+scope);
    if(independent&&['AB','C','AB.catalog','C.catalog','PROCESS'].includes(scope))for(const item of rows(flow.cases)){
      if(item.status==='pending')source(scope,item.content,'master:pending:'+scope+':'+str(item.id));
    }
  }
  if(previous)catalog(previous,'master:previous-working','current');
  if(!values.processAuthoringControl){
    for(const version of rows(parse(values.approvalVersions)))if(['approved','draft','pending','pending-test'].includes(String(version.status)))operations(version,'editor:'+String(version.status)+':'+String(version.id));
    for(const [key,raw]of Object.entries(values))if(key.startsWith('processEditor:'))operations(parse(raw),key);
  }
  const authoring=object(parse(values.processAuthoringControl)),flow=object(authoring.workflow);
  // A declared editor owner supersedes the legacy ledger only after a valid
  // process:platform conversion. Both usage and removal must prove its live slots.
  if(independent&&Object.hasOwn(values,'processAuthoringControl')){
    const unavailable=()=>{throw new DraftConflict('REFERENCE_UNAVAILABLE',409);};
    const live=(value:unknown)=>Array.isArray(object(value).workspaces)&&rows(object(value).workspaces).every(w=>
      w.stages&&typeof w.stages==='object'&&!Array.isArray(w.stages)&&Object.values(object(w.stages)).every(Array.isArray));
    const pending=rows(flow.cases).filter(c=>c.status==='pending');
    if(flow.scope!=='process:platform'||!live(object(flow.active).content)||!live(flow.working)||
      !Array.isArray(flow.cases)||flow.saved&&!live(object(flow.saved).content)||
      (flow.pendingId?pending.length!==1||pending[0].id!==flow.pendingId:pending.length!==0)||
      pending.some(c=>!live(c.content)))unavailable();
  }
  for(const [label,content]of Object.entries({active:object(flow.active).content,working:flow.working,saved:object(flow.saved).content}))if(content)operations(content,'authoring:'+label);
  for(const c of rows(flow.cases))if(c.status==='pending')operations(c.content,'authoring:pending:'+str(c.id));
  return {total:result.length,references:result.slice(0,100),truncated:result.length>100};
}

export function stageReferences(values:Record<string,string>,codes:string[],previous?:unknown,preparedMaster?:unknown){return collectReferences(values,codes,previous,preparedMaster);}
// Resolve the exact current protected source, never substitute another snapshot
// when a history record or workspace no longer matches the link.
export function stageReferenceRecord(values:Record<string,string>,selector:{stage:string;source:string;recordId:string;kind:string}){
 let found:{reference:ReferenceRow;record:Row;context:Row}|undefined;
 collectReferences(values,[selector.stage],undefined,undefined,(reference,record,context)=>{
  if(reference.source===selector.source&&reference.recordId===selector.recordId&&reference.kind===selector.kind)found={reference,record,context};
 });return found;
}

// Totals for a selected line must include protected rows beyond the details cap.
export function usedMasterStageCodes(values:Record<string,string>,codes:string[],master:unknown){
 const used=new Set<string>();
 collectReferences(values,codes,undefined,master,row=>{used.add(row.stage);});
 return used;
}
