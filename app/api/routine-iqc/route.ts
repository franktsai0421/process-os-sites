import {routineJobPayload} from '@/lib/routine-job-sources';
import {periodItemCode,validCalendarDate} from '@/lib/routine-fqc-calendar';
import {resetLedger} from '@/lib/routine-reset-ledger';
import {checkPlanIntent} from '@/lib/routine-plan-intent';
import {env} from 'cloudflare:workers';
import {prepareRoutineIqcStart} from '@/lib/state-records';
import { boundedJson } from '@/lib/site-security.mjs';
import { readState, identity, routineStartupPermissionPhase, sameOrigin, encodeValues, stateRevisionIsCurrent, responseHeaders } from '@/lib/process-state';
import { companyDate } from '@/lib/routine-fqc';
import { RI_KEY, iqcCalendarMaster, routineIqcCatalog, routineIqcSources, routineIqcTimeline } from '@/lib/routine-iqc';
import { routineIqcAccess, routineIqcAuthorityKeys } from '@/lib/routine-iqc-access';
import { iqcCalendarWindow, iqcPlanEligibility, initializeIqcCalendar, readRoutineIqc, executeRoutineIqc, iqcContentPhotos, iqcDocStatus, iqcDocContent, iqcDraftIssues, iqcCanDispose, iqcExpired, iqcStartLocked, type Command } from '@/lib/routine-iqc-workflow';
import { DraftConflict } from '@/lib/shared-draft';

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:responseHeaders});
const whenFailed=(error:unknown)=>error instanceof DraftConflict?reply({error:error.code,details:error.details},error.status):
  error instanceof SyntaxError?reply({error:'INVALID_JSON'},422):
  error instanceof Error&&error.message==='BODY_TOO_LARGE'?reply({error:'BODY_TOO_LARGE'},413):reply({error:'IQC_UNAVAILABLE'},503);

// Below the start date, the catalog needs only the effective approved
// snapshot and its original approval case. Keep the full timeline for
// started schedules and never substitute a working or historic snapshot.
function unstartedMaster(key:string,raw:string){
  if(key!=='iqcMasterControl')return raw;
  const master=JSON.parse(raw);
  if(!Array.isArray(master?.versions)||master.workflow&&!Array.isArray(master.workflow.cases))return raw;
  const activeVersionId=master.activeVersionId;
  return JSON.stringify({activeVersionId,
    versions:master.versions.filter((version:{id:string})=>version.id===activeVersionId),
    ...(master.workflow?{workflow:{cases:master.workflow.cases.filter((review:{id:string})=>review.id===activeVersionId)}}:{})});
}

