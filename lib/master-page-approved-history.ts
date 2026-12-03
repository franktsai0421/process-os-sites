import {createHash} from 'node:crypto';
import {isLinesOnlyMaster} from './master-layout.mjs';
import {DraftConflict,stableDraftJSON} from './shared-draft';
import {env} from 'cloudflare:workers';
import {approvedVersion,approvedVersionEvidence,approvedVersions} from './approved-history';
import {recordJSONResponse} from './state-records-response';
import type {VersionedControl,NumericVersion,WorkflowAdapter} from './versioned-shared-workflow';
import type {SharedDraft} from './shared-draft';
type Snapshot=Record<string,unknown>;
type Page='AB'|'C'|'LINES';
type Root={linesDraftLayout?:string;versions:(NumericVersion<Snapshot>&{scope:string;sourceVersions?:unknown;legacyTopologyHistory?:unknown;linesHistoryMode?:unknown;sourceTopologyDigest?:unknown})[];workflowScopes?:Record<string,SharedDraft<Snapshot>>};
const owner=(page:Page)=>page==='LINES'?'LINES':page+'.catalog';
export const legacyMasterPageId=(page:Page,sourceScope:string,id:string)=>'legacy-master-page:'+JSON.stringify([page,sourceScope,id]);
export function parseLegacyMasterPageId(id:string){if(!id.startsWith('legacy-master-page:'))return null;try{const row=JSON.parse(id.slice(19));return Array.isArray(row)&&row.length===3&&['AB','C','LINES'].includes(row[0])&&['AB','C'].includes(row[1])&&typeof row[2]==='string'&&row[2].length>0&&row[2].length<=500?{page:row[0] as Page,scope:row[1] as string,id:row[2] as string}:null;}catch{return null;}}
// The original catalog writers can issue approvals after mixed adoption.
// Use only the closed version membership sealed into its one LINES baseline.
function originalLinesVersions(root:Root) {
 const fail=():never=>{throw new DraftConflict('MASTER_LINES_HISTORY_PROVENANCE_INVALID',409);};
 const baselines=root.versions.filter(v=>v.scope==='LINES'&&v.id.startsWith('page-baseline:LINES:'));
 const baseline=baselines[0];
 if(baselines.length!==1||!['approved','superseded'].includes(baseline.status)||
    root.versions.some(v=>v!==baseline&&['legacyTopologyHistory','linesHistoryMode','sourceTopologyDigest'].some(k=>Object.hasOwn(v,k))))return fail();
 const index=new Map<string,typeof baseline|null>();
 for(const version of root.versions)index.set(version.id,index.has(version.id)?null:version);
 if(index.get(baseline.id)!==baseline)return fail();
 if(Object.hasOwn(baseline,'linesHistoryMode')||Object.hasOwn(baseline,'sourceTopologyDigest')){
  const {linesHistoryMode,sourceVersions,sourceTopologyDigest}=baseline;
  if(linesHistoryMode!=='current-only'||Object.hasOwn(baseline,'legacyTopologyHistory')||
     typeof sourceTopologyDigest!=='string'||!/^[a-f0-9]{64}$/.test(sourceTopologyDigest)||
     !Array.isArray(sourceVersions)||sourceVersions.length!==2)return fail();
  for(const [i,scope] of (['AB','C'] as const).entries()){
   const pin=sourceVersions[i],original=index.get(pin?.versionId);
   if(!pin||typeof pin!=='object'||Object.keys(pin).length!==2||pin.scope!==scope||
      original?.scope!==scope||!['approved','superseded'].includes(original.status))return fail();
  }
  const digest=createHash('sha256').update(stableDraftJSON({linesHistoryMode,sourceVersions,sourceTopologyDigest})).digest('hex');
  if(baseline.id!=='page-baseline:LINES:'+digest)return fail();
  return new Set<string>();
 }
 const history=baseline.legacyTopologyHistory as {AB?:unknown;C?:unknown;topologyDigest?:unknown}|undefined;
 const sources=baseline.sourceVersions;
 if(!history||typeof history!=='object'||Object.keys(history).length!==3||typeof history.topologyDigest!=='string'||
    !/^[a-f0-9]{64}$/.test(history.topologyDigest)||!Array.isArray(sources)||sources.length!==2)return fail();
 const digest=createHash('sha256').update(stableDraftJSON({sourceVersions:sources,legacyTopologyHistory:history})).digest('hex');
 if(baseline.id!=='page-baseline:LINES:'+digest)return fail();
 const selected=new Set<string>();
 for(const [i,scope]of (['AB','C'] as const).entries()){
  const ids=history[scope],pin=sources[i];
  if(!Array.isArray(ids)||!pin||pin.scope!==scope||typeof pin.versionId!=='string'||!ids.includes(pin.versionId))return fail();
  for(const id of ids){
   const version=index.get(id);
   if(typeof id!=='string'||selected.has(id)||version?.scope!==scope||!['approved','superseded'].includes(version.status))return fail();
   selected.add(id);
  }
 }
 return selected;
}
// Projection identities exist only in responses. No page baseline, writer,
// combined LINES approval, or persistent alias is created from legacy history.
export function createMasterPageApprovedHistory(page:Page,getRoot:()=>unknown):NonNullable<WorkflowAdapter<Snapshot,VersionedControl<Snapshot>>['approvedHistory']>{
 const control=(scope:string):VersionedControl<Snapshot>=>{const root=getRoot() as Root;return {versions:root.versions.filter(v=>v.scope===scope),activeVersionId:root.workflowScopes?.[scope]?.active.id||null,workflow:root.workflowScopes?.[scope]};};
 const rows=()=>{
  const root=getRoot() as Root,modern=control(owner(page)),modernIds=new Set(modern.versions.map(v=>v.id));
  const originalIds=page==='LINES'&&isLinesOnlyMaster(root)?originalLinesVersions(root):null;
  const metadata=(c:VersionedControl<Snapshot>)=>{const counts=new Map<string,number>();for(const row of c.versions)counts.set(row.id,(counts.get(row.id)||0)+1);return approvedVersions(c,true).filter(v=>counts.get(v.id)===1&&approvedVersionEvidence(c,v,true)?.kind!=='formal-baseline').map(v=>({id:v.id,number:v.number,status:v.id===c.activeVersionId?'approved':'superseded',creatorName:v.creatorName,createdAt:v.createdAt,approvalEvidence:approvedVersionEvidence(c,v,true)}));};
  // The first-use baseline attests only to current topology. Older approvals
  // keep their original AB/C identities and must never be offered as LINES.
  const legacyScopes=originalIds?.size===0?[]:page==='LINES'?['AB','C']:[page];
  const legacy=legacyScopes.flatMap(scope=>metadata(control(scope)).filter(v=>(!originalIds||originalIds.has(v.id))&&!modernIds.has(legacyMasterPageId(page,scope,v.id))).map(v=>({...v,id:legacyMasterPageId(page,scope,v.id),sourceScope:'master:'+scope,sourceVersionId:v.id,sourcePart:scope})));
  const modernHistory=metadata(modern).filter(row=>originalIds?.size!==0||row.approvalEvidence?.kind==='approved-case'&&!row.id.startsWith('page-baseline:LINES:'));
  return [...legacy,...modernHistory].reverse();
 };
 return {metadata:rows,async version(id){
  const row=rows().find(row=>row.id===id);if(!row)return null;
  const selected=parseLegacyMasterPageId(id);
  if(!selected)return approvedVersion(control(owner(page)),id,true);
  if(selected.page!==page||page!=='LINES'&&selected.scope!==page)return null;
  const original=approvedVersion(control(selected.scope),selected.id,true);if(!original||original.approvalEvidence.kind==='formal-baseline')return null;
  // Exactly one chosen legacy body; metadata above never visits snapshots.
  const body=JSON.parse(await recordJSONResponse({snapshot:original.snapshot},env.STATE_ARCHIVE,{}).text()).snapshot as Snapshot;
  if(!body||typeof body!=='object'||Array.isArray(body))return null;
  const snapshot=page==='LINES'?{[selected.scope]:{lines:body.lines}}:{products:body.products,...(Object.hasOwn(body,'categoryGroups')?{categoryGroups:body.categoryGroups}:{})};
  return {...original,id,sourceScope:'master:'+selected.scope,sourceVersionId:selected.id,snapshot};
 }};
}
