import {createHmac,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {readState,identity,responseHeaders,linesFirstUseSessionFence} from './process-state';
import {backupOwner} from './site-backup-owner.mjs';
import {createExportTrace} from './site-backup-trace.mjs';
import {createSiteExport} from './site-backup-source.mjs';
import {freshConfiguration,inspectArchive,readFreshTarget,restoreFresh,restoreAccounts} from './site-backup-restore.mjs';
import {format,limits,openArchive,check,sha,inspectBackupSchema,verifySchema} from './site-backup-format.mjs';

const reply=(value,status=200)=>Response.json(value,{status,headers:responseHeaders});
const page='<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>資料備份與還原 · Process OS</title><link rel="stylesheet" href="/process/site-backup.css"></head><body class="backup-standalone"><nav><button id="backup-language" type="button">中文 / VI</button></nav><main id="backup-root"></main><script type="module" src="/process/site-backup.mjs?v=20261205-backup-trace"></script></body></html>';
const safeEqual=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
// The current hosting contract supplies a mutable D1 and R2, with no way to
// attest exclusive write ownership across deployments. A legacy live scan
// must never reach a public download, even if a partial catalog exists.
export const handleSiteBackup=(request,env,project)=>dispatchBackup(request,env,project);

// Internal archive-reader injection for an independently retained source.
// The public route above never accepts its implementation from bindings,
// request parameters, catalog rows, or an administrator-controlled flag.
export async function dispatchBackup(request,env,project,readRetainedSource){
  const url=new URL(request.url),action=url.searchParams.get('action')||'status';
  const site={project,origin:url.origin},program=env.PROCESS_PROGRAM_COMMIT,owner=env.PROCESS_IMPORT_OWNER_ID;
  const authorize=async()=>{
    const current=await readState({keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','maintenanceMode'],aggregateReadAhead:true}),actor=await identity(request,current);
    check(actor,'LOGIN_REQUIRED');check(backupOwner(actor,owner,current.values.platformUsers),'BACKUP_OWNER_REQUIRED');return current;
  };
  let file,trace;
  try{
    const state=await authorize();
    if(request.method==='GET'&&action==='page')return new Response(page,{headers:{...responseHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"}});
    if(request.method==='GET'&&action==='schema-check'){
      const result=await inspectBackupSchema(env.DB);
      await authorize();
      return reply(result,result.error?409:200);
    }
    check(action!=='ready'&&action!=='download-part','BACKUP_SOURCE_CUT_UNAVAILABLE');
    const fresh=freshConfiguration(env,project,url.origin);
    if(request.method==='GET'&&action==='status'){
      const last=await env.DB.prepare('SELECT created_at FROM state_backups ORDER BY created_at DESC LIMIT 1').first();
      const activation=fresh?await env.DB.prepare('SELECT a.phase FROM process_snapshot_target t JOIN process_snapshot_activations a ON a.transfer_id=t.transfer_id WHERE t.id=1').first():null;
      return reply({site:site.origin,project,revision:state.revision,program:/^[a-f0-9]{40}$/.test(program||'')?program:null,format,limits,
        lastHistoricalSnapshot:last?.created_at||null,freshConfigured:fresh&&activation?.phase!=='active',freshPhase:activation?.phase||null,sameSiteEnabled:false,wholeSiteCutAvailable:false});
    }
    check(request.method==='POST','BACKUP_METHOD');
    check(request.headers.get('Origin')===url.origin&&request.headers.get('Sec-Fetch-Site')!=='cross-site','BACKUP_ORIGIN');
    check(/^[a-f0-9]{40}$/.test(program||'')&&!/^0+$/.test(program),'BACKUP_PROGRAM_REQUIRED');
    if(action==='document-check'){
      const result=await createSiteExport({db:env.DB,bucket:env.STATE_ARCHIVE,site,program,authorize,measureDocuments:true});
      return reply(result,result.complete?200:413);
    }
    if(action==='export'){
      check(typeof readRetainedSource==='function','BACKUP_SOURCE_CUT_UNAVAILABLE');
      trace=createExportTrace();
      const result=await readRetainedSource({db:env.DB,bucket:env.STATE_ARCHIVE,site,program,authorize,trace});
      return new Response(result.body,{headers:{...responseHeaders,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="process-os.backup"','X-Backup-Manifest':result.digest,'X-Backup-Run':trace.id,'X-Backup-Bytes':String(result.size)}});
    }
    check(['preview','restore'].includes(action),'BACKUP_METHOD');
    const mode=request.headers.get('X-Backup-Mode');
    check(['fresh','same-site'].includes(mode),'BACKUP_MODE_REQUIRED');
    if(mode==='same-site'&&action==='restore')throw Error('BACKUP_SAME_SITE_DISABLED');
    if(mode==='fresh')check(fresh,'BACKUP_FRESH_DISABLED');
    check(request.headers.get('Content-Type')?.split(';')[0]==='application/octet-stream','BACKUP_CONTENT_TYPE');
    check(!request.headers.has('Content-Length')||/^\d+$/.test(request.headers.get('Content-Length'))&&Number(request.headers.get('Content-Length'))<=limits.total,'BACKUP_CAPACITY');
    file=await openArchive(request.body);const {manifest,digest}=file,prepared=await inspectArchive(file,site);
    const args={db:env.DB,bucket:env.STATE_ARCHIVE,env,site,program,digest,manifest};
    const target=mode==='fresh'?await readFreshTarget(args):null;
    if(target)restoreAccounts(manifest,target.owner);
    else {
      check(prepared.summary.sameSite&&manifest.program===program,'BACKUP_COMPATIBILITY');
      await verifySchema(env.DB);
    }
    const ticket=(expires)=>createHmac('sha256',env.PROCESS_SESSION_SECRET).update(JSON.stringify([
      'desktop-preview-v1',digest,mode,site,program,owner,sha(request.headers.get('cookie')||''),state.revision,target?.id,expires
    ])).digest('hex');
    if(action==='preview'){
      await prepared.consume();const current=await authorize();check(current.revision===state.revision,'BACKUP_SOURCE_CHANGED');
      const expires=Date.now()+10*60*1000;
      return reply({summary:prepared.summary,digest,currentRevision:current.revision,restorable:!!target,...(target?{confirmation:expires+'.'+ticket(expires)}:{reason:'BACKUP_SAME_SITE_DISABLED'})});
    }
    check(target&&request.headers.get('X-Backup-Confirm-Site')===site.origin,'BACKUP_CONFIRMATION');
    const [deadline,proof,extra]=(request.headers.get('X-Backup-Confirmation')||'').split('.'),expires=Number(deadline);
    check(!extra&&Number.isSafeInteger(expires)&&expires>=Date.now()&&expires<=Date.now()+10*60*1000&&/^[a-f0-9]{64}$/.test(proof||'')&&safeEqual(proof,ticket(expires)),'BACKUP_PREVIEW_REQUIRED');
    return reply(await restoreFresh({...args,target,prepared,reauthorize:authorize,sessionFence:()=>linesFirstUseSessionFence(request,owner)}));
  }catch(cause){
    const error=trace?trace.fail(cause):cause;
    const code=/^(BACKUP_[A-Z0-9_]+|LOGIN_REQUIRED)$/.test(error?.message||'')?error.message:'BACKUP_UNAVAILABLE';
    if(code==='LOGIN_REQUIRED'&&request.method==='GET'&&action==='page')return new Response(null,{status:303,headers:{...responseHeaders,Location:'/login?next=%2Fapi%2Fsite-backup%3Faction%3Dpage'}});
    const unavailable=['BACKUP_UNAVAILABLE','BACKUP_DATABASE_QUERY','BACKUP_DATABASE_RESULT'].includes(code)||/^BACKUP_EXPORT_.*_FAILED$/.test(code);
    const status=code==='LOGIN_REQUIRED'?401:['BACKUP_ORIGIN','BACKUP_OWNER_REQUIRED'].includes(code)?403:code==='BACKUP_METHOD'?405:code.includes('CAPACITY')?413:unavailable?503:409;
    const response=reply({error:code},status);
    if(trace)response.headers.set('X-Backup-Run',trace.id);
    return response;
  }finally{await file?.close();}
}
