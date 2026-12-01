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
type Snapshot={items:{equipmentId?:string;deleted?:boolean;isDeleted?:boolean}[]};
type Library={
 activeVersionId?:string;
 versions:{id:string;status:string;snapshot:unknown}[];
 workflow?:{working?:unknown;saved?:{content:unknown};pendingId?:string;cases?:{id:string;status:string;content:unknown}[]};
};
export const standardKeys=['qualityMasterControl','iqcMasterControl','ipqcCMasterControl','ipqcABMasterControl'] as const;
type StandardKey=typeof standardKeys[number];
function unverified():never{throw Error('EQUIPMENT_REFERENCES_UNVERIFIED');}
export function* liveSnapshots(lib:Library,includeActive=true){
 if(!Array.isArray(lib?.versions))unverified();
 if(includeActive&&lib.activeVersionId){
  const active=lib.versions.filter(v=>v.id===lib.activeVersionId&&v.status==='approved');
  if(active.length!==1)unverified();
  yield active[0].snapshot;
 }
 const opened=lib.versions.filter(v=>['draft','pending','pending-test'].includes(v.status));
 for(const v of opened)yield v.snapshot;
 const flow=lib.workflow;
 if(!flow)return;
 const pending=(flow.cases??[]).filter(c=>c.status==='pending');
 if(flow.pendingId&&!pending.some(c=>c.id===flow.pendingId))unverified();
 for(const c of pending)yield c.content;
 if(opened.length||pending.length){
  if('working' in flow)yield flow.working;
  if(flow.saved)yield flow.saved.content;
 }
}
export function* standardLibraries(key:StandardKey,root:Record<string,any>){
 if(key==='qualityMasterControl'){
  for(const [name,lib] of Object.entries<Library>(root.libraries))yield {name:name.toUpperCase(),lib,whole:false};
 }else if(key==='ipqcABMasterControl'){
  for(const [scope,lib] of Object.entries<Library>(root.scopes))yield {name:'IPQC-AB '+scope,lib,whole:false};
  if(root.moduleDraft)yield {name:'IPQC-AB ',lib:root.moduleDraft as Library,whole:true};
 }else yield {name:key==='iqcMasterControl'?'IQC':'IPQC-C',lib:root as Library,whole:false};
}
function* sources(key:StandardKey,raw:string){
 for(const {name,lib,whole} of standardLibraries(key,JSON.parse(raw)))
  for(const body of liveSnapshots(lib,!whole))yield {name,body,whole};
}
function matchingScopes(body:unknown,whole:boolean,id:string):string[]{
 const result:string[]=[];
 const inspect=(scope:string,snapshot:Snapshot)=>{
  if(!Array.isArray(snapshot?.items))unverified();
  if(snapshot.items.some(r=>!r.isDeleted&&!r.deleted&&r.equipmentId===id))result.push(scope);
 };
 if(whole){
  const scopes=(body as {scopes?:Record<string,Snapshot>})?.scopes;
  if(!scopes||typeof scopes!=='object'||Array.isArray(scopes))unverified();
  for(const [scope,snapshot] of Object.entries(scopes))inspect(scope,snapshot);
 }else inspect('',body as Snapshot);
 return result;
}
export function blockingEquipmentStandards(values:Record<string,string>,id:string){
 const blocked=new Set<string>();
 for(const key of standardKeys)if(values[key]!==undefined){
  for(const {name,body,whole} of sources(key,values[key]))
   for(const scope of matchingScopes(body,whole,id))blocked.add(name+scope);
 }
 return [...blocked];
}
type StandardRef={sha256:string;key:string};
export async function blockingStoredEquipmentStandards(
 id:string,readAggregate:(key:StandardKey)=>Promise<string|undefined>,
 getRef:(body:unknown)=>StandardRef|undefined,readBody:(ref:StandardRef)=>Promise<string>,
){
 const blocked=new Set<string>();
 // Retain only matches for verified aliases. Hydrated snapshots are released between reads.
 const cache=new Map<string,string[]>();
 for(const key of standardKeys){
  const raw=await readAggregate(key);
  if(raw===undefined)continue;
  for(const {name,body,whole} of sources(key,raw)){
   const ref=getRef(body),cacheKey=ref&&((whole?'module:':'group:')+ref.sha256);
   let matches=cacheKey?cache.get(cacheKey):undefined;
   if(!matches){
    matches=matchingScopes(ref?JSON.parse(await readBody(ref)):body,whole,id);
    if(cacheKey)cache.set(cacheKey,matches);
   }
   for(const scope of matches)blocked.add(name+scope);
  }
 }
 return [...blocked];
}
