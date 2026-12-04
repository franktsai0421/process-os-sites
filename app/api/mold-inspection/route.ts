import {inspectionReadback} from '@/lib/routine-inspection-readback';
import {env} from 'cloudflare:workers';
import {readState,readSharedStateRow,createMoldInspectionPermissionPhase,sameOrigin,responseHeaders} from '@/lib/process-state';
import {prepareMoldInspectionRecords} from '@/lib/state-records';
import {boundedJson} from '@/lib/site-security.mjs';
import {moldInspectionAvailable,moldInspectionResetAvailable} from '@/lib/mold-inspection-access';
import {activeMolds,moldTransition,moldResetIntent,moldLedgerKey,moldPhotoPrefix,readLedger} from '@/lib/mold-inspection.mjs';
import {allMoldEvidencePresent} from '@/lib/mold-evidence.mjs';
import {moldDocSelection,moldMasterProjection,moldPendingCount,moldReadProjection} from '@/lib/mold-inspection-projection.mjs';
import {resetToken,applyReset,ResetConflict} from '@/lib/piece-calibration-reset.mjs';
import {vietnamToday} from '@/lib/routine-equipment';

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:responseHeaders});
const masterKey='toolingMasterControl';
const authKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
const rights:Record<string,string[]>={newPlan:['routine.create','routine.save'],
 save:['routine.edit','routine.save'],discard:['routine.edit','routine.save'],branch:['routine.create'],
 submit:['routine.submit'],withdraw:['routine.withdraw'],approve:['approval.view','routine.approve'],return:['approval.view','routine.return'],
 resetPreview:['routine.settings','routine.delete'],reset:['routine.settings','routine.delete']};
type Cmd={action:string;id?:string|null;planId?:string;doc?:string;revision?:number;confirm?:string;token?:string};
type DocRef={id:string;rows:{photos:string[]}[]};
type Receipt={intentDigest:string;action:string;actorId:string;baseRevision:number;planId:string|null;scope:string;resultRevision:number};
const selector=(v:string|null)=>v===null||v.length>0&&v.length<=300&&!v.includes('\u0000');

