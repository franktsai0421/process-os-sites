import {readState,identity,can,responseHeaders} from '@/lib/process-state';
import {catalogStageInputs,catalogStageTarget,resolveCatalogStage} from '@/lib/master-catalog-stage-reference';
import {DraftConflict} from '@/lib/shared-draft';
import {stageReferenceRecord} from '@/lib/master-stage-references';

export async function GET(request:Request){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:responseHeaders});
 try{
  const query=new URL(request.url).searchParams,scope=query.get('scope')||'';
  if(query.getAll('scope').length!==1||!['AB','C'].includes(scope))return reply({error:'SCOPE_INVALID'},422);
  const selector={stage:query.get('stage')||'',source:query.get('source')||'',recordId:query.get('recordId')||'',kind:query.get('kind')||''};
  if(Object.keys(selector).some(key=>query.getAll(key).length!==1)||Object.values(selector).some(value=>!value||value.length>2000)||!['product-route','group-route','operation'].includes(selector.kind))return reply({error:'REFERENCE_INVALID'},422);
  const authKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
  const target=catalogStageTarget(selector);
  const authorized=async(state:Awaited<ReturnType<typeof readState>>)=>!!await identity(request,state) &&
    await can(request,state,scope.toLowerCase()+'.view') &&
    (!target || target.scope===scope || await can(request,state,target.scope.toLowerCase()+'.view'));
  const preflight=await readState({keys:authKeys});
  if(!await authorized(preflight))return reply({error:'FORBIDDEN'},403);
  // Resolve fixed catalog slots only from their own owner. Other source types
  // retain the original operation/workspace reader and permission checks.
  const state=await readState(target ? {keys:[...authKeys,'masterDataControl'],
    projectValue:(key,raw)=>key==='masterDataControl'?JSON.stringify(catalogStageInputs(JSON.parse(raw),target)):raw}
    : {deferHistory:true,deferDependencyHistory:true});
  if(!await authorized(state))return reply({error:'FORBIDDEN'},403);
  const master=target && JSON.parse(state.values.masterDataControl);
  const found=target ? await resolveCatalogStage(state.recordStorage?master:catalogStageInputs(master,target),target,selector)
    : stageReferenceRecord(state.values,selector);
  if(!found)return reply({error:'REFERENCE_NO_LONGER_AVAILABLE'},404);
  const sourceModule=found.reference.module==='current'?scope.toLowerCase():found.reference.module;
  if(!['ab','c','editor'].includes(sourceModule)||!await can(request,state,sourceModule+'.view'))return reply({error:'FORBIDDEN'},403);
  if(target){
    const fresh=await readState({keys:authKeys});
    if(!await authorized(fresh))return reply({error:'FORBIDDEN'},403);
    const sameMaster=state.recordStorage
      ? state.recordStorage.envelope.__processRecords.values.masterDataControl.sha256===
        fresh.recordStorage?.envelope.__processRecords.values.masterDataControl?.sha256
      : !fresh.recordStorage && state.values.masterDataControl===fresh.values.masterDataControl;
    if(fresh.revision!==state.revision || !sameMaster)return reply({error:'REFERENCE_CHANGED'},409);
  }
  const {record,context,reference}=found;
  // A focused read-only view; no private media payloads or unrelated fields.
  return reply({revision:state.revision,reference,record:{id:reference.recordId,code:record.code,number:record.number,name:record.name,nameVi:record.nameVi,
   line:record.line||context.line,category:record.category||context.category,workspaceId:context.id,
   stages:record.stages||record.defaultStages,productCodes:record.productCodes},
   moduleURL:sourceModule==='editor'?'/process/?system=process&view=editor':'/process/?system=process&view=data&dataTab='+sourceModule.toUpperCase()});
 }catch(error){return error instanceof DraftConflict && error.code==='REFERENCE_NO_LONGER_AVAILABLE'
  ?reply({error:error.code},404):reply({error:'REFERENCE_LOAD_FAILED'},503);}
}
