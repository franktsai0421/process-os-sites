import {env} from 'cloudflare:workers';
import hosting from '../../../../.openai/hosting.json';
import {identity,readState,stateRevisionIsCurrent} from '@/lib/process-state';
import {identityKeys} from '@/lib/delivery-read-plan.mjs';
import {privateHeaders} from '@/lib/site-security.mjs';
import {permitsUnconfiguredRebuildCatalog,rebuildOwnerProject} from '@/lib/sites-rebuild-owner.mjs';
import {rebuildProcessPhotoId,rebuildProcessPhotoKey} from '@/lib/master-rebuild-process';

const deny=(status:number)=>new Response(null,{status,headers:privateHeaders});
export async function GET(request:Request){
 const url=new URL(request.url),id=url.searchParams.get('id')||'';
 if(hosting.project_id!==rebuildOwnerProject||url.origin!=='https://process-os-rebuild-draft.franktsai0421.chatgpt.site'||
    [...url.searchParams].length!==1||!rebuildProcessPhotoId.test(id))return deny(404);
 let unread:ReadableStream|null=null;
 try{
  const state=await readState({keys:[...identityKeys]}),actor=await identity(request,state);
  if(!actor||!await permitsUnconfiguredRebuildCatalog(env as unknown as Record<string,unknown>,hosting,actor,env.DB))return deny(403);
  const object=await env.STATE_ARCHIVE.get(rebuildProcessPhotoKey(id));unread=object?.body||null;
  if(!object||object.customMetadata?.contentSha256!==id||object.httpMetadata?.contentType!=='image/jpeg')return deny(404);
  const fresh=await readState({keys:[...identityKeys]});
  if(fresh.revision!==state.revision||!await identity(request,fresh)||!await stateRevisionIsCurrent(fresh))return deny(409);
  const result=new Response(object.body,{headers:{...privateHeaders,'Content-Type':'image/jpeg','Content-Length':String(object.size),
   'Content-Security-Policy':"sandbox; default-src 'none'"}});
  unread=null;return result;
 }catch{return deny(503);}finally{await unread?.cancel().catch(()=>{});}
}
