// Project only approved tooling supplied by the mold adapter. No raw snapshot
// mutation, manufactured dates or cross-catalog identity fallback.
const cycles={weekly:'weekly',monthly:'monthly',quarterly:'quarterly',semiannual:'halfyear',annual:'yearly'};
const byMonths={1:'monthly',3:'quarterly',6:'halfyear',12:'yearly'};
const MAX_PIECES=500;
const stableKey=/^(?:legacy-[1-9]\d{0,2}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const array=value=>Array.isArray(value)?value:[];
export const moldInspectionCycles=Object.freeze(Object.values(cycles));

// Corrections preserve each original transfer's order. An unknown destination
// retains the last known location, as in Tooling. Names are exact user entries.
function approvedCustodyUnits(snapshot) {
 const catalogs={
  internal:new Map(array(snapshot.custodians).filter(Boolean).map(row=>[row.id,row])),
  external:new Map(array(snapshot.suppliers).filter(Boolean).map(row=>[row.id,row]))
 };
 const lookup=loc=>loc?.holderId&&Object.hasOwn(catalogs,loc.kind)?catalogs[loc.kind].get(loc.holderId):undefined;
 const groups=new Map();
 for(const tr of array(snapshot.transfers)){
  if(!tr)continue;
  if(!groups.has(tr.toolId))groups.set(tr.toolId,{roots:new Map(),effective:new Map()});
  const group=groups.get(tr.toolId),root=tr.correctionOf?group.roots.get(tr.correctionOf):tr.id;
  if(!root)continue;
  group.roots.set(tr.id,root);
  group.effective.set(root,tr.to);
 }
 return tool=>{
  let holder=lookup(tool.location);
  const group=groups.get(tool.id);
  if(group)for(const location of group.effective.values())holder=lookup(location)||holder;
  return typeof holder?.nameVi==='string'?holder.nameVi:'';
 };
}

export function projectMolds(snapshot) {
 if(!Array.isArray(snapshot?.tools))throw Error('MASTER');
 const toolCounts=new Map(),equipment=[],custodyUnitFor=approvedCustodyUnits(snapshot);
 const categories=new Map(array(snapshot.categories).filter(Boolean).map(row=>[row.id,row]));
 for(const t of snapshot.tools)if(typeof t?.id==='string'&&t.id)toolCounts.set(t.id,(toolCounts.get(t.id)||0)+1);
 for(const t of snapshot.tools){
  if(!t||toolCounts.get(t.id)!==1||!Number.isSafeInteger(t.quantity)||t.quantity<0)continue;
  const detailed=Array.isArray(t.pieces),n=detailed?t.pieces.length:t.quantity;
  if(n<1||n>MAX_PIECES||t.pieces!==undefined&&!detailed)continue;
  if(detailed){
   const structured=t.pieces.some(p=>p?.pieceId!==undefined||p?.inactive!==undefined);
   if(t.pieces.some(p=>!p||typeof p!=='object'||Object.keys(p).length!==(structured?6:4)||
     ['pieceCode','inboundDate','lastCalibrationDate','validUntil'].some(k=>typeof p[k]!=='string')||
     structured&&(typeof p.pieceId!=='string'||!stableKey.test(p.pieceId)||typeof p.inactive!=='boolean'))||
     structured&&new Set(t.pieces.map(p=>p.pieceId)).size!==n||
     (structured?t.pieces.filter(p=>!p.inactive).length:n)!==t.quantity)continue;
  }
  const custodyUnit=custodyUnitFor(t),categoryId=typeof t.categoryId==='string'?t.categoryId:'',cat=categories.get(categoryId);
  const calibrationCycle=t.inspectionFrequency!=null
   ?typeof t.inspectionFrequency==='string'&&Object.hasOwn(cycles,t.inspectionFrequency)?cycles[t.inspectionFrequency]:''
   :(typeof t.frequencyMonths==='string'||Number.isInteger(t.frequencyMonths))&&Object.hasOwn(byMonths,t.frequencyMonths)?byMonths[t.frequencyMonths]:'';
  // The approved tooling schema has a group album, not a per-piece album.
  const referencePhotoId=array(t.photos).find(p=>typeof p?.id==='string'&&/^[a-f0-9]{64}$/.test(p.id))?.id;
  for(let i=0;i<n;i++){
   const p=t.pieces?.[i],id=t.id+':'+(p?.pieceId??('legacy-'+(i+1)));
   const label=p?.pieceCode?.trim()||(!p&&typeof t.code==='string'&&t.code?t.code+'-'+String(i+1).padStart(2,'0'):'');
   equipment.push({id,toolId:t.id,assetCode:t.code,pieceMark:label,nameZh:t.nameZh||t.nameVi,nameVi:t.nameVi,unit:t.unit,custodyUnit,category:cat?.nameZh||cat?.nameVi||categoryId,categoryVi:cat?.nameVi||cat?.nameZh||categoryId,categoryId,groupId:t.code,quantity:1,
    enabled:t.enabled===true&&!t.archived&&!p?.inactive,manualInactive:!!p?.inactive||t.enabled!==true||!!t.archived,
    calibrationMethod:'internal',calibrationCycle,...(referencePhotoId&&{referencePhotoId}),
    inboundDate:p?.inboundDate||'',calibratedAt:p?.lastCalibrationDate||'',expiresAt:p?.validUntil||''});
  }
 }
 return equipment;
}
