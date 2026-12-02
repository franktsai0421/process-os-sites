// Read-only active equipment dependency. Select before immutable hydration;
// never pass this projection to the workflow parser or a save/backup encoder.
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const reference=value=>object(value)&&Object.keys(value).length===1&&object(value.__immutableBody)&&
  typeof value.__immutableBody.sha256==='string'&&/^[a-f0-9]{64}$/.test(value.__immutableBody.sha256)&&
  value.__immutableBody.key==='state-records/v1/'+value.__immutableBody.sha256+'.json';
const invalid=()=>{throw Error('EQUIPMENT_CATALOG_INVALID');};
export function calibrationEquipmentDependency(control){
 if(!control?.calibrationUnavailable&&!control?.calibrationApprovedDates)return control;
 const unavailable=control.calibrationUnavailable||[],dates=control.calibrationApprovedDates||{};
 if(!Array.isArray(unavailable)||!unavailable.every(id=>typeof id==='string')||!object(dates))invalid();
 const ids=new Set(unavailable);
 return {...control,versions:control.versions.map(v=>v.id===control.activeVersionId&&v.status==='approved'
  ? {...v,equipment:v.equipment.map(row=>{
    const pair=Object.hasOwn(dates,row.id)?dates[row.id]:undefined;
    if(pair!==undefined&&(!object(pair)||typeof pair.calibratedAt!=='string'||typeof pair.expiresAt!=='string'))invalid();
    if(!pair&&!ids.has(row.id))return row;
    return {...row,...(pair?{calibratedAt:pair.calibratedAt,expiresAt:pair.expiresAt}:{}),...(ids.has(row.id)?{enabled:false}:{})};
  })}:v)};
}
function select(control,allowReferences=false){
  if(!object(control)||control.schemaVersion!==1||!Array.isArray(control.versions)||
    !Array.isArray(control.issues)||!object(control.reservedMarks))invalid();
  if(control.activeVersionId===null&&control.versions.length===0)
    return{schemaVersion:1,activeVersionId:null,versions:[],issues:control.issues,reservedMarks:{}};
  if(typeof control.activeVersionId!=='string'||!control.activeVersionId)invalid();
  const active=control.versions.filter(version=>object(version)&&version.id===control.activeVersionId);
  if(active.length!==1||active[0].status!=='approved')invalid();
  const version={id:active[0].id,status:'approved'};
  for(const field of ['equipment','groups','categories','subcategories','issues']){
    const value=active[0][field]??(field==='issues'?control.issues:['equipment','groups'].includes(field)?undefined:[]);
    if(!Array.isArray(value)&&!(allowReferences&&reference(value)))invalid();
    version[field]=value;
  }
  const selected={schemaVersion:1,activeVersionId:control.activeVersionId,versions:[version],issues:[],reservedMarks:{},...(control.calibrationUnavailable?{calibrationUnavailable:control.calibrationUnavailable}:{}),...(control.calibrationApprovedDates?{calibrationApprovedDates:control.calibrationApprovedDates}:{})};
  return allowReferences?selected:calibrationEquipmentDependency(selected);
}
export function projectEquipmentCatalog(key,raw){
  if(key!=='routineEquipmentControl')return undefined;
  return JSON.stringify(select(JSON.parse(raw),true));
}
export function equipmentCatalog(raw){
  // Missing module has always been a legal empty catalog in the existing GET.
  return select(raw===undefined?{schemaVersion:1,activeVersionId:null,versions:[],issues:[],reservedMarks:{}}:JSON.parse(raw));
}

// Request-local and lazily built. An ordinary Save that preserves its existing
// references need not parse/index the catalog; validation on review still does.
// Do not cache across requests: each caller pins its own state revision.
export function activeEquipmentIndex(raw, parse) {
  let index;
  const getIndex = () => {
    if (index) return index;
    const control = calibrationEquipmentDependency(parse(raw, {}));
    const approved = control?.versions?.find(v => v.id === control.activeVersionId && v.status === 'approved');
    return index = new Map((approved?.equipment || []).map(row => [row.id, row]));
  };
  return {get: id => getIndex().get(id), has: id => getIndex().has(id)};
}

// Use the first matching row, like Array.find, even for legacy duplicates.
export function firstEquipmentRowsById(rows) {
  const index = new Map();
  for (const row of rows) if (!index.has(row.id)) index.set(row.id, row);
  return index;
}
