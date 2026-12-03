import {catalogStageTarget} from './master-catalog-stage-reference';
import type {stageReferences} from './master-stage-references';
import {readState,identity,can} from './process-state';
const authKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
export async function visibleStageReferences(request:Request,impact:ReturnType<typeof stageReferences>|undefined,scope=''){
 // The mutation checks ALL references. Only presentation is permission-filtered,
 // using fresh authority so a revoked session cannot receive reference details.
 const references=[];
 try{
  const state=await readState({keys:authKeys});
  if(await identity(request,state) && (scope!=='LINES'||await can(request,state,'lines.view'))){
   const allowed=new Map<string,boolean>();
   for(const row of impact?.references||[]){
    const rawModule=row.module==='current'?scope.toLowerCase():row.module,referenceModule=rawModule==='ab.catalog'?'ab':rawModule==='c.catalog'?'c':rawModule==='process'&&['process-stage','process-template'].includes(row.kind)?'templates':rawModule;
    // The combined LINES projection cannot attribute the legacy previous-working row to an authorized catalog.
    if((scope==='LINES'&&referenceModule==='lines')||!['ab','c','lines','editor','templates'].includes(referenceModule))continue;
    if(!allowed.has(referenceModule))allowed.set(referenceModule,await can(request,state,referenceModule+'.view'));
    if(!allowed.get(referenceModule))continue;
    if(referenceModule==='templates'){references.push(row);continue;}
    const recordId=row.recordId||row.id;
    // Only approved AB/C slots name the same source in the combined validator and the exact record reader.
    const target=scope==='LINES'?catalogStageTarget({...row,recordId}):undefined;
    if(target&&target.scope.toLowerCase()!==referenceModule)continue;
    const detailScope=scope==='LINES'?(target?.slot==='active'?target.scope:undefined):scope;
    if(!detailScope){references.push(row);continue;}
    references.push({...row,detailQuery:new URLSearchParams({scope:detailScope,stage:row.stage,source:row.source,recordId,kind:row.kind}).toString(),
     resolveUrl:referenceModule==='editor'?'/process/?system=process&view=editor':'/process/?system=process&view=data&dataTab='+(referenceModule==='lines'?'line-admin':referenceModule.toUpperCase())});
   }
  }
 }catch{/* Keep the deletion denied; unavailable authorization hides all details. */}
 const details={total:impact?.total||0,references,truncated:impact?.truncated===true,hidden:(impact?.total||0)>references.length};
 return details;
}
