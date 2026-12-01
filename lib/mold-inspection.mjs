// Mold-specific adapter: approved tooling snapshots are the only catalog source.
// The immutable master retains manual dates. The mold ledger, not the tooling
// shared draft, owns the approved inspection projection, locks and scrap status.
import {check,readLedger,stateFor,pieceInOpenPlan,transition,listFacts} from './piece-calibration.mjs';
import {projectMolds} from './mold-tooling-projection.mjs';
import {resetIntent} from './piece-calibration-reset.mjs';
export {readLedger};
export const moldLedgerKey='moldInspectionLedger';
export const moldPhotoPrefix='mold-inspection/photos/';
const cycles={weekly:'weekly',monthly:'monthly',quarterly:'quarterly',semiannual:'halfyear',annual:'yearly'};
export {projectMolds};
export function activeMolds(control){
 check(control?.schemaVersion===1&&Array.isArray(control.versions),'MASTER');
 if(!control.activeVersionId)return null;
 const active=control.versions.filter(v=>v.id===control.activeVersionId&&v.status==='approved');
 check(active.length===1,'MASTER'); return {id:active[0].id,equipment:projectMolds(active[0].snapshot)};
}
function itemFacts(l,row,today) {
 const f=stateFor(l,row,today), rounds=l.plans.filter(p=>p.pieces.some(x=>x.id===row.id));
 const due=!f.missing.includes('expiry')&&f.dates.expiresAt<=today;
 const activePause=f.status!=='disabled'&&f.status!=='retired'&&rounds.some(p=>p.pieces.some(x=>x.id===row.id&&x.stage!=='closed')&&l.docs.some(d=>d.plan===p.id&&d.kind==='pauseRequest'&&d.status==='approved'&&d.ids.includes(row.id)));
 // Inspection outcome is independent of the administrative stopped state, but
 // approved scrap supersedes it. stateFor's history is approved documents only.
 const lastJudgment=f.history.findLast(event=>event.result)?.result.outcome;
 const currentlyFailed=f.status!=='retired'&&['fail','abnormal'].includes(lastJudgment);
 // Expiry remains a filter/status signal, not a precondition for creating a plan early.
 return {...f,status:activePause?'maintenance':f.status,currentlyFailed,selectable:!activePause&&f.selectable,locked:rounds.length>0,open:pieceInOpenPlan(l,row.id),due};
}
export function moldCatalog(l,m,today,{masterView=false,compact=false}={}) {
 const factual=compact?moldIndexedFacts(l,today):(r=>itemFacts(l,r,today));
 const entries=(m?.equipment||[]).map(r=>({id:r.id,toolId:r.toolId,assetCode:r.assetCode,mark:r.pieceMark,name:r.nameZh||r.nameVi,nameVi:r.nameVi,quantity:1,unit:r.unit,custodyUnit:r.custodyUnit,method:r.calibrationMethod,category:r.category,categoryVi:r.categoryVi,categoryId:r.categoryId,group:r.groupId,cycle:r.calibrationCycle,inboundDate:r.inboundDate,manualInactive:r.manualInactive,...(r.referencePhotoId&&{referencePhotoId:r.referencePhotoId}),...factual(r)}));
 // Master editor must still receive every row to edit baseline dates and show trustworthy counts.
 // Inspection Items is narrower: only an effective, configured frequency creates an obligation.
 const scheduled=r=>Boolean(r.cycle)&&!['disabled','retired'].includes(r.status);
 if(masterView)return {items:entries,archive:[]};
 const items=entries.filter(scheduled),archive=entries.filter(r=>!scheduled(r)&&(r.open||(r.history?.length||r.historyFilters?.length)||r.locked||['disabled','retired'].includes(r.status))).map(r=>({...r,noFrequency:!r.cycle}));
 return {items,archive};
}
export function moldTransition(l,master,cmd,ctx){
 ctx={...ctx,moldMaintenance:true,moldScheduleDates:true};
 if(cmd.action==='newPlan') {
  check(Array.isArray(cmd.ids)&&cmd.ids.length&&cmd.ids.length<=100,'PIECES');
  for(const id of cmd.ids){const row=master?.equipment.find(r=>r.id===id);check(row&&itemFacts(l,row,ctx.today).selectable,'UNAVAILABLE');}
  const next=transition(l,master,cmd,ctx),p=next.plans.at(-1);
  for(const x of p.pieces)x.cycle=master.equipment.find(r=>r.id===x.id).calibrationCycle;
  return next;
 }
 const d=l.docs.find(d=>d.id===cmd.doc);
 if(cmd.action==='approve'&&d?.kind==='plan'){
  const p=l.plans.find(p=>p.id===d.plan);check(p,'DOCUMENT');
  // Changes approved after opening may change future plans, never this one.
  const frozen=new Map(p.pieces.map(x=>[x.id,x.cycle]));
  check(p.pieces.every(x=>Object.values(cycles).includes(x.cycle)),'CYCLE');
  return transition(l,{...master,equipment:master.equipment.map(r=>frozen.has(r.id)?{...r,calibrationCycle:frozen.get(r.id)}:r)},cmd,ctx);
 }
 const next=transition(l,master,cmd,ctx);
 // At approval, pin the approved master image's immutable content ID per report row.
 // It is reference media only and never enters the inspection evidence/reset photo sets.
 if(cmd.action==='approve'&&['initial','retest'].includes(d?.kind)){
  const references=new Map(master.equipment.map(r=>[r.id,r.referencePhotoId]));
  for(const result of next.docs.find(doc=>doc.id===d.id).rows){
   const id=references.get(result.id);
   result.referencePhotoId=typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?id:null;
  }
 }
 return next;
}
export function moldResetIntent(control,ledger,revision,id,today,planId) {
 const versions=control.versions.filter(v=>['approved','superseded','pending'].includes(v.status)).map(v=>({id:v.id,status:v.status,equipment:projectMolds(v.snapshot)}));
 const flow=control.workflow;
 const workflow=flow?{pendingId:flow.pendingId,cases:(flow.cases||[]).map(c=>({id:c.id,status:c.status,
  before:c.before?{equipment:projectMolds(c.before)}:undefined,
  content:c.content?{equipment:projectMolds(c.content)}:undefined}))}:undefined;
 const master={activeVersionId:control.activeVersionId,versions,workflow};
 const result=resetIntent({master,ledger,revision},id,today,planId);
 const effective=activeMolds(control);
 for(const r of result.preview.pieces){
  const row=effective.equipment.find(x=>x.id===r.id);
  const f=itemFacts(result.next,row,today);r.locked=f.locked;r.status=f.status;
 }
 return result;
}
// Index history once for the list; selected history gets full evidence separately.
export function moldIndexedFacts(ledger,today){
 const seed=listFacts(ledger,today),rounds=new Set(),opened=new Set(),paused=new Set(),failed=new Map(),retired=new Set(ledger.retired.map(r=>r.id));
 const planKeys=new Set();
 for(const p of ledger.plans)for(const piece of p.pieces){
  rounds.add(piece.id);
  if(piece.stage!=='closed'){opened.add(piece.id);planKeys.add(p.id+'\u0000'+piece.id);}
 }
 for(const d of ledger.docs){
  if(d.status!=='approved')continue;
  if(d.kind==='pauseRequest'){
   for(const id of d.ids)if(planKeys.has(d.plan+'\u0000'+id))paused.add(id);
  }
  for(const r of d.rows||[])failed.set(r.id,r.outcome==='fail'||r.outcome==='abnormal');
 }
 return row=>{
  const base=seed(row),activePause=base.status!=='disabled'&&base.status!=='retired'&&paused.has(row.id);
  return {...base,currentlyFailed:!retired.has(row.id)&&failed.get(row.id)===true,
   status:activePause?'maintenance':base.status,selectable:!activePause&&base.selectable,
   locked:rounds.has(row.id),open:opened.has(row.id),due:!base.missing.includes('expiry')&&base.dates.expiresAt<=today};
 };
}
