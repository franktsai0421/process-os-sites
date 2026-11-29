import {pieceInOpenPlan,readLedger,stateFor} from './piece-calibration.mjs';
import {vietnamToday} from './routine-equipment';
export const ledgerKey='pieceCalibrationLedger';
function masterFacts(ledger:ReturnType<typeof readLedger>,row:Row,today:string){
 const {locked,dates,status}=stateFor(ledger,row,today);
 let dateEditDeniedReason:string|null=null;
 if(status==='retired')dateEditDeniedReason='retired';
 else if(locked)dateEditDeniedReason='approved-calibration';
 else if(pieceInOpenPlan(ledger,row.id))dateEditDeniedReason='active-plan';
 return {locked,dates,status,dateEditDeniedReason};
}
export function calibrationFacts(rows:Row[], ledgerRaw?:string) {
 if(!ledgerRaw)return {};
 const ledger=readLedger(ledgerRaw),today=vietnamToday();
 return Object.fromEntries(rows.map(row=>[row.id,masterFacts(ledger,row,today)]));
}
type Row={id:string;calibratedAt?:string|null;expiresAt?:string|null};
export function lockedDateChanges(master:Row[],incoming:Row[],raw?:string){
 if(!raw)return [];
 const ledger=readLedger(raw),rows=new Map(incoming.map(r=>[r.id,r])),today=vietnamToday();
 return master.filter(r=>{
  if(!masterFacts(ledger,r,today).dateEditDeniedReason)return false;
  const candidate=rows.get(r.id);
  return !candidate||(r.calibratedAt??'')!==(candidate.calibratedAt??'')||(r.expiresAt??'')!==(candidate.expiresAt??'');
 }).map(r=>r.id);
}
type Standard={equipmentId?:string;deleted?:boolean;isDeleted?:boolean};
type Snapshot={items:Standard[]};
type Library<T=Snapshot>={activeVersionId?:string;versions:{id:string;status:string;snapshot:T}[];workflow?:{working?:T;saved?:{content:T}}};
const isOpen=(version:{status:string})=>['draft','pending','pending-test'].includes(version.status);
function openSnapshots<T>(lib:Library<T>){
 const opened=lib.versions.filter(isOpen);
 const snapshots=opened.map(v=>v.snapshot);
 if(opened.length&&lib.workflow?.working)snapshots.push(lib.workflow.working);
 if(opened.length&&lib.workflow?.saved)snapshots.push(lib.workflow.saved.content);
 return snapshots;
}
export function blockingEquipmentStandards(values:Record<string,string>,id:string){
 const blocked=new Set<string>();
 function inspect(name:string,s:Snapshot){
  if(!Array.isArray(s?.items))throw Error('EQUIPMENT_REFERENCES_UNVERIFIED');
  if(s.items.some(r=>!r.isDeleted&&!r.deleted&&r.equipmentId===id))blocked.add(name);
 }
 function inspectLibrary(name:string,lib:Library){
  const active=lib.versions.find(v=>v.id===lib.activeVersionId&&v.status==='approved');
  if(lib.activeVersionId&&!active)throw Error('EQUIPMENT_REFERENCES_UNVERIFIED');
  if(active)inspect(name,active.snapshot);
  for(const snapshot of openSnapshots(lib))inspect(name,snapshot);
 }
 if(values.qualityMasterControl)for(const [name,lib] of Object.entries<Library>(JSON.parse(values.qualityMasterControl).libraries))inspectLibrary(name.toUpperCase(),lib);
 for(const [key,name] of [['iqcMasterControl','IQC'],['ipqcCMasterControl','IPQC-C']])if(values[key])inspectLibrary(name,JSON.parse(values[key]));
 if(values.ipqcABMasterControl){
  const root=JSON.parse(values.ipqcABMasterControl);
  for(const [scope,lib] of Object.entries<Library>(root.scopes))inspectLibrary('IPQC-AB '+scope,lib);
  // An open whole-module Save can retain a choice after a group's working copy changed again.
  if(root.moduleDraft)for(const snapshot of openSnapshots<{scopes:Record<string,Snapshot>}>(root.moduleDraft)){
   if(!snapshot?.scopes||typeof snapshot.scopes!=='object'||Array.isArray(snapshot.scopes))throw Error('EQUIPMENT_REFERENCES_UNVERIFIED');
   for(const [scope,section] of Object.entries(snapshot.scopes))inspect('IPQC-AB '+scope,section);
  }
 }
 return [...blocked];
}