export async function GET(request:Request){
  try{
    const q=new URL(request.url).searchParams,operationId=q.get('operationId'),pendingOnly=q.get('pending-count')==='1';
    const preview=q.size===2&&q.get('preview')==='1'&&q.has('start'),start=q.get('start');
    if(preview&&!validCalendarDate(start))throw new DraftConflict('IQC_DATE_REQUIRED',422);
    const validSelector=preview||q.size===0||q.size===1&&(pendingOnly||operationId!==null&&/^[\w-]{8,100}$/.test(operationId));
    if(!validSelector)throw new DraftConflict('IQC_SELECTOR_INVALID',422);
    const keys=[...routineIqcAuthorityKeys,RI_KEY];
    const state=await readState({keys,deferHistory:false,aggregateReadAhead:true,...(operationId?{projectValue:(key:string,raw:string)=>{
      if(key!==RI_KEY)return raw;
      const c=readRoutineIqc({revision:0,values:{[RI_KEY]:raw}});
      return JSON.stringify({schemaVersion:c.schemaVersion,revision:c.revision,calendar:{schemaVersion:c.calendar.schemaVersion,jobs:[]},
        resetGenerationRevision:c.resetGenerationRevision,resetLedger:resetLedger(c),documents:[],cases:[],receipts:Object.hasOwn(c.receipts,operationId)?{[operationId]:c.receipts[operationId]}:{}});
    }}:{})});
    const phase=preview||operationId||!q.size?await routineStartupPermissionPhase(request,state):undefined;
    const {actor,permissions}=await routineIqcAccess(request,state,phase),c=readRoutineIqc(state),today=companyDate();
    let body:unknown,status=200;
    if(preview&&start){
      if(actor.role!=='admin'||!permissions.edit||!permissions.settings)throw new DraftConflict('FORBIDDEN',403);
      if(state.values.maintenanceMode==='1')throw new DraftConflict('MAINTENANCE',503);
      if(iqcStartLocked(c))throw new DraftConflict('START_DATE_LOCKED',409);
      const window=iqcCalendarWindow(c.calendar,today,start);
      const master=await readState({keys:['iqcMasterControl'],deferHistory:false,projectValue:(_key,raw)=>iqcCalendarMaster(raw,window)});
      if(master.revision!==state.revision)throw new DraftConflict('REVISION_CONFLICT',409);
      initializeIqcCalendar(c.calendar,start,routineIqcTimeline(master,window),today,new Date().toISOString());
      const latest=new Map(routineIqcSources(master).map(source=>[source.id,source]));
      const available=c.calendar.jobs.filter(iqcPlanEligibility(c,latest,today));
      const periods=new Map<string,number>();
      for(const job of available){
        const period=job.start+' ~ '+job.end;
        periods.set(period,(periods.get(period)||0)+1);
      }
      body={start,actorId:actor.id,stateRevision:state.revision,total:available.length,periods:Array.from(periods),
        jobs:available.map(({source,start,end})=>({code:source.code,name:source.name,start,end}))};
    }else if(pendingOnly){
      body={pendingCount:c.documents.filter(doc=>iqcDocStatus(doc)==='pending').length,revision:c.revision,identityId:actor.id};
    }else if(operationId){
      const receipt=Object.hasOwn(c.receipts,operationId)?c.receipts[operationId]:null;
      if(receipt?.actorId===actor.id)body={result:receipt.result,revision:c.revision};
      else{
        const ledger=resetLedger(c),floor=c.resetGenerationRevision;
        const retired=Object.hasOwn(ledger.retired,operationId)?ledger.retired[operationId]:null;
        const entry=!receipt&&retired?.actorId===actor.id&&typeof floor==='number'&&Number.isSafeInteger(floor)&&floor<=c.revision&&
          ledger.entries.find(e=>e.scope==='iqc'&&e.actorId===actor.id&&e.generationRevision>0&&e.generationRevision<=floor&&
            e.settlements.some(p=>p.operationId===operationId&&p.priorOutcome===retired.outcome));
        if(entry)body={supersededByReset:{scope:'iqc',operationId,actorId:actor.id,generationRevision:entry.generationRevision}};
        else{body={error:'RECEIPT_NOT_FOUND'};status=404;}
      }
    }else{
      const {calendar,documents,cases}=c;
      const dateStarted=!!calendar.startDate&&calendar.startDate<=today;
      const master=await readState({keys:['iqcMasterControl'],deferHistory:false,
        projectValue:dateStarted?(_key,raw)=>iqcCalendarMaster(raw,iqcCalendarWindow(calendar,today)):unstartedMaster});
      if(master.revision!==state.revision)return reply({error:'REVISION_CONFLICT'},409);
      const catalog=routineIqcCatalog(master);
      const latest = new Map(catalog.items.map(item => [item.id,item]));
      const documented = new Set(documents.filter(doc => !doc.cancelledAt).flatMap(doc => doc.jobs.map(job => job.id)));
      const eligible=iqcPlanEligibility(c,latest,today);
      const policy=calendar.calendarPolicy;
      const scheduleDue=dateStarted&&(c.lastScheduleDay!==today||routineIqcTimeline(master,iqcCalendarWindow(calendar,today)).some(v=>
        v.day<=today&&v.at>=(policy?.adoptedAt||'')&&!policy?.appliedVersions?.includes(v.id)));
      body={resetGenerationRevision:(c as typeof c & {resetGenerationRevision?:number}).resetGenerationRevision,today,identity:{id:actor.id,role:actor.role,name:actor.name},permissions,revision:c.revision,
        startDate:calendar.startDate,scheduleDue,...routineJobPayload(calendar.jobs.map(job=>({...periodItemCode(job,latest.get(job.itemId),documented.has(job.id)),canPlan:eligible(job)})),[],request.headers.get('X-Process-Routine-Sources')==='index-v1'),
        cases:cases.map(item=>({...item,disposalAvailable:iqcCanDispose(c,item)})),catalog,
        periodRules:Object.fromEntries(Object.entries(policy?.scopes||{}).map(([scope,rule])=>
          [scope,{from:rule.from,until:rule.until,frequency:rule.source.frequency}])),
        ...(actor.role==='admin'&&permissions.settings&&permissions.edit?{stateRevision:state.revision,startLocked:iqcStartLocked(c)}:{}),
        documents:documents.map(doc=>({...doc,status:iqcDocStatus(doc),expired:iqcExpired(c,doc,today),
          issues:iqcDocStatus(doc)==='draft'?iqcDraftIssues(doc,iqcDocContent(doc),today):[],
          savedIssues:doc.flow.saved?iqcDraftIssues(doc,doc.flow.saved.content,today):[],
          flow:{...doc.flow,receipts:{},sequences:{}}}))};
    }
    const current=phase?await phase.current():(await identity(request,state))?.id===actor.id;
    if(!current)return reply({error:'LOGIN_REQUIRED'},401);
    if(!await stateRevisionIsCurrent(state))return reply({error:'REVISION_CONFLICT'},409);
    return reply(body,status);
  }catch(error){return whenFailed(error);}
}

