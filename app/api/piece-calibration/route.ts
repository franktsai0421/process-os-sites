import {inspectionReadback} from '@/lib/routine-inspection-readback';
import {env} from 'cloudflare:workers';
import {readState,readSharedStateRow,stateRevisionIsCurrent,calibrationPermissionPhase,sameOrigin,encodeValues,responseHeaders} from '@/lib/process-state';
import {preparePieceCalibrationRecords,isImmutableRecordBody,readImmutableRecord} from '@/lib/state-records';
import {readLedger,effective,transition,listFacts} from '@/lib/piece-calibration.mjs';
import {listMaster,listDocuments,listLedger,calibrationView,solePendingPlan,workStages} from '@/lib/piece-calibration-list.mjs';
import {pinEquipmentReferences} from '@/lib/piece-calibration-reference.mjs';
import {calibrationMetadata} from '@/lib/piece-calibration-metadata.mjs';
import {calibrationResetSource,calibrationResetWrite} from '@/lib/calibration-reset-write.mjs';
import {resetIntent,resetToken,applyReset,ResetConflict} from '@/lib/piece-calibration-reset.mjs';
import {blockingEquipmentStandards,blockingStoredEquipmentStandards,ledgerKey} from '@/lib/piece-calibration-master';
import {calibrationCode,vietnamToday} from '@/lib/routine-equipment';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:responseHeaders});
const masterKey='routineEquipmentControl';
const rights:Record<string,string[]>={newPlan:['routine.create','routine.save'],save:['routine.edit','routine.save'],discard:['routine.edit','routine.save'],branch:['routine.create'],submit:['routine.submit'],withdraw:['routine.withdraw'],approve:['approval.view','routine.approve'],return:['approval.view','routine.return'],resetPreview:['routine.settings','routine.delete'],reset:['routine.settings','routine.delete']};
function resetRevisionConflict(stage:'confirm-start'|'before-archive'|'commit'){
 // Only fixed stage names may enter diagnostics. Keep the public error stable.
 console.warn('calibration-reset-revision',stage);
 return reply({error:'REVISION'},409);
}
// An opaque validator for just this actor's piece catalog at one immutable snapshot.
async function reviewCatalogTag(row:{revision:number;values:string},actor:string,day:string,document:string){
 const input=JSON.stringify(['calibration-plan-catalog-v1',row.revision,row.values,actor,day,document]);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function handle(request:Request,write:boolean){
 const flags=env as unknown as Record<string,string>;
 if(flags.PIECE_CALIBRATION_ENABLED!=='1')return reply({error:'DISABLED'},404);
 if(write&&!sameOrigin(request))return reply({error:'ORIGIN'},403);
 let checkingScrapReferences=false;
 try{
  const query=new URL(request.url).searchParams;
  const edit=write&&query.get('view')==='edit';
  const decision=write&&query.get('view')==='decision';
  const readback=query.get('readback');
  const bundle=edit&&['plan','initial','failure'].includes(readback||'')||decision&&readback==='review';
  const countOnly=!write&&query.get('pending-count')==='1';
  const list=!write&&!countOnly&&['list','review'].includes(query.get('view')||'');
  const review=list&&query.get('view')==='review';
  const prepareCatalog=review&&query.size===2&&query.get('planCatalog')==='1';
  const stage=list&&!review&&['items','plan','initial','failure'].includes(query.get('stage')||'')?query.get('stage'):null;
  const work=!!stage&&stage!=='items';
  const row=await readSharedStateRow();
  if(!row)throw Error('CALIBRATION_UNAVAILABLE');
  type Command={action:string;id?:string|null;planId?:string;doc?:string;revision?:number;confirm?:string;token?:string;preparedJob?:string};
  let parsed:Promise<Command>|undefined;
  const command=()=>parsed??=(request.json() as Promise<Command>);
  const preparedState=write&&!edit&&!decision?await calibrationResetSource(row,async()=>(await command())?.action,env.STATE_ARCHIVE):null;
  const scoped=preparedState||countOnly||list?null:await preparePieceCalibrationRecords(env.STATE_ARCHIVE,row,edit||decision?raw=>listMaster(raw,bundle?'form':'edit'):undefined);
  const state=preparedState??scoped?.state??await readState(countOnly||list?{
   keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode',ledgerKey,...(list&&!review?[masterKey]:[])],aggregateReadAhead:true,
   projectValue:(key,raw)=>key===masterKey?listMaster(raw,work&&!query.has('document')?'labels':'list'):list&&key===ledgerKey?listLedger(raw,query.get('document'),query.get('piece'),review||work,review?'pending':stage&&stage!=='initial'?'none':'all',prepareCatalog):raw
  }:{},row),v=state.values;
  const phase=await calibrationPermissionPhase(request,state),actor=phase.actor;
  if(!actor||!phase.allowed('routine.view')||!phase.allowed('equipment.view'))return reply({error:'FORBIDDEN'},403);
  function allowed(action:string){
   if(!Object.hasOwn(rights,action))return false;
   if(action.startsWith('reset')&&(actor?.role!=='admin'||flags.PIECE_CALIBRATION_RESET_ENABLED!=='1'))return false;
   return rights[action].every(key=>phase.allowed(key));
  }
  const revision=state.revision;
  const ledger=readLedger(v[ledgerKey]);
  if(countOnly){
    if(!phase.allowed('approval.view')||!await phase.current())return reply({error:'FORBIDDEN'},403);
    return reply({identityId:actor.id,revision,pendingCount:ledger.docs.filter((d:{status:string})=>d.status==='pending').length});
  }
  if(review&&!phase.allowed('approval.view'))return reply({error:'FORBIDDEN'},403);
  const now=new Date().toISOString(),today=vietnamToday();
  if(!write){
   const actions=Object.keys(rights).filter(allowed);
   const document=query.get('document'),piece=query.get('piece');
   const prepared=prepareCatalog&&'recordStorage' in state&&state.recordStorage?solePendingPlan(ledger.docs):null;
   const catalogDocument=prepared||document;
   const priorTag=review&&document&&query.size===2?request.headers.get('X-Calibration-Catalog'):null;
   const tag='recordStorage' in state&&state.recordStorage&&catalogDocument&&(prepared||priorTag)?await reviewCatalogTag(row,actor.id,today,catalogDocument):null;
   const stages=stage?workStages(ledger.docs):null;
   const docs=list?listDocuments(ledger.docs,{document,piece,review,stage,stageByDoc:stages?.stageByDoc,verify:new Set(query.getAll('verify'))}):ledger.docs;
   if(priorTag&&priorTag===tag&&solePendingPlan(ledger.docs)===document){
     if(!await phase.current())return reply({error:'FORBIDDEN'},403);
     return reply({revision,actions,docs,today,photoUploadAllowed:actions.includes('save'),keepCatalog:tag});
   }
   let rawMaster=v[masterKey];
   if(review&&docs.some((d:{ids:string[]})=>d.ids.length)&&rawMaster===undefined){
     const selected=await readState({keys:[masterKey],projectValue:(_key,raw)=>listMaster(raw,catalogDocument?'list':'labels')},row);
     rawMaster=selected.values[masterKey];
   }
   const master=effective(rawMaster,calibrationCode);
   const view=calibrationView({ledger,master,today,list,review,stage,document:catalogDocument,piece,docs,stages,revision,actions});
   return await phase.current()?reply(prepared?{...view,planCatalog:{document:prepared,tag}}:view):reply({error:'FORBIDDEN'},403);
  }
  const master=effective(v[masterKey],calibrationCode);
  if(v.maintenanceMode==='1')return reply({error:'MAINTENANCE'},503);
  const cmd=await command();
  if(!cmd||typeof cmd.action!=='string')return reply({error:'ACTION'},400);
  if(!allowed(cmd.action))return reply({error:'FORBIDDEN'},403);
  // Scope the active-version writer to document actions. Reset needs the full historical master.
  if(edit&&!['save','submit','withdraw'].includes(cmd.action))return reply({error:'ACTION'},400);
  if(decision&&!['approve','return'].includes(cmd.action))return reply({error:'ACTION'},400);
  const all=cmd.id===null&&cmd.planId===undefined;
  if(cmd.action==='reset'&&!all&&(typeof cmd.planId!=='string'||!cmd.planId||cmd.id!==undefined))return reply({error:'SCOPE'},400);
  if(cmd.action==='reset'&&cmd.confirm===(all?'RESET all':'RESET round')&&typeof cmd.token==='string'){
   const prior=ledger.audit.find((a:{intentDigest:string;action:string;actorId:string;baseRevision:number;planId:string|null;scope:string})=>a.action==='calibration-reset'&&a.intentDigest===cmd.token&&a.actorId===actor.id&&a.baseRevision===cmd.revision&&a.scope===(all?'all':'round')&&a.planId===(all?null:cmd.planId));
   if(prior)return await phase.current()?reply({revision,resetAppliedAtRevision:prior.resultRevision}):reply({error:'FORBIDDEN'},403);
  }
  if(cmd.revision!==revision)return cmd.action==='reset'?resetRevisionConflict('confirm-start'):reply({error:'REVISION'},409);
  let next,doc,resetPreview;
  if(cmd.action.startsWith('reset')){
   if(!master)return reply({error:'EMPTY'},422);
   const intent=resetIntent({master:JSON.parse(v[masterKey]),ledger,revision},cmd.id,today,cmd.planId);
   const token=await resetToken({...intent.preview,actorId:actor.id});
   if(cmd.action==='resetPreview')return await phase.current()?reply({...intent.preview,token}):reply({error:'FORBIDDEN'},403);
   if(cmd.confirm!==(all?'RESET all':'RESET round')||token!==cmd.token)return reply({error:'CONFIRM'},400);
   resetPreview=intent.preview;
   next=applyReset(intent,{actorId:actor.id,at:now,token});
  }else{
   next=transition(ledger,master,cmd,{requestOwnedLedger:true,actor,now,today,uid:()=>crypto.randomUUID()});
   const target=next.docs.find((d:{id:string})=>d.id===cmd.doc);
   if(cmd.action==='approve')pinEquipmentReferences(target,master);
   if(cmd.action==='newPlan')doc=next.docs.at(-1)?.id;
   if(target&&['save','submit','approve'].includes(cmd.action)){
    const photos=[...new Set<string>(target.rows.flatMap((r:{photos:string[]})=>r.photos))];
    for await(const present of calibrationMetadata(photos,(id:string)=>!ledger.revokedPhotos?.includes(id)&&env.STATE_ARCHIVE.head('piece-calibration/photos/'+id))){
     if(!present)return reply({error:'PHOTO_MISSING'},422);
    }
    if(cmd.action==='approve'&&target.kind==='scrapRequest'){
     checkingScrapReferences=true;
     const id=target.ids[0];
     const modules=scoped?await blockingStoredEquipmentStandards(id,scoped.standardAggregate,
      body=>isImmutableRecordBody(body)?body.__immutableBody:undefined,
      ref=>readImmutableRecord(env.STATE_ARCHIVE,ref)):blockingEquipmentStandards(v,id);
     checkingScrapReferences=false;
     if(modules.length)return reply({error:'EQUIPMENT_STILL_REFERENCED',modules},409);
    }
   }
  }
  const full=JSON.parse(v[masterKey]),blocked=new Set<string>(next.retired.map((r:{id:string})=>r.id));
  const factsFor=listFacts(next,today);
  for(const row of master?.equipment||[])if(['failed','suspended','retired'].includes(factsFor(row).status))blocked.add(row.id);
  const index=[...blocked].sort();
  let masterChanged=false;
  // Keep approved equipment versions immutable. The equipment master's effective
  // directory owns the last approved pass for a piece, written in this same CAS.
  const dates=Object.fromEntries(next.docs.filter((d:{status:string})=>d.status==='approved').flatMap((d:{rows:{id:string;outcome:string;date:string;expiresAt:string}[]})=>
   d.rows.filter(r=>r.outcome==='pass').map(r=>[r.id,{calibratedAt:r.date,expiresAt:r.expiresAt}])));
  if(JSON.stringify(full.calibrationApprovedDates||{})!==JSON.stringify(dates)){
   if(Object.keys(dates).length)full.calibrationApprovedDates=dates;else delete full.calibrationApprovedDates;
   masterChanged=true;
  }
  if(JSON.stringify(full.calibrationUnavailable||[])!==JSON.stringify(index)){
   if(index.length)full.calibrationUnavailable=index;else delete full.calibrationUnavailable;
   masterChanged=true;
  }
  let checkpoint:Awaited<ReturnType<typeof calibrationResetWrite>>|undefined;
  if(resetPreview){
   checkpoint=await calibrationResetWrite({bucket:env.STATE_ARCHIVE,checkedValues:preparedState?.values,before:ledger,after:next,master:JSON.parse(v[masterKey]),nextMaster:full,preview:resetPreview,today,
    beforeArchiveWrite:async()=>{if(!await stateRevisionIsCurrent(state))throw Error('CALIBRATION_RESET_STALE');}},row.values,cmd.preparedJob);
   if('progress' in checkpoint){
    if(!await phase.current()||!allowed(cmd.action))return reply({error:'FORBIDDEN'},403);
    return reply({preparing:true,progress:checkpoint.progress},202);
   }
   next.audit.at(-1).checkpoint=checkpoint.id;
  }
  const ledgerValue=JSON.stringify(next);
  const nextValues=()=>({...v,[ledgerKey]:ledgerValue,...(masterChanged?{[masterKey]:JSON.stringify(full)}:{})});
  const encodeOriginal=()=>scoped?scoped.encode(ledgerValue,masterChanged?full:null):encodeValues(nextValues(),state);
  const encoded=checkpoint?await checkpoint.encode(nextValues,encodeOriginal):await encodeOriginal();
  if(!await phase.current()||!allowed(cmd.action))return reply({error:'FORBIDDEN'},403);
  await checkpoint?.confirmSources();
  const sql='UPDATE shared_state SET revision=?, "values"=?, updated_at=? WHERE id=1 AND revision=?'+(scoped?' AND "values"=?':'');
  const args=scoped?[revision+1,encoded,now,revision,row.values]:[revision+1,encoded,now,revision];
  const result=checkpoint?await checkpoint.run(env.DB,sql,args,{id:1,revision:revision+1,values:encoded,updated_at:now}):await env.DB.prepare(sql).bind(...args).run();
  if(result.meta.changes!==1)return cmd.action==='reset'?resetRevisionConflict('commit'):reply({error:'REVISION'},409);
  // Read the committed envelope before reusing any request-local dependency.
  // A racing writer, unavailable read or older storage format uses the usual fresh GET.
  if(bundle&&scoped&&cmd.doc){
   const result=await inspectionReadback(revision+1,encoded,async committed=>{
    const review=decision,stage=review?null:readback;
    // A completed approval only needs its verified header and remaining queue.
    const document=cmd.action==='approve'?null:cmd.doc;
    const verified=await readState({keys:[ledgerKey,...(masterChanged?[masterKey]:[])],aggregateReadAhead:true,
     projectValue:(key,raw)=>key===masterKey?listMaster(raw,'list'):listLedger(raw,document,null,true,review?'pending':stage==='initial'?'all':'none')},committed);
    const ledger=readLedger(verified.values[ledgerKey]),stages=stage?workStages(ledger.docs):null;
    const docs=listDocuments(ledger.docs,{document,piece:null,review,stage,stageByDoc:stages?.stageByDoc,verify:new Set([cmd.doc])});
    const view=calibrationView({ledger,master:masterChanged?effective(verified.values[masterKey],calibrationCode):master,
     today,list:true,review,stage,document,piece:null,docs,stages,revision:committed.revision,actions:Object.keys(rights).filter(allowed)});
    return await phase.current()?view:null;
   });
   if(result)return Response.json({revision:revision+1,doc:cmd.doc,readback:result.view},{headers:{...responseHeaders,'Server-Timing':'readback;dur='+result.duration.toFixed(1)}});
  }
  return reply({revision:revision+1,...(decision?{doc:cmd.doc}:doc?{doc}:{}),...(cmd.action==='reset'?{resetAppliedAtRevision:revision+1}:{})});
 }catch(e){
  if(e instanceof Error&&e.message==='CALIBRATION_RESET_STALE')return resetRevisionConflict('before-archive');
  if(e instanceof ResetConflict)return reply({error:e.message,blockers:e.blockers},409);
  const code=e instanceof Error?e.message:'';
  if(checkingScrapReferences){
   const reason=code==='Immutable record missing'?'missing-record':code==='Immutable record corrupt'?'digest-mismatch':
    e instanceof SyntaxError?'invalid-json':code==='EQUIPMENT_REFERENCES_UNVERIFIED'?'invalid-standard':'read-failed';
   console.warn('calibration-scrap-reference-check',reason);
  }
  return /^[A-Z_]{2,40}$/.test(code)?reply({error:code},422):reply({error:'CALIBRATION_UNAVAILABLE'},503);
 }
}
export const GET=(r:Request)=>handle(r,false);
export const POST=(r:Request)=>handle(r,true);
