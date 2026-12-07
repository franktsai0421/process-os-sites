import { DraftConflict, sameDraftValue } from './shared-draft';

/** May only be used by the owner-private first-use workflow, after server auth. */
export const processV10StageAction='rebuild-process-v10-stage';
type RecordRow=Record<string,unknown>;
function invalid():never { throw new DraftConflict('REBUILD_PROCESS_V10_INPUT_INVALID',422); }
const row=(v:unknown,keys:readonly string[]):RecordRow=>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))return invalid();
 return v as RecordRow;
};
const str=(v:unknown,max=16000,required=false):string=>{
 if(typeof v!=='string'||v.length>max||required&&!v.trim()||v.includes('\0'))return invalid();
 return v;
};
const num=(v:unknown):number=>{
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>1000000)return invalid();
 return v;
};
const arr=<T>(v:unknown,fn:(x:unknown)=>T,cap=220):T[]=>{
 if(!Array.isArray(v)||v.length>cap||Object.keys(v).length!==v.length)return invalid();
 return v.map(fn);
};
const needed=['entry','manual','manual-inspection','machine-assembly','exit'];
const textKeys=['number','name','nameVi','purpose','purposeVi','machineType','note'] as const;

function provenance(v:unknown){
 const s=row(v,['sheet','row','photoCode','stage','number','cells','duplicateRows']);
 const cells=row(s.cells,Array.from({length:26},(_,i)=>String.fromCharCode(65+i)));
 return {sheet:str(s.sheet,250,true),row:num(s.row),photoCode:str(s.photoCode,500),stage:str(s.stage,250),number:str(s.number,500),
  cells:Object.fromEntries(Object.entries(cells).map(([k,x])=>[k,str(x)])),
  ...('duplicateRows' in s?{duplicateRows:arr(s.duplicateRows,num)}:{})};
}
function equipment(v:unknown,code:string){
 const e=row(v,['id','stageCode','line','kind','source',...textKeys]);
 if(e.stageCode!==code||e.line!==code.split('-')[0]||e.kind!=='machine-assembly')return invalid();
 return {id:str(e.id,200,true),stageCode:code,line:e.line,kind:e.kind,
  ...Object.fromEntries(textKeys.map(k=>[k,str(e[k],16000,k==='name')])),
  ...('source' in e?{source:provenance(e.source)}:{}),mediaItems:[]};
}
function template(v:unknown,code:string){
 const t=row(v,['id','name','presetKey','presetVersion','mode','people','machineIds','equipment']);
 if(typeof t.presetKey!=='string'||!needed.includes(t.presetKey)||!['human','machine'].includes(str(t.mode,20)))return invalid();
 if(t.equipment!==undefined&&t.presetKey!=='machine-assembly')return invalid();
 return {id:str(t.id,200,true),name:str(t.name,2000,true),presetKey:t.presetKey,presetVersion:str(t.presetVersion,250,true),
  mode:t.mode,people:num(t.people),machineIds:arr(t.machineIds,x=>str(x,200,true)),media:null,mediaName:'',mediaType:'',mediaItems:[],
  ...(t.equipment!==undefined?{equipment:arr(t.equipment,x=>equipment(x,code))}:{})};
}
export function rebuildProcessV10Stage(value:unknown,prior:RecordRow){
 const manifest=row(value,['format','sourceVersion','stage','templates']);
 if(manifest.format!=='process-rebuild-stage-v1'||manifest.sourceVersion!==10)return invalid();
 const code=str(manifest.stage,180,true);
 if(!/^[ABC]-[A-Z0-9][A-Z0-9 ._/-]*$/.test(code))return invalid();
 const templates=arr(manifest.templates,t=>template(t,code),5);
 if(templates.length!==5||new Set(templates.map(t=>t.id)).size!==5||new Set(templates.map(t=>t.presetKey)).size!==5)return invalid();
 if(Object.hasOwn(prior,code)){
  if(!sameDraftValue(prior[code],templates))throw new DraftConflict('REBUILD_PROCESS_STAGE_ALREADY_EXISTS',409);
  return prior;
 }
 return {...prior,[code]:templates};
}