async function handle(request:Request,write:boolean){
 if(!moldInspectionAvailable(request))return reply({error:'FEATURE_DISABLED'},404);
 if(write&&!sameOrigin(request))return reply({error:'ORIGIN'},403);
 try{
  const query=new URL(request.url).searchParams;
  const view=query.get('view')||'list',toolId=query.get('toolId'),piece=query.get('piece'),document=query.get('document'),focus=query.get('focus');
  const count=!write&&query.get('pending-count')==='1';
  // Only a routine list reader can bundle its existing document scope; no extra access for reviewers.
  if(focus!==null&&(!selector(focus)||view!=='list'||write||piece!==null||document!==null||toolId!==null||count))return reply({error:'SCOPE'},400);
  if(!['list','review','tooling'].includes(view)||![toolId,piece,document].every(selector)||piece&&document||toolId&&view!=='tooling'||view==='tooling'&&(piece||document)||view==='review'&&piece)return reply({error:'SCOPE'},400);
  if(write&&(view!=='list'||toolId||piece||document||count))return reply({error:'SCOPE'},400);
  const row=await readSharedStateRow();
  if(!row)return reply({error:'INSPECTION_UNAVAILABLE'},503);
  const auth=await readState({keys:authKeys,aggregateReadAhead:true},row),revision=row.revision;
  const phase=await createMoldInspectionPermissionPhase(request,auth),actor=phase.actor;
  if(!actor||!phase.allowed('tooling.view')||!write&&!count&&view==='list'&&!phase.allowed('routine.view')||
   (count||view==='review')&&!phase.allowed('approval.view'))return reply({error:'FORBIDDEN'},403);
  const allowed=(action:string)=>Object.hasOwn(rights,action)&&rights[action].every(phase.allowed)&&
   (!action.startsWith('reset')||moldInspectionResetAvailable(request)&&actor.role==='admin');
  let cmd:Cmd|undefined;
  if(write){
   if(auth.values.maintenanceMode==='1')return reply({error:'MAINTENANCE'},503);
   cmd=await boundedJson(request,1024*1024) as Cmd;
   if(!cmd||typeof cmd.action!=='string'||!Object.hasOwn(rights,cmd.action))return reply({error:'ACTION'},400);
   if(!allowed(cmd.action)||!['approve','return'].includes(cmd.action)&&!phase.allowed('routine.view'))return reply({error:'FORBIDDEN'},403);
  }
  const owned=write?await prepareMoldInspectionRecords(env.STATE_ARCHIVE,row):null;
  // A read can display old inline data; never use the generic writer to change it.
  if(write&&!owned&&cmd?.action!=='resetPreview')return reply({error:'SCOPED_STORAGE_UNAVAILABLE'},503);
  // For a routine list/piece/tooling GET both records are always required. Load them through
  // one verified selective decoder. Counts and document-not-found checks still read ledger only.
  const listState=!write&&!count&&!document?await readState({keys:[moldLedgerKey,masterKey],aggregateReadAhead:true,
   projectValue:(key,raw)=>key===masterKey?moldMasterProjection(raw,null,'active',undefined):raw},row):null;
  const ledger=readLedger(owned?owned.ledger:(listState??await readState({keys:[moldLedgerKey],aggregateReadAhead:true},row)).values[moldLedgerKey]);
  const pendingCount=moldPendingCount(ledger),identityId=actor.id,today=vietnamToday();
  if(count){
   if(!await phase.current())return reply({error:'FORBIDDEN'},403);
   return reply({identityId,revision,pendingCount});
  }
  const all=cmd?.id===null&&cmd.planId===undefined;
  if(cmd?.action==='reset'&&!all&&(typeof cmd.planId!=='string'||!cmd.planId||cmd.id!==undefined))return reply({error:'SCOPE'},400);
  if(cmd?.action==='reset'&&cmd.confirm===(all?'RESET all':'RESET round')&&typeof cmd.token==='string'){
   const prior=ledger.audit.find((a:Receipt)=>a.action==='mold-inspection-reset'&&a.intentDigest===cmd!.token&&a.actorId===identityId&&a.baseRevision===cmd!.revision&&a.scope===(all?'all':'round')&&a.planId===(all?null:cmd!.planId));
   if(prior&&await phase.current())return reply({revision,resetAppliedAtRevision:prior.resultRevision});
  }
  if(cmd&&cmd.revision!==revision)return reply({error:'REVISION'},409);
  if(document&&!moldDocSelection(ledger,document,view))return reply({error:'DOCUMENT'},404);
  const masterState=listState??await readState({keys:[masterKey],aggregateReadAhead:true,
   projectValue:(key,raw)=>key===masterKey?moldMasterProjection(raw,ledger,cmd?.action.startsWith('reset')?'reset':'active',cmd?.planId):raw},row);
  const raw=masterState.values[masterKey],control=JSON.parse(raw||'{"schemaVersion":1,"activeVersionId":null,"versions":[]}');
  const master=activeMolds(control);
  const viewActions=(scope:string)=>Object.keys(rights).filter(action=>allowed(action)&&
   (scope==='review'?['approve','return'].includes(action):!['approve','return'].includes(action)));
  if(!cmd){
   const projection=moldReadProjection(ledger,master,today,{view,toolId,piece,document,focus});
   if(!await phase.current())return reply({error:'FORBIDDEN'},403);
   if(!projection)return reply({error:'DOCUMENT'},404);
   const actions=viewActions(view);
   return reply({revision,today,identityId,pendingCount,actions,photoUploadAllowed:actions.includes('save'),...projection});
  }
  const now=new Date().toISOString();
  let next,doc=cmd.doc;
  if(cmd.action.startsWith('reset')){
   if(!master)return reply({error:'EMPTY'},422);
   const intent=moldResetIntent(control,ledger,revision,cmd.id,today,cmd.planId);
   const token=await resetToken({...intent.preview,actorId:identityId,module:'mold-inspection'});
   if(!await phase.current())return reply({error:'FORBIDDEN'},403);
   if(cmd.action==='resetPreview')return reply({...intent.preview,token});
   if(cmd.confirm!==(all?'RESET all':'RESET round')||token!==cmd.token)return reply({error:'CONFIRM'},400);
   next=applyReset(intent,{actorId:identityId,at:now,token});
   next.audit.at(-1).action='mold-inspection-reset';
  }else{
   if(!master)return reply({error:'EMPTY'},422);
   next=moldTransition(ledger,master,cmd,{requestOwnedLedger:true,actor,now,today,uid:()=>crypto.randomUUID()});
   const target=next.docs.find((d:DocRef)=>d.id===cmd!.doc);
   if(cmd.action==='newPlan'||cmd.action==='branch')doc=next.docs.at(-1)?.id;
   if(target&&['save','submit','approve'].includes(cmd.action)){
    if(!await allMoldEvidencePresent(target.rows,ledger.revokedPhotos,(id:string)=>env.STATE_ARCHIVE.head(moldPhotoPrefix+id)))
     return reply({error:'PHOTO_MISSING'},422);
   }
  }
  if(!owned)return reply({error:'SCOPED_STORAGE_UNAVAILABLE'},503);
  const encoded=await owned.encode(JSON.stringify(next));
  // Compare exact bytes as well as revision; maintenance and account changes
  // cannot authorize a stale mutation. No optimistic retried write.
  if(!await phase.current())return reply({error:'FORBIDDEN'},403);
  const result=await env.DB.prepare('UPDATE shared_state SET revision=?, "values"=?, updated_at=? WHERE id=1 AND revision=? AND "values"=?')
   .bind(revision+1,encoded,now,revision,row.values).run();
  if(result.meta.changes!==1)return reply({error:'REVISION'},409);
  const readback=query.get('readback'),review=['approve','return'].includes(cmd.action);
  if(doc&&(review?readback==='review':readback==='list'&&['save','submit','withdraw'].includes(cmd.action))){
   const bundle=await inspectionReadback(revision+1,encoded,async committed=>{
    const stored=await readState({keys:[moldLedgerKey]},committed);
    const ledger=readLedger(stored.values[moldLedgerKey]),today=vietnamToday();
    const projection=moldReadProjection(ledger,master,today,{view:readback!,focus:review?null:doc});
    if(!projection||!await phase.current())return null;
    const actions=viewActions(readback!);
    return {revision:committed.revision,today,identityId,pendingCount:moldPendingCount(ledger),actions,photoUploadAllowed:actions.includes('save'),...projection};
   });
   if(bundle)return Response.json({revision:revision+1,doc,readback:bundle.view},{headers:{...responseHeaders,'Server-Timing':'readback;dur='+bundle.duration.toFixed(1)}});
  }
  return reply({revision:revision+1,...(doc?{doc}:{}),...(cmd.action==='reset'?{resetAppliedAtRevision:revision+1}:{})});
 }catch(e){
  if(e instanceof ResetConflict)return reply({error:e.message,blockers:e.blockers},409);
  const code=e instanceof Error?e.message:'';
  if(code==='BODY_TOO_LARGE')return reply({error:code},413);
  if(code==='INVALID_JSON')return reply({error:code},400);
  return /^[A-Z_]{2,40}$/.test(code)?reply({error:code},422):reply({error:'INSPECTION_UNAVAILABLE'},503);
 }
}
export const GET=(r:Request)=>handle(r,false);
export const POST=(r:Request)=>handle(r,true);
