import {firstMissingRoutinePhoto} from '@/lib/routine-fqc-evidence';
import {itemScope} from '@/lib/routine-fqc-item-period';
import {assertNotResetRetired} from '@/lib/routine-reset-ledger';
import { isRoutineAdmin } from '@/lib/routine-schedule-owner';
import {routinePageApprovedQuery,routinePageApprovedControl,routinePageApprovedRows,routinePageApprovedVersion,routinePageHistoryProjection} from '@/lib/routine-page-approved-history';
import {recordJSONResponse} from '@/lib/state-records-response';
import {compactWorkflowPayload} from '@/lib/workflow-wire';
import {env} from 'cloudflare:workers';
import {readState,identity,can,sameOrigin,encodeValues,stateRevisionIsCurrent,responseHeaders} from '@/lib/process-state';
import {workflowAccess,sharedCaseMetadata} from '@/lib/versioned-shared-workflow';
import {DraftConflict,cloneDraft} from '@/lib/shared-draft';
import {RF_KEY,parseRoutine,companyDate,routineSources,routineCatalog,fqcPlannerJobs,fqcSourcesById} from '@/lib/routine-fqc';
import {parseRoutinePage,executeRoutinePage,executeRoutinePageDomain,assertRoutinePageReceiptAccess,routinePageDocuments,routinePageAvailability,routinePageReviewContext,routineWholePagePhotoIds,type RoutineWholePageCommand,type RoutinePageDomainCommand,type RoutinePageReceiptOwner} from '@/lib/routine-fqc-page';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:responseHeaders});
const enabled=(request:Request,state:Awaited<ReturnType<typeof readState>>)=>state.values.routineFqcEnabled==='1'||['localhost','127.0.0.1'].includes(new URL(request.url).hostname)&&new URL(request.url).port==='3040';
async function access(request:Request,state:Awaited<ReturnType<typeof readState>>){const base=await workflowAccess(request,state);return{...base,create:base.view&&await can(request,state,'routine.create'),delete:base.view&&await can(request,state,'routine.delete'),settings:base.view&&await can(request,state,'routine.settings'),revise:base.edit&&await can(request,state,'approval.revise'),revoke:base.approve&&await can(request,state,'approval.revoke')};}
// Read-only, selected ledger projection after aggregate SHA verification and
// before immutable-body hydration. It is never a write/adoption baseline.
function receiptProjection(raw:string,id:string){const root=JSON.parse(raw),page=root.page||{},flow=page.workflow||{},own=(value:Record<string,unknown>|undefined)=>value&&Object.hasOwn(value,id)?{[id]:value[id]}:{};return JSON.stringify({schemaVersion:root.schemaVersion,pageDraftLayout:root.pageDraftLayout,page:{workflow:{scope:flow.scope,receipts:own(flow.receipts)},operationPermissions:own(page.operationPermissions)}});}
export async function GET(request:Request){if(new URL(request.url).pathname!=='/api/routine-fqc/page')return reply({error:'NOT_FOUND'},404);try{
 const query=new URL(request.url).searchParams,approved=routinePageApprovedQuery(request);if(!approved&&([...query.keys()].some(key=>!['operationId','permissions','compact'].includes(key))||query.getAll('compact').length>1||query.has('compact')&&query.get('compact')!=='1'||query.getAll('operationId').length>1||query.getAll('permissions').length>1||query.has('permissions')&&(query.get('permissions')!=='1'||query.has('operationId'))))return reply({error:'ROUTINE_PAGE_SELECTOR_INVALID'},422);
 const operationId=query.get('operationId'),state=await readState(approved?{keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','routineFqcEnabled',RF_KEY],modelKey:RF_KEY,deferHistory:true,deferDependencyHistory:true,projectValue:(key,raw)=>key===RF_KEY?routinePageHistoryProjection(raw,approved.versionId):raw}:operationId?{keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','routineFqcEnabled',RF_KEY],deferHistory:true,deferDependencyHistory:true,projectValue:(key,raw)=>key===RF_KEY?receiptProjection(raw,operationId):raw}:undefined),actor=await identity(request,state);if(!actor)return reply({error:'LOGIN_REQUIRED'},401);const permissions=await access(request,state);if(!permissions.view)return reply({error:'FORBIDDEN'},403);if(!enabled(request,state))return reply({error:'FQC_NOT_ENABLED'},404);
 if(approved){
  const expected=request.headers.get('X-Process-Expected-Actor');if(!permissions.history||expected&&expected!==actor.id)return reply({error:'FORBIDDEN'},403);
  const c=routinePageApprovedControl(JSON.parse(state.recordStorage?state.values[RF_KEY]||'{}':routinePageHistoryProjection(state.values[RF_KEY]||'{}',approved.versionId)));
  let body:unknown={approvedOnly:true,scope:'routine-fqc:page',revision:state.revision,permissions,actorId:actor.id,activeVersionId:c.page.workflow.active.id};
  if(approved.kind==='list'){const rows=routinePageApprovedRows(c),start=approved.before?rows.findIndex(row=>row.id===approved.before)+1:0;if(approved.before&&!start)return reply({error:'HISTORY_CURSOR_INVALID'},409);body={...body as object,versions:{rows:rows.slice(start,start+20),next:rows.length>start+20?rows[start+19].id:null,total:rows.length}};}
  if(approved.kind==='detail'){const version=routinePageApprovedVersion(c,approved.versionId!);if(!version)return reply({error:'VERSION_NOT_FOUND'},404);body={...body as object,version};}
  const rendered=state.recordStorage?recordJSONResponse(body,env.STATE_ARCHIVE,responseHeaders):reply(body),text=await rendered.text();
  const fresh=await readState({keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','routineFqcEnabled']}),nextActor=await identity(request,fresh),nextPermissions=await access(request,fresh);
  if(!nextActor||nextActor.id!==actor.id||nextActor.sessionType!==actor.sessionType||!nextPermissions.view||!nextPermissions.history||!enabled(request,fresh))return reply({error:'FORBIDDEN'},403);
  if(fresh.revision!==state.revision||!await stateRevisionIsCurrent(fresh))return reply({error:'APPROVED_HISTORY_SUPERSEDED'},409);
  const finalActor=await identity(request,fresh);if(!finalActor||finalActor.id!==actor.id||finalActor.sessionType!==actor.sessionType)return reply({error:'FORBIDDEN'},403);
  return new Response(text,{headers:responseHeaders});
 }
 if(operationId){const raw=JSON.parse(receiptProjection(state.values[RF_KEY]||'{}',operationId));if(raw.schemaVersion!==1||raw.pageDraftLayout!=='page-v1')return reply({error:'ROUTINE_PAGE_CUTOVER_REQUIRED'},409);const c=raw as RoutinePageReceiptOwner;assertRoutinePageReceiptAccess(c,operationId,{actor:{id:actor.id,name:actor.name,admin:actor.role==='admin'},at:'',today:'',allowed:permission=>permissions[permission],create:permissions.create,delete:permissions.delete,revise:permissions.revise,revoke:permissions.revoke,settings:permissions.settings});const old=c.page.workflow.receipts[operationId];
  const response=reply({receipt:old.result,result:old.result,revision:state.revision,scope:'routine-fqc:page'});if(!await identity(request,state))return reply({error:'LOGIN_REQUIRED'},401);if(!await stateRevisionIsCurrent(state))return reply({error:'CONCURRENT_CHANGE_RETRY'},409);return response;
 }
 const c=parseRoutinePage(parseRoutine(state.values[RF_KEY]));
 const sources=routineSources(state);
 const plannerJobs=fqcPlannerJobs(c,sources,c.page.workflow.working.documents.filter(row=>!row.cancelled).map(row=>row.content));
 const flow=c.page.workflow,reviewContext=routinePageReviewContext(c),body={pageDraftLayout:'page-v1',scope:'routine-fqc:page',revision:state.revision,identity:actor,permissions,today:companyDate(),startDate:c.startDate,reviewContext,canConfigureStartDate:isRoutineAdmin(actor)&&permissions.settings&&permissions.edit&&c.documents.length===0&&c.page.workflow.working.documents.length===0&&c.jobs.every(job=>!job.planId&&!job.completion),jobs:plannerJobs,cases:c.cases,sources,catalog:routineCatalog(state),documents:routinePageDocuments(c).map(doc=>({...Object.fromEntries(Object.entries(doc).filter(([key])=>key!=='content')),reportAvailability:doc.kind==='plan'?routinePageAvailability(c,doc.id):[]})),
  control:{activeVersionId:flow.active.id,versions:[],workflow:{...flow,receipts:{},sequences:{},saves:[],cases:flow.cases.filter(review=>permissions.history||review.id===flow.pendingId||review.id===flow.active.id).map(sharedCaseMetadata)}}};
 // Complete hydration/serialization precedes fresh session and revision checks.
 const response=reply(query.has('permissions')?{permissions,identity:actor,revision:state.revision,scope:'routine-fqc:page'}:compactWorkflowPayload(body,query.get('compact')==='1'));if(!await identity(request,state))return reply({error:'LOGIN_REQUIRED'},401);if(!await stateRevisionIsCurrent(state))return reply({error:'CONCURRENT_CHANGE_RETRY'},409);return response;
 }catch(error){return reply({error:error instanceof DraftConflict?error.code:'ROUTINE_PAGE_READ_FAILED'},error instanceof DraftConflict?error.status:503);}}
function approvedPlanSources(state:Parameters<typeof routineSources>[0]){
 const sources=routineSources(state), byKey=fqcSourcesById(sources);
 for(const source of sources) byKey.set(itemScope(source),source);
 return byKey;
}
export async function POST(request:Request){if(new URL(request.url).pathname!=='/api/routine-fqc/page')return reply({error:'NOT_FOUND'},404);const query=new URL(request.url).searchParams;if([...query.keys()].some(key=>key!=='compact')||query.getAll('compact').length>1||query.has('compact')&&query.get('compact')!=='1')return reply({error:'ROUTINE_PAGE_SELECTOR_INVALID'},422);if(!sameOrigin(request))return reply({error:'ORIGIN_FORBIDDEN'},403);const requestId=crypto.randomUUID();try{
 const reader=request.body?.getReader();if(!reader)return reply({error:'BODY_REQUIRED',requestId},422);let length=0;const chunks:Uint8Array[]=[];while(true){const next=await reader.read();if(next.done)break;length+=next.value.length;if(length>2_000_000){await reader.cancel();return reply({error:'BODY_TOO_LARGE',requestId},413);}chunks.push(next.value);}const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}const body=JSON.parse(new TextDecoder().decode(bytes));if(!body||Object.keys(body).join(',')!=='command'||!body.command||typeof body.command!=='object')return reply({error:'COMMAND_REQUIRED',requestId},422);const command=body.command as RoutineWholePageCommand|RoutinePageDomainCommand;
 for(let attempt=0;attempt<3;attempt++){
  const operationId=query.get('operationId'),state=await readState(operationId?{keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode','routineFqcEnabled',RF_KEY],deferHistory:true,deferDependencyHistory:true,projectValue:(key,raw)=>key===RF_KEY?receiptProjection(raw,operationId):raw}:undefined),actor=await identity(request,state);if(!actor)return reply({error:'LOGIN_REQUIRED',requestId},401);if(state.values.maintenanceMode==='1')return reply({error:'MAINTENANCE',requestId},503);const permissions=await access(request,state);if(!permissions.view)return reply({error:'FORBIDDEN',requestId},403);if(!enabled(request,state))return reply({error:'FQC_NOT_ENABLED',requestId},404);
  if(command.moduleAction==='domain-v1'&&command.input?.action==='configure'&&!isRoutineAdmin(actor))
    return reply({error:'FORBIDDEN',requestId},403);
  const source=parseRoutinePage(parseRoutine(state.values[RF_KEY])),at=new Date().toISOString();const context={actor:{id:actor.id,name:actor.name,admin:actor.role==='admin'},at,today:companyDate(),allowed:(permission:import('@/lib/shared-draft').DraftPermission)=>permissions[permission],create:permissions.create,delete:permissions.delete,revise:permissions.revise,revoke:permissions.revoke,settings:permissions.settings};assertNotResetRetired(source,command.operationId);const result=command.moduleAction==='domain-v1'?executeRoutinePageDomain(source,command,routineSources(state),context):executeRoutinePage(source,command,command.input?.creates?.some(intent=>intent.type==='plan'||intent.type==='period-waiver')?
    {...context,approvedSources:approvedPlanSources(state)}:context);
  if(result.replayed)return reply({receipt:result.receipt,result:result.receipt,revision:state.revision,replayed:true,scope:'routine-fqc:page'});
  const photos=[...routineWholePagePhotoIds(result.root.page.workflow.working),...(command.moduleAction==='domain-v1'?command.input.photos||[]:command.input?.creates.flatMap(create=>create.photos||[])||[])];
  if(await firstMissingRoutinePhoto(photos,id=>env.STATE_ARCHIVE.head('routine-fqc/photos/'+id))!==null)throw new DraftConflict('PHOTO_NOT_UPLOADED',422);
  const values={...state.values,[RF_KEY]:JSON.stringify(result.root)},encoded=await encodeValues(values,state);
  if(!await identity(request,state))return reply({error:'LOGIN_REQUIRED',requestId},401);
  if(!await stateRevisionIsCurrent(state))continue;
  const changed=await env.DB.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=?').bind(state.revision+1,encoded,at,state.revision).run();if(changed.meta.changes!==1)continue;
  return reply({receipt:cloneDraft(result.receipt),result:result.receipt,scope:'routine-fqc:page',revision:state.revision+1,requestId});
 }return reply({error:'CONCURRENT_CHANGE_RETRY',requestId},409);
 }catch(error){return reply({error:error instanceof DraftConflict?error.code:error instanceof SyntaxError?'INVALID_JSON':'ROUTINE_PAGE_WRITE_FAILED',details:error instanceof DraftConflict?error.details:undefined,requestId},error instanceof DraftConflict?error.status:error instanceof SyntaxError?422:500);}}
