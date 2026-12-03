import {approvedMasterPageSource,hasIndependentMasterLines} from '@/lib/master-approved-pages';
import {stageReferences,usedMasterStageCodes} from '@/lib/master-stage-references';
import {visibleStageReferences} from '@/lib/master-stage-reference-response';
import {readSharedStateRow,readState,identity,can,responseHeaders} from '@/lib/process-state';

type Row=Record<string,unknown>;
const object=(v:unknown):Row=>v && typeof v==='object' && !Array.isArray(v)?v as Row:{};
const list=(v:unknown):Row[]=>Array.isArray(v)?v:[];
const auth=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:{...responseHeaders,'cache-control':'no-store'}});

// Discard archives before immutable bodies are fetched. Keep all version IDs
// for approval-identity uniqueness; only current/open owner bodies are required.
function project(key:string,raw:string) {
 if(key!=='masterDataControl' && key!=='processAuthoringControl' && key!=='approvalVersions')return raw;
 const data=JSON.parse(raw);
 const liveFlow=(flow:Row)=>({scope:flow.scope,active:flow.active,working:flow.working,pendingId:flow.pendingId,
   saved:flow.saved && {content:object(flow.saved).content},
   cases:Array.isArray(flow.cases)?list(flow.cases).filter(c=>c.status==='pending').map(c=>({id:c.id,status:c.status,content:c.content})):undefined});
 if(key==='processAuthoringControl'){
   return JSON.stringify({workflow:liveFlow(object(data.workflow))});
 }
 if(key==='approvalVersions')return JSON.stringify(list(data).filter(row=>['approved','draft','pending','pending-test'].includes(String(row.status))));
 if(!hasIndependentMasterLines(data)||!data.active?.PROCESS||!Array.isArray(data.versions))throw Error('Incomplete master');
 const mixed=data.linesDraftLayout==='lines-v1',owners=new Set(['LINES','PROCESS',...(mixed?['AB','C']:['AB.catalog','C.catalog'])]);
 const flows=object(data.workflowScopes);
 return JSON.stringify({...Object.fromEntries(['linesDraftLayout','pageDraftLayout','page','legacyPageSources'].filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]])),
   active:Object.fromEntries(Object.entries(object(data.active)).filter(([k])=>owners.has(k))),
   workflowScopes:Object.fromEntries(Object.entries(flows).filter(([k])=>owners.has(k)).map(([k,v])=>[k,liveFlow(object(v))])),
   versions:list(data.versions).map(v=>{
     const scope=String(v.scope),flow=object(flows[scope]),activeId=object(flow.active).id;
     const include=owners.has(scope) && (['draft','pending','pending-test'].includes(String(v.status)) || v.status==='approved'&&(!activeId||activeId===v.id));
     return {id:v.id,scope:v.scope,status:v.status,...(include?{snapshot:v.snapshot}:{})};
   })});
}

export async function GET(request:Request){
 const q=new URL(request.url).searchParams,line=q.get('line'),pin=q.get('revision'),id=q.get('stageId'),code=q.get('code');
 if(!line||!['A','B','C'].includes(line)||!pin||!/^\d+$/.test(pin)||!Number.isSafeInteger(Number(pin))||
    [...q.keys()].some(k=>!['line','revision','stageId','code'].includes(k)||q.getAll(k).length!==1)||
    id!==null&&(!id||id.length>512)||code!==null&&(!id||!code||code.length>512))return reply({error:'REFERENCE_INVALID'},422);
 const allowed=async(s:Awaited<ReturnType<typeof readState>>)=>!!await identity(request,s)&&await can(request,s,'lines.view');
 try{
   const pre=await readState({keys:auth});if(!await allowed(pre))return reply({error:'FORBIDDEN'},403);
   const row=await readSharedStateRow();if(!row||row.revision!==Number(pin))return reply({error:'REFERENCE_CHANGED'},409);
   const stored=JSON.parse(row.values),manifest=stored.__processRecords?.values;
   const authoring=manifest?Object.hasOwn(manifest,'processAuthoringControl'):!!stored.processAuthoringControl;
   if(!manifest&&(stored.__processChunks||stored.__processR2))return reply({error:'REFERENCE_UNAVAILABLE'},409);
   const state=await readState({keys:['masterDataControl',...(authoring?['processAuthoringControl']:['approvalVersions'])],
     includeProcessEditors:!authoring,projectValue:project},row);
   if(authoring&&!state.values.processAuthoringControl)return reply({error:'REFERENCE_UNAVAILABLE'},409);
   const master=JSON.parse(state.values.masterDataControl);
   if(!master.active?.PROCESS||authoring&&!JSON.parse(state.values.processAuthoringControl).workflow?.working)return reply({error:'REFERENCE_UNAVAILABLE'},409);
   if(!hasIndependentMasterLines(master))return reply({error:'REFERENCE_UNAVAILABLE'},409);
   const full=approvedMasterPageSource(master,'LINES').content,part=line==='C'?'C':'AB';
   const pairs=new Map<string,{stageId:string;code:string}>();
   const add=(source:Row)=>{
     const matches=list(object(source[part]).lines).filter(l=>l.code===line);
     if(matches.length!==1)throw Error('Ambiguous line');
     const ids=new Set<string>();
     for(const s of list(matches[0].stages)){
       if(typeof s.id!=='string'||!s.id||ids.has(s.id)||typeof s.code!=='string'||!s.code)throw Error('Invalid stage');
       ids.add(s.id);pairs.set(JSON.stringify([s.id,s.code]),{stageId:s.id,code:s.code});
     }
   };
   add(full);if(master.workflowScopes?.LINES?.working)add(master.workflowScopes.LINES.working);
   const stages=[...pairs.values()];
   let body;
   if(id){
     const selected=stages.filter(stage=>stage.stageId===id && (!code||stage.code===code));
     if(selected.length!==1)return reply({error:'REFERENCE_NO_LONGER_AVAILABLE'},404);
     const target=selected[0],impact=stageReferences(state.values,[target.code],undefined,master);
     body={...target,inUse:impact.total>0,details:await visibleStageReferences(request,impact,'LINES')};
   }else{
     const used=usedMasterStageCodes(state.values,stages.map(s=>s.code),master);
     body={stages:stages.map(s=>({...s,inUse:used.has(s.code)}))};
   }
   const fresh=await readState({keys:auth});
   if(!await allowed(fresh))return reply({error:'FORBIDDEN'},403);
   if(fresh.revision!==row.revision)return reply({error:'REFERENCE_CHANGED'},409);
   return reply({revision:row.revision,line,...body});
 }catch{return reply({error:'REFERENCE_UNAVAILABLE'},503);}
}
