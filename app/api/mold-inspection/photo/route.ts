import {readPhotoUpload,photoUploadFailure} from '@/lib/photo-upload.mjs';
import {moldInspectionAvailable} from '@/lib/mold-inspection-access';
import {moldLedgerKey,moldPhotoPrefix,readLedger} from '@/lib/mold-inspection.mjs';
import { env } from 'cloudflare:workers';
import {readState,readSharedStateRow,createMoldInspectionPermissionPhase,sameOrigin,responseHeaders} from '@/lib/process-state';

const authKeys=['platformUsers','processCustomRoles','processRoleTemplateOverrides','processAccessControl','maintenanceMode'];
const types=new Set(['image/jpeg','image/png','image/webp','image/gif']);
const issue=(error:string,status:number)=>Response.json({error},{status,headers:responseHeaders});

async function authority(request:Request){
 const row=await readSharedStateRow();
 if(!row)return null;
 const state=await readState({keys:authKeys,aggregateReadAhead:true},row),phase=await createMoldInspectionPermissionPhase(request,state);
 return {phase,row,state};
}
type PictureDoc={rows:{photos:string[]}[]};

export async function GET(request:Request){
 if(!moldInspectionAvailable(request))return issue('FEATURE_DISABLED',404);
 const id=new URL(request.url).searchParams.get('id')||'';
 if(!/^[a-f0-9]{64}$/.test(id))return issue('NOT_FOUND',404);
 try{
  const auth=await authority(request);
  if(!auth)return issue('INSPECTION_UNAVAILABLE',503);
  const {phase,row}=auth;
  if(!phase.actor||!phase.allowed('tooling.view')||!phase.allowed('routine.view')&&!phase.allowed('approval.view'))return issue('FORBIDDEN',403);
  const scoped=await readState({keys:[moldLedgerKey]},row),ledger=readLedger(scoped.values[moldLedgerKey]);
  if(ledger.revokedPhotos?.includes(id)||!ledger.docs.some((doc:PictureDoc)=>doc.rows.some(r=>r.photos.includes(id))))return issue('NOT_FOUND',404);
  const file=await env.STATE_ARCHIVE.get(moldPhotoPrefix+id);
  if(!file)return issue('NOT_FOUND',404);
  if(!await phase.current())return issue('FORBIDDEN',403);
  const contentType=file.httpMetadata?.contentType;
  if(!contentType||!types.has(contentType))return issue('NOT_FOUND',404);
  return new Response(file.body,{headers:{'Content-Type':contentType,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return issue('INSPECTION_UNAVAILABLE',503);}
}
export async function PUT(request:Request){
 if(!moldInspectionAvailable(request))return issue('FEATURE_DISABLED',404);
 if(!sameOrigin(request))return issue('ORIGIN',403);
 try{
  const auth=await authority(request);
  if(!auth)return issue('INSPECTION_UNAVAILABLE',503);
  const {phase,row,state}=auth;
  if(!phase.actor||!['tooling.view','routine.view','routine.edit','routine.save'].every(phase.allowed))return issue('FORBIDDEN',403);
  if(state.values.maintenanceMode==='1')return issue('MAINTENANCE',503);
  const contentType=request.headers.get('content-type')?.split(';')[0]||'';
  if(!types.has(contentType))return issue('PHOTO_TYPE',415);
  const bytes=await readPhotoUpload(request,5_000_000);
  const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const scoped=await readState({keys:[moldLedgerKey]},row),ledger=readLedger(scoped.values[moldLedgerKey]);
  if(ledger.revokedPhotos?.includes(id))return issue('PHOTO_REVOKED',409);
  const existing=await env.STATE_ARCHIVE.head(moldPhotoPrefix+id);
  const latest=await readSharedStateRow();
  if(!latest||latest.revision!==row.revision||latest.values!==row.values)return issue('REVISION',409);
  if(!await phase.current())return issue('FORBIDDEN',403);
  if(!existing)await env.STATE_ARCHIVE.put(moldPhotoPrefix+id,bytes,{httpMetadata:{contentType}});
  return Response.json({id,url:'/api/mold-inspection/photo?id='+id},{headers:responseHeaders});
 }catch(error){return photoUploadFailure(error)||issue('INSPECTION_UNAVAILABLE',503);}
}