export const processV10PhotoAction='rebuild-process-v10-photo';
export const rebuildProcessPhotoId=/^[a-f0-9]{64}$/;
export const rebuildProcessPhotoKey=(id:string)=>'private-rebuild-process/v10/jpeg/'+id;
export const rebuildProcessPhotoURL=(id:string)=>'/api/master/rebuild-process-photo?id='+id;
const maxPhotoBytes=1_300_000;
function jpeg(bytes:Uint8Array){
 if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return invalid();
 let i=2;
 while(i<bytes.length){
  if(bytes[i++]!==255)return invalid();
  while(bytes[i]===255)i++;
  const tag=bytes[i++],len=bytes[i]*256+bytes[i+1];
  if(!(len>=2&&i+len<=bytes.length))return invalid();
  if([192,193,194,195].includes(tag)){
   if(len<8)return invalid();
   const height=bytes[i+3]*256+bytes[i+4],width=bytes[i+5]*256+bytes[i+6];
   if(!height||!width||height*width>50_000_000)return invalid();
   return {height,width};
  }
  if(tag===218||tag===217)return invalid();
  i+=len;
 }
 return invalid();
}
async function decodeRebuildPhoto(input:RecordRow){
 const encoded=str(input.capture,Math.ceil(maxPhotoBytes/3)*4,true);
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0)return invalid();
 let decoded:string;try{decoded=atob(encoded);}catch{return invalid();}
 if(decoded.length>maxPhotoBytes)return invalid();
 const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0)),size=jpeg(bytes);
 if(input.width!==size.width||input.height!==size.height)return invalid();
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 return {id,bytes,size};
}
function placeRebuildPhoto(input:RecordRow,working:RecordRow,id:string){
 if(typeof input.index!=='number'||!Number.isSafeInteger(input.index)||input.index<0||input.index>=220)return invalid();
 const stage=str(input.stage,180,true),tid=str(input.templateId,200,true);
 const eid=input.equipmentId===null?null:str(input.equipmentId,200,true),name=str(input.name,500);
 const templates=working[stage];
 if(!Array.isArray(templates))throw new DraftConflict('REBUILD_PROCESS_STAGE_REQUIRED',409);
 const t=templates.find(x=>x.id===tid);
 const target=eid===null?t:Array.isArray(t?.equipment)?t.equipment.find((x:RecordRow)=>x.id===eid):null;
 if(!target||!Array.isArray(target.mediaItems))throw new DraftConflict('REBUILD_PROCESS_PHOTO_PARENT_MISSING',409);
 const photo={src:rebuildProcessPhotoURL(id),name,type:'image/jpeg'};
 if(input.index===target.mediaItems.length)target.mediaItems.push(photo);
 else if(!sameDraftValue(target.mediaItems[input.index],photo))throw new DraftConflict('REBUILD_PROCESS_PHOTO_ORDER_CONFLICT',409);
 if(eid===null){
  const first=target.mediaItems[0];
  target.media=first.src;target.mediaName=first.name;target.mediaType=first.type;
 }
}
export async function rebuildProcessV10Photo(value:unknown,prior:RecordRow,clone=true){
 const input=row(value,['format','sourceVersion','stage','templateId','equipmentId','index','name','width','height','capture']);
 if(input.format!=='process-rebuild-photo-v1'||input.sourceVersion!==10)return invalid();
 const photo=await decodeRebuildPhoto(input),working=clone?structuredClone(prior):prior;
 placeRebuildPhoto(input,working,photo.id);
 return {working,...photo};
}

async function rebuildProcessV10AssetBatch(value:unknown,prior:RecordRow,stored:(id:string)=>Promise<boolean>){
 const input=row(value,['format','sourceVersion','photos','assets']);
 if(input.sourceVersion!==10||!Array.isArray(input.photos)||!input.photos.length||input.photos.length>24||
    !Array.isArray(input.assets)||input.assets.length>12)return invalid();
 const working=structuredClone(prior),assets=new Map<string,Awaited<ReturnType<typeof decodeRebuildPhoto>>>();
 for(const raw of input.assets){
  const source=row(raw,['id','capture','width','height']),id=str(source.id,64,true);
  if(!rebuildProcessPhotoId.test(id)||assets.has(id))return invalid();
  const photo=await decodeRebuildPhoto(source);if(id!==photo.id)return invalid();
  assets.set(id,photo);
 }
 const slots=new Set<string>(),used=new Set<string>(),known=new Set<string>();
 for(const raw of input.photos){
  const p=row(raw,['stage','templateId','equipmentId','index','name','assetId']),id=str(p.assetId,64,true);
  const slot=JSON.stringify([p.stage,p.templateId,p.equipmentId,p.index]);
  if(!rebuildProcessPhotoId.test(id)||slots.has(slot))return invalid();
  slots.add(slot);used.add(id);
  if(!assets.has(id)&&!known.has(id)){
   if(!await stored(id))throw new DraftConflict('REBUILD_PROCESS_PHOTO_NOT_PREVIOUSLY_STORED',422);
   known.add(id);
  }
  placeRebuildPhoto(p,working,id);
 }
 if([...assets.keys()].some(id=>!used.has(id)))return invalid();
 return {working,photos:[...assets.values()]};
}

/** Keep the existing ordered single-photo validation, with one bounded and atomic draft save. */
export async function rebuildProcessV10PhotoBatch(value:unknown,prior:RecordRow,stored:(id:string)=>Promise<boolean>=async()=>false){
 if(value&&typeof value==='object'&&Object.hasOwn(value,'format')&&(value as RecordRow).format==='process-rebuild-photo-assets-v1')
  return rebuildProcessV10AssetBatch(value,prior,stored);
 if(!value||typeof value!=='object'||!Object.hasOwn(value,'photos')){
  const photo=await rebuildProcessV10Photo(value,prior);
  return {working:photo.working,photos:[photo]};
 }
 const input=row(value,['format','sourceVersion','photos']);
 if(input.format!=='process-rebuild-photos-v1'||input.sourceVersion!==10||!Array.isArray(input.photos)||!input.photos.length||input.photos.length>6)return invalid();
 const working=structuredClone(prior);
 const objects=new Map<string,Awaited<ReturnType<typeof rebuildProcessV10Photo>>>();
 const slots=new Set<string>();
 for(const raw of input.photos){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();
  const key=JSON.stringify([raw.stage,raw.templateId,raw.equipmentId,raw.index]);
  if(slots.has(key))return invalid();
  slots.add(key);
  const next=await rebuildProcessV10Photo(raw,working,false);
  objects.set(next.id,next);
 }
 return {working,photos:[...objects.values()]};
}
