import {visibleStageReferences} from '@/lib/master-stage-reference-response';
import type {stageReferences} from '@/lib/master-stage-references';

import {restoreAllowed} from '@/lib/draft-restore-access';
import {masterWorkflowAdapter} from '@/lib/master-workflow';
import {versionedWorkflowRoute,workflowAccess} from '@/lib/versioned-shared-workflow';
import {readState,identity,can,responseHeaders} from '@/lib/process-state';
import {DraftConflict} from '@/lib/shared-draft';
import {masterCatalog,projectMasterCatalog,MasterCatalogLegacyFallback} from '@/lib/master-catalog';
import {catalogReferences,visibleCatalogReferences} from '@/lib/master-product-references';
import {effectiveAccess,type AccessUser} from '@/lib/user-access';
import {assertMasterDocumentRouteAvailable} from '@/lib/master-document-boundary';
import {env} from 'cloudflare:workers';
import hosting from '../../../../.openai/hosting.json';
import {permitsUnconfiguredRebuildCatalog,rebuildOwnerProject} from '@/lib/sites-rebuild-owner.mjs';

function routeAdapter(request:Request,scope:string,legacyArchive=false){
 const url=new URL(request.url);
 const rebuild=['AB','C','PROCESS'].includes(scope)&&hosting.project_id===rebuildOwnerProject&&url.origin==='https://process-os-rebuild-draft.franktsai0421.chatgpt.site';
 return masterWorkflowAdapter(scope,{legacyArchive,...(rebuild?{rebuildOwner:actor=>permitsUnconfiguredRebuildCatalog(env as unknown as Record<string,unknown>,hosting,actor,env.DB)}:{})});
}

function documentBoundary(request:Request):Response|null{
 try{assertMasterDocumentRouteAvailable(new URL(request.url).searchParams);return null;}
 catch(error){if(!(error instanceof DraftConflict))throw error;
  return Response.json({error:error.code},{status:error.status,headers:responseHeaders});}
}

const authKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
async function catalogPermissions(request:Request,state:Awaited<ReturnType<typeof readState>>){
 const permissions=await workflowAccess(request,state);
 return {...permissions,save:permissions.save||permissions.edit,restore:permissions.edit&&await restoreAllowed(request,state),create:permissions.edit&&await can(request,state,'ab.create'),delete:permissions.edit&&await can(request,state,'ab.delete')};
}
function legacyCatalog(request:Request){
 // Preserve the established FQC generic read and its legacy failure coverage.
 // This fallback is not an optimized read or a new write/history capability.
 const url=new URL(request.url);url.searchParams.set('caseMetadata','1');
 return versionedWorkflowRoute(masterWorkflowAdapter('AB')).GET(new Request(url,request));
}
async function effectiveABCatalog(request:Request){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:responseHeaders});
 try{
  if(new URL(request.url).searchParams.get('scope')!=='AB')throw new DraftConflict('SCOPE_INVALID',422);
  // Keep the generic master route's permission-only preflight, then fresh
  // selected-state authorization. The projection is not an authorization cache.
  const preflight=await readState({keys:authKeys}),actor=await identity(request,preflight),before=await catalogPermissions(request,preflight);
  if(!actor||!before.view)return reply({error:'FORBIDDEN'},403);
  if(!preflight.recordStorage){
   if(JSON.parse(preflight.values.masterDataControl||'{}').pageDraftLayout!=='page-v1')return legacyCatalog(request);
   const state=await readState({keys:[...authKeys,'masterDataControl']}),current=await identity(request,state),permissions=await catalogPermissions(request,state);
   return !current||!permissions.view?reply({error:'FORBIDDEN'},403):reply({revision:state.revision,permissions,control:masterCatalog(state.values.masterDataControl)});
  }
  const state=await readState({keys:[...authKeys,'masterDataControl'],
   projectValue:(key,raw)=>key==='masterDataControl'?projectMasterCatalog(key,raw):raw});
  const current=await identity(request,state),permissions=await catalogPermissions(request,state);
  if(!current||!permissions.view)return reply({error:'FORBIDDEN'},403);
  return reply({revision:state.revision,permissions,control:masterCatalog(state.values.masterDataControl)});
 }catch(error){if(error instanceof MasterCatalogLegacyFallback)return legacyCatalog(request);return reply({error:error instanceof DraftConflict?error.code:'WORKFLOW_LOAD_FAILED'},error instanceof DraftConflict?error.status:503);}
}
async function productReferences(request:Request){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:responseHeaders});
 try {
  const query=new URL(request.url).searchParams,scope=query.get('scope'),code=query.get('references');
  if(!['AB','C'].includes(scope||'')||!code||code.length>200)return reply({error:'INVALID_REFERENCE_QUERY'},422);
  const permission=scope==='AB'?'ab':'c';
  const allowed=async(state:Awaited<ReturnType<typeof readState>>)=>!!await identity(request,state)&&await can(request,state,permission+'.view')&&await can(request,state,permission+'.delete');
  if(!await allowed(await readState({keys:authKeys})))return reply({error:'FORBIDDEN'},403);
  const state=await readState();if(!await allowed(state))return reply({error:'FORBIDDEN'},403);
  const master=JSON.parse(state.values.masterDataControl||'{}');
  if(![master.active?.[scope!],master.workflowScopes?.[scope!]?.working].some(catalog=>catalog?.products?.some((product:{code:string})=>product.code===code)))return reply({error:'PRODUCT_NOT_FOUND'},404);
  const actor=await identity(request,state),users=JSON.parse(state.values.platformUsers||'[]') as AccessUser[],user=users.find(u=>u.id===actor?.id);
  return reply({revision:state.revision,...visibleCatalogReferences(catalogReferences(state.values,[code]),user?effectiveAccess(user,state.values).cells:{})});
 }catch{return reply({error:'REFERENCE_CHECK_UNAVAILABLE'},503);}
}
export const GET=async(request:Request)=>documentBoundary(request)||(new URL(request.url).searchParams.has('approvedOnly')?versionedWorkflowRoute(routeAdapter(request,new URL(request.url).searchParams.get('scope')||'',true)).GET(request):new URL(request.url).searchParams.has('references')?productReferences(request):new URL(request.url).searchParams.get('catalog')==='effective'
 ?effectiveABCatalog(request):versionedWorkflowRoute(routeAdapter(request,new URL(request.url).searchParams.get('scope')||'', ['operationId','history','caseId','legacyHistory','legacyVersionId','versionId','uiHistory','reviewMetadata'].some(key=>new URL(request.url).searchParams.has(key)))).GET(request));
export const POST=async(request:Request)=>{
 const boundary=documentBoundary(request);if(boundary)return boundary;
 const scope=new URL(request.url).searchParams.get('scope')||'';
 const response=await versionedWorkflowRoute(routeAdapter(request,scope)).POST(request);
 if(response.status!==409)return response;
 const body=await response.clone().json() as {error:string;details?:ReturnType<typeof stageReferences>;requestId?:string};
 if(body.error!=='STAGE_IN_USE')return response;
 const details=await visibleStageReferences(request,body.details,scope);
 return Response.json({...body,details},{status:response.status,headers:response.headers});
};
