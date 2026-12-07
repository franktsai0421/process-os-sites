import {createHash} from 'node:crypto';
export const rebuildOwnerProject='appgprj_6b16816098548191bf5668048ff40a69';
const origin='https://process-os-rebuild-draft.franktsai0421.chatgpt.site';
const owner='frank';
const digest=value=>createHash('sha256').update(value).digest('hex');
const check=(value,code)=>{if(!value)throw Error(code);};
const rebuildTarget=digest(rebuildOwnerProject+'|'+origin),rebuildManifest=digest('owner-only-empty-rebuild-v1');
/** An empty catalog is deliberate only on the initialized private rebuild Site. */
export async function permitsUnconfiguredRebuildCatalog(values,hosting,actor,db){
 if(hosting.project_id!==rebuildOwnerProject||values.PROCESS_IMPORT_ENABLED==='1'||actor?.id!==owner||actor.role!=='admin'||actor.sessionType!=='platform')return false;
 const row=await db.prepare('SELECT project_id,target,manifest_sha,owner_id FROM process_owner_bootstrap WHERE id=1').first();
 return row?.project_id===rebuildOwnerProject&&row.target===rebuildTarget&&row.manifest_sha===rebuildManifest&&row.owner_id===owner;
}
/** Only the fixed private site can initialize its own first account. */
export function rebuildOwnerConfig(values,hosting){
 check(hosting.project_id===rebuildOwnerProject&&values.PROCESS_REBUILD_OWNER_SETUP_ENABLED==='1','REBUILD_OWNER_DISABLED');
 const email=values.PROCESS_REBUILD_OWNER_EMAIL,programCommit=values.PROCESS_PROGRAM_COMMIT,signer=values.PROCESS_SESSION_SECRET;
 check(typeof email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254&&
  typeof programCommit==='string'&&/^[a-f0-9]{40}$/.test(programCommit)&&!/^[0]+$/.test(programCommit)&&
  typeof signer==='string'&&/^[a-f0-9]{64}$/.test(signer)&&!/^[0]+$/.test(signer)&&
  values.PROCESS_SESSION_REVOCATION_ENABLED==='1'&&values.PROCESS_RELEASE_DISABLED==='true'&&
  values.DEMO_LOGIN_ENABLED==='false'&&values.PROCESS_IMPORT_ENABLED!=='1'&&values.PROCESS_OWNER_BOOTSTRAP_ENABLED!=='1','REBUILD_OWNER_SETTINGS');
 return {email:email.toLowerCase(),programCommit,origin,owner};
}
/** Identity comes only from Sites dispatch on this owner-private deployment. */
export function assertRebuildOwnerIdentity(headers,config){
 const id=headers.get('oai-authenticated-user-id'),email=headers.get('oai-authenticated-user-email');
 check(typeof id==='string'&&/^[A-Za-z0-9_~:-]{8,200}$/.test(id)&&typeof email==='string'&&email.toLowerCase()===config.email,'REBUILD_OWNER_IDENTITY');
}
export function authorizeRebuildOwner(request,config){
 const url=new URL(request.url);
 check(url.origin===config.origin&&url.pathname==='/api/setup/rebuild-owner'&&!url.search&&!url.hash&&
  request.method==='POST'&&request.headers.get('Origin')===config.origin&&request.headers.get('Sec-Fetch-Site')==='same-origin'&&
  request.headers.get('Content-Type')?.split(';')[0]==='application/json','REBUILD_OWNER_ORIGIN');
 assertRebuildOwnerIdentity(request.headers,config);
}
export function validateRebuildOwnerBody(body){
 check(body&&typeof body==='object'&&Object.keys(body).sort().join()==='confirmation,password'&&typeof body.password==='string'&&typeof body.confirmation==='string','REBUILD_OWNER_INPUT');
 return body;
}
export async function initializeRebuildOwner({request,config,body,store,hashPassword,validatePassword,now=Date.now,attemptId=()=>crypto.randomUUID()}){
 authorizeRebuildOwner(request,config);
 const data=validateRebuildOwnerBody(body);
 validatePassword(data.password,data.confirmation);
 await store.assertEmpty();
 const passwordHash=await hashPassword(data.password);
 check(typeof passwordHash==='string'&&/^scrypt\$32768\$8\$3\$[a-f0-9]{48}\$[a-f0-9]{128}$/.test(passwordHash),'REBUILD_OWNER_HASH');
 await store.assertEmpty();
 const stamp=now();
 await store.initialize({
  projectId:rebuildOwnerProject,target:rebuildTarget,manifest:rebuildManifest,
  programCommit:config.programCommit,ownerId:owner,attempt:attemptId(),createdAt:stamp,expiresAt:stamp+60000,
  values:JSON.stringify({platformUsers:JSON.stringify([{id:owner,name:'Frank',role:'admin',enabled:true,authEpoch:0,passwordHash}])}),
  updatedAt:new Date(stamp).toISOString(),
 });
 return {initialized:true,loginRequired:true};
}
