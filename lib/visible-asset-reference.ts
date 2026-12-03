import {env} from 'cloudflare:workers';
import {readState,companyReader,publicState} from './process-state';
import {projectCompanyState} from './site-security.mjs';
import {identityKeys,authorizedDeliveryKeys} from './delivery-read-plan.mjs';
import {decodeRecordValues,isImmutableRecordBody} from './state-records';
import {isLinesOnlyMaster,approvedMasterPageCatalog,approvedMasterProcessSource} from './master-approved-pages';
import {effectiveDeliveryValue} from './effective-delivery.mjs';

// Request-local only. Preserve the existing public/role projection, including
// legacy editor references; prune private bodies BEFORE fetching/hydrating them.
// No actor, permission result or company data is cached between requests.
export async function visibleAssetReference(
 auth:Awaited<ReturnType<typeof readState>>,
 reader:NonNullable<Awaited<ReturnType<typeof companyReader>>>,
 matches:(values:Record<string,string>)=>boolean|Promise<boolean>,
 identityOnly=false,
){
 const project=async(values:Record<string,string>)=>projectCompanyState(
  publicState({revision:auth.revision,values},reader.actor.id),reader.actor,reader.canRead);
 if(!auth.recordStorage)return matches((await project(auth.values)).values);
 // The old full projection also included the caller's sanitized identity and
 // maintenance metadata. Preserve those visible references across formats;
 // never scan raw identities (which include other accounts/private fields).
 const identityValues=(await project(auth.values)).values;
 // state-media historically scanned the full public state, even with no
 // readable module. canonical-assets scanned identities only alongside an
 // authorized aggregate; retain that stricter records-mode boundary.
 if(identityOnly&&await matches(identityValues))return true;
 const envelope=auth.recordStorage.envelope;
 const keys=(await authorizedDeliveryKeys(reader.canRead,Object.keys(envelope.__processRecords.values)))
  .filter(key=>!identityKeys.includes(key));
 for(const key of keys){
  let projectAfterHydration=false;
  let mixedScopes:('AB'|'C'|'PROCESS')[]|undefined;
  const decoded=await decodeRecordValues(env.STATE_ARCHIVE,envelope,{
   keys:[key],deferHistory:true,deferDependencyHistory:true,
   projectValue:async(name,raw)=>{
    // Older mixed records can hold an inline approved snapshot beside an
    // immutable active body (or vice versa). publicState's equality is on the
    // hydrated values, not their storage representation. Retain the old read
    // path for just that aggregate rather than silently dropping visible
    // version metadata; normally encoded records compare matching SHA refs.
    if(name==='masterDataControl'){
     const master=JSON.parse(raw);
     if(isLinesOnlyMaster(master)){
      // Ask the ordinary company projection which original scopes this reader may see.
      const selection=await projectCompanyState({revision:auth.revision,values:{[name]:JSON.stringify({active:master.active})}},reader.actor,reader.canRead);
      mixedScopes=Object.keys(JSON.parse(selection.values[name]||'{}').active||{}) as typeof mixedScopes;
      const owners=new Set<string>(mixedScopes);
      if(owners.has('AB')||owners.has('C'))owners.add('LINES');
      const effective=effectiveDeliveryValue(master,name);
      const selected=(slots:Record<string,unknown>)=>Object.fromEntries(Object.entries(slots||{}).filter(([scope])=>owners.has(scope)));
      // All selected candidates need hydration, including equivalent JSON bodies with
      // different hashes. This list is approval proof, outside the lazy history reader.
      return JSON.stringify({linesDraftLayout:effective.linesDraftLayout,active:selected(effective.active),
       workflowScopes:selected(effective.workflowScopes),approvals:effective.versions.filter((v:{scope:string})=>owners.has(v.scope))});
     }
     projectAfterHydration=!!master.workflowScopes&&Array.isArray(master.versions)&&master.versions.some((version:{scope:string;status:string;snapshot:unknown})=>
      Object.hasOwn(master.workflowScopes,version.scope)&&version.status==='approved'&&
      isImmutableRecordBody(version.snapshot)!==isImmutableRecordBody(master.active?.[version.scope]));
    }
    return projectAfterHydration?raw:(await project({...auth.values,[name]:raw})).values[name];
   },
  });
  // The public projection removes adoption markers, so it must not be run a
  // second time on its own output. Only the selected visible bodies were read.
  if(mixedScopes){
   const compact=JSON.parse(decoded.values.masterDataControl);
   const master={...compact,versions:compact.approvals},active:Record<string,unknown>={},approvedIds=new Set<string>();
   for(const scope of mixedScopes){
    if(scope==='PROCESS'){
     const source=approvedMasterProcessSource(master);
     active.PROCESS=source.content;approvedIds.add(source.versionId);
    }else{
     const catalog=approvedMasterPageCatalog(master,scope,'full');
     active[scope]=catalog.content;approvedIds.add(catalog.sources.catalog.versionId);
    }
   }
   const versions=master.versions.filter((v:{id:string})=>approvedIds.has(v.id));
   if(await matches({...identityValues,masterDataControl:JSON.stringify({active,versions})}))return true;
   continue;
  }
  const visible=projectAfterHydration?(await project({...auth.values,...decoded.values})).values:decoded.values;
  if(await matches({...identityValues,...visible}))return true;
 }
 return false;
}