export async function POST(request:Request){
  if(!sameOrigin(request))return reply({error:'ORIGIN_FORBIDDEN'},403);
  try{
    const command=await boundedJson(request,2_000_000) as Command;
    if(/__immutableBody|__liveContent|__proto__/.test(JSON.stringify(command)))return reply({error:'IQC_ACTION_INVALID'},422);
    const fields=command?.action==='configure'
        ? ['action','operationId','expectedRevision','expectedStateRevision','scope','confirm','reason','startAck','start']
        : ['action','operationId','expectedRevision','documentId','caseId','jobIds','start','end','draft','fields'];
    if(!command||typeof command!=='object'||Object.keys(command).some(key=>!fields.includes(key)))return reply({error:'IQC_ACTION_INVALID'},422);
    for(let attempt=0;attempt<3;attempt++){
      const starting=command.action==='configure'&&!new URL(request.url).search;
      // Each transition in the inspection workflow reads the complete routine
      // aggregate and the approved IQC timeline, and writes only this module.
      const documentWrite=['generate','create-plan','create-report','create-retest','create-disposal','draft'].includes(command.action);
      const at=new Date().toISOString(),today=companyDate(new Date(at));
      const row=starting||(documentWrite&&!new URL(request.url).search)?await env.DB.prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
        .first<{revision:number;values:string}>():null;
      const selected=row?await prepareRoutineIqcStart(env.STATE_ARCHIVE,row.values,routineIqcAuthorityKeys,
        (raw,values)=>iqcCalendarMaster(raw,iqcCalendarWindow(readRoutineIqc({revision:row.revision,values}).calendar,today,starting?command.start:undefined))):null;
      const state=selected&&row?{revision:row.revision,values:selected.values}:await readState({deferHistory:false});
      const draftWrite=command.action==='draft'&&(command.draft?.action==='save'||command.draft?.action==='submit')&&!new URL(request.url).search;
      const phase=starting||draftWrite?await routineStartupPermissionPhase(request,state):undefined;
      const {actor,permissions}=await routineIqcAccess(request,state,phase);
      if(state.values.maintenanceMode==='1')return reply({error:'MAINTENANCE'},503);
      if(command.action==='configure'&&!permissions.settings)return reply({error:'FORBIDDEN'},403);
      const control=readRoutineIqc(state);
      await checkPlanIntent(control,'iqc',command,actor,state.values);
      const response=executeRoutineIqc(control,command,state,{at,today,
        actor:{id:actor.id,name:actor.name,admin:actor.role==='admin'},permissions,id:()=>crypto.randomUUID()});
      if(response.replayed){
        const replay=reply({...response,revision:control.revision});
        if(!await stateRevisionIsCurrent(state))return reply({error:'REVISION_CONFLICT'},409);
        const current=phase?await phase.current():(await identity(request,state))?.id===actor.id;
        return current?replay:reply({error:'LOGIN_REQUIRED'},401);
      }
      const doc=control.documents.find(doc=>doc.id===command.documentId);
      if(doc&&command.action==='draft'){
        const photos=[...new Set(iqcContentPhotos(iqcDocContent(doc)))];
        for(let index=0;index<photos.length;index+=8){
          const existing=await Promise.all(photos.slice(index,index+8).map(id=>env.STATE_ARCHIVE.head('routine-iqc/photos/'+id)));
          if(existing.some(item=>!item))return reply({error:'PHOTO_NOT_UPLOADED'},422);
        }
      }
      const values={...state.values,[RI_KEY]:JSON.stringify(control)};
      const encoded=selected?await selected.encode(values[RI_KEY]):await encodeValues(values,state);
      const current=phase?await phase.current():(await identity(request,state))?.id===actor.id;
      if(!current)return reply({error:'LOGIN_REQUIRED'},401);
      if(!await stateRevisionIsCurrent(state))continue;
      const write=await env.DB.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=?')
        .bind(state.revision+1,encoded,at,state.revision).run();
      if(write.meta.changes===1)return reply({...response,revision:control.revision});
    }
    return reply({error:'REVISION_CONFLICT'},409);
  }catch(error){return whenFailed(error);}
}
