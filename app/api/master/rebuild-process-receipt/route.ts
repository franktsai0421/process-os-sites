import { env } from 'cloudflare:workers';
import hosting from '../../../../.openai/hosting.json';
import { permitsUnconfiguredRebuildCatalog,rebuildOwnerProject } from '@/lib/sites-rebuild-owner.mjs';
import { masterWorkflowAdapter } from '@/lib/master-workflow';
import { versionedWorkflowRoute } from '@/lib/versioned-shared-workflow';
import { privateHeaders } from '@/lib/site-security.mjs';
import { readPhotoBytes } from '@/public/process/photo-policy.mjs';
import { identity, readState } from '@/lib/process-state';
import { identityKeys } from '@/lib/delivery-read-plan.mjs';

const origin='https://process-os-rebuild-draft.franktsai0421.chatgpt.site';
const deny=(error:string,status:number)=>Response.json({error},{status,headers:privateHeaders});
export async function POST(request:Request){
 const self=new URL(request.url);
 if(hosting.project_id!==rebuildOwnerProject||self.origin!==origin||self.pathname!=='/api/master/rebuild-process-receipt'||
    self.searchParams.size!==1||self.searchParams.get('compact')!=='1'||
    request.headers.get('Origin')!==origin||request.headers.get('Sec-Fetch-Site')!=='same-origin'||request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return deny('FORBIDDEN',403);
 try{
  const owner=(actor:Awaited<ReturnType<typeof identity>>)=>permitsUnconfiguredRebuildCatalog(env as unknown as Record<string,unknown>,hosting,actor,env.DB);
  if(!await owner(await identity(request,await readState({keys:[...identityKeys]}))))return deny('FORBIDDEN',403);
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readPhotoBytes(request,2048)));
  if(!value||Object.keys(value).sort().join()!=='seal'||!value.seal||
     Object.keys(value.seal).sort().join()!=='clientId,expectedRevision,generation,input,operationId,sequence')return deny('REBUILD_PROCESS_FENCE_INPUT_INVALID',422);
  const url=origin+'/api/master/workflow?scope=PROCESS&caseMetadata=1';
  const headers=new Headers(request.headers);headers.delete('content-length');
  const body=JSON.stringify({command:{...value.seal,action:'save',moduleAction:'rebuild-process-v10-seal-uncommitted'}});
  return await versionedWorkflowRoute(masterWorkflowAdapter('PROCESS',{rebuildOwner:owner})).POST(new Request(url,{method:'POST',headers,body}));
 }catch{return deny('REBUILD_PROCESS_FENCE_UNAVAILABLE',503);}
}
