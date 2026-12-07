import {env} from 'cloudflare:workers';
import hosting from '../../../../.openai/hosting.json';
import {boundedJson,privateHeaders} from '@/lib/site-security.mjs';
import {passwordHash,validatePassword} from '@/lib/passwords';
import {allowLoginAttempt} from '@/lib/login-limit';
import {authorizeRebuildOwner,initializeRebuildOwner,rebuildOwnerConfig} from '@/lib/sites-rebuild-owner.mjs';
import {createOwnerBootstrapStore} from '@/lib/sites-owner-bootstrap-store.mjs';

export async function POST(request:Request){
 try {
  const config=rebuildOwnerConfig(env as unknown as Record<string,unknown>,hosting);
  authorizeRebuildOwner(request,config);
  const body:unknown=await boundedJson(request);
  if(!await allowLoginAttempt(request,'private-rebuild-owner'))return Response.json({error:'REBUILD_OWNER_RATE_LIMIT'},{status:429,headers:privateHeaders});
  return Response.json(await initializeRebuildOwner({request,config,body,store:createOwnerBootstrapStore(env.DB,env.STATE_ARCHIVE),hashPassword:passwordHash,validatePassword}),{headers:privateHeaders});
 }catch(error){
  const code=error instanceof Error?error.message:'';
  const status=code==='REBUILD_OWNER_DISABLED'||code==='REBUILD_OWNER_SETTINGS'?404:
   code==='REBUILD_OWNER_IDENTITY'||code==='REBUILD_OWNER_ORIGIN'?403:
   code==='OWNER_SETUP_OCCUPIED'?409:
   code==='BODY_TOO_LARGE'?413:
   /^(REBUILD_OWNER_INPUT|INVALID_JSON|PASSWORD_LENGTH|PASSWORD_MISMATCH)$/.test(code)?400:503;
  const publicError=status===409?'REBUILD_OWNER_ALREADY_SET':(status===400&&/^PASSWORD_/.test(code)?code:'REBUILD_OWNER_SETUP_UNAVAILABLE');
  return Response.json({error:publicError},{status,headers:privateHeaders});
 }
}
