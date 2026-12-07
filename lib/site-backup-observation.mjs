import {directRequest} from './site-backup-direct.mjs';
import {directPage} from './site-backup-direct-page.mjs';
import {directBudget,directBudgetCode,identityReadLimit} from './site-backup-direct-budget.mjs';
import {stageControls} from './site-backup-stage-page.mjs';
import {activeStage,stagedRequest} from './site-backup-stage-source.mjs';
// Read-only, stateless observation. Only a server-created continuation chooses
// a table, record or object. No request provides storage locators or SQL.
import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {identity,verifiedSession,sessionCookieName,responseHeaders,allowedKey} from './process-state';
import {decodeRecordValues} from './state-records';
import {backupOwner} from './site-backup-owner.mjs';
import {BackupError,check,columns,decode,sameKeys,sha,verifySchema} from './site-backup-format.mjs';
import {projectResource,verifyCheckpointMembers} from './site-backup-source.mjs';
import {recordPath,storageOnly,portableJson} from './site-backup-graph.mjs';
import {checkAssetIndex,jsonResource,attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {admitPhoto,chain,companyImage,consumeDirectoryPage,DirectoryError,emptyHash,readDirectoryPage,newScan,pageGraph,photoRange,rangeBytes} from './site-backup-observation-storage.mjs';
import {inventoryRecordNames,refusedCategory} from './site-backup-observation-inventory.mjs';
import {historicalSlot,oldEditor} from './site-backup-legacy-authoring.mjs';
import {recordSlots,visitRecordSlice,wrapperRef} from './site-backup-observation-records.mjs';
import {oneCookie,grantCookie,verifyJobProof,setupPage} from './site-backup-observation-job.mjs';
import * as approvals from './site-backup-observation-approval.mjs';
import {approvedRecipient,sealObservationFrame} from './site-backup-observation-seal.mjs';
import {workerPath,observationDownloadWorker} from './site-backup-observation-download.mjs';
import {encryptedObservationPage} from './site-backup-observation-encrypted-page.mjs';
import {observationPage} from './site-backup-observation-page.mjs';
import {validateAssetIndex} from './site-security.mjs';
import {photoStateModules} from './snapshot-photo-references.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const MiB=1024**2;
const rowLimit=2*MiB,responseLimit=8*MiB;
const tableNames=Object.keys(columns);
const scope='v150-portable-business-v2';
const headers={...responseHeaders,'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'};
const reply=(value,status=200)=>Response.json(value,{headers,status});
const emptyTables=()=>Object.fromEntries(tableNames.map(name=>[name,[]]));
const mac=(key,text)=>createHmac('sha256',key).update(text).digest();
const json=value=>JSON.stringify(value);
const now=()=>Date.now();

function admission(request,env,project){
  const url=new URL(request.url);
  const privateFile=url.pathname===approvals.privateFilePath+'/direct'&&env.PROCESS_BACKUP_DIRECT_DOWNLOAD==='1'||url.pathname===approvals.privateFilePath||url.pathname===approvals.privateFilePath+'/transfer/worker.js';
  const approval=privateFile?approvals.privateFileApproval(env,project,url.origin):approvals.observationApproval(env,project,url.origin);
  const program=env.PROCESS_PROGRAM_COMMIT;
  const permit=approval&&{...approval,program};
  const standing=permit?.mode==='owner-session'||privateFile&&permit?.mode==='owner-private-file';
  const fields=['project','origin','program','owner','scope','destination',...(standing?['mode']:['notBefore','expires'])];
  const active=standing?permit.owner==='frank'&&(privateFile?permit.mode==='owner-private-file':typeof permit.recipientSpki==='string'):
    permit&&Number.isSafeInteger(permit.notBefore)&&Number.isSafeInteger(permit.expires)&&permit.notBefore<=now()&&
    permit.expires>now()&&permit.expires-permit.notBefore<=7*86400000;
  if(permit&&Object.hasOwn(permit,'recipientSpki'))fields.push('recipientSpki');
  check(permit&&sameKeys(permit,fields)&&
    permit.project===project&&permit.origin===url.origin&&url.protocol==='https:'&&
    /^[0-9a-f]{40}$/.test(permit.program)&&!/^0+$/.test(permit.program)&&
    permit.scope===scope&&permit.owner===env.PROCESS_IMPORT_OWNER_ID&&typeof permit.owner==='string'&&
    typeof permit.destination==='string'&&/^private-offline-[a-z0-9-]{1,64}$/.test(permit.destination)&&
    active&&
    env.PROCESS_SESSION_REVOCATION_ENABLED==='1'&&env.DEMO_LOGIN_ENABLED==='false'&&
    typeof env.PROCESS_SESSION_SECRET==='string'&&env.PROCESS_SESSION_SECRET.length>=32,'OBS_DISABLED');
  if(request.method==='GET'){
    check(!url.search&&[null,url.origin].includes(request.headers.get('Origin'))&&
      [null,'same-origin','none'].includes(request.headers.get('Sec-Fetch-Site')),'OBS_ORIGIN');
    return permit;
  }
  check(request.method==='POST'&&!url.search&&request.headers.get('Origin')===url.origin&&
    [null,'same-origin'].includes(request.headers.get('Sec-Fetch-Site')),'OBS_ORIGIN');
  check(request.headers.get('X-Observation-Scope')===scope&&request.headers.get('X-Observation-Destination')===permit.destination,'OBS_APPROVAL');
  return permit;
}

// Preserve platform-session, epoch, revocation and stable-account decisions.
// Limit source hydration during authorization too. Legacy current envelopes
// without a bounded identity reader fail before any data page can be returned.
async function authorize(request,env,owner){
  const session=await verifiedSession(request);
  check(session,'OBS_LOGIN');
  check(session.sessionType==='platform'&&session.id===owner,'OBS_OWNER');
  const row=await env.DB.prepare('SELECT CASE WHEN length(CAST("values" AS BLOB))<=? THEN "values" END AS payload FROM shared_state WHERE id=1').bind(rowLimit).first();
  check(typeof row?.payload==='string','OBS_IDENTITY_LAYOUT');
  const envelope=JSON.parse(row.payload);
  check(!envelope.__processChunks&&!envelope.__processR2,'OBS_IDENTITY_LAYOUT');
  let values=envelope,gets=0;
  if(envelope.__processRecords){
    const bounded={async get(key){
      check(recordPath.test(key)&&++gets<=identityReadLimit,'OBS_IDENTITY_LAYOUT');
      const obj=await env.STATE_ARCHIVE.get(key);
      if(!obj)return null;
      if(obj.size>128*1024){await obj.body.cancel();throw Error('OBS_IDENTITY_LAYOUT');}
      return {text:async()=>decode(await readBoundedBody(obj.body,128*1024))};
    }};
    ({values}=await decodeRecordValues(bounded,envelope,{keys:['platformUsers']}));
  }
  const actor=await identity(request,{values});
  check(backupOwner(actor,owner,values.platformUsers),'OBS_OWNER');
  return session.authEpoch;
}

function seal(key,state){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  return Buffer.concat([iv,cipher.update(Buffer.from(json(state))),cipher.final(),cipher.getAuthTag()]).toString('base64url');
}
function unseal(key,token){
  try{
    check(/^[a-zA-Z0-9_-]{40,6300}$/.test(token),'OBS_CONTINUATION');
    const b=Buffer.from(token,'base64url');
    check(b.toString('base64url')===token,'OBS_CONTINUATION');
    const cipher=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    cipher.setAuthTag(b.subarray(-16));
    const s=JSON.parse(Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]));
    check(s.deadline>now(),'OBS_CONTINUATION');return s;
  }catch{throw Error('OBS_CONTINUATION');}
}

// Fixed projections and seek pagination. SQL checks byte size before returning
// material. A too-large first row cannot disappear behind a filtering WHERE.
async function oneRow(db,table,after=null,exact=null){
  const fields=columns[table],size=fields.map(f=>'coalesce(length(CAST("'+f+'" AS BLOB)),0)').join('+');
  const list=fields.map(f=>'CASE WHEN ('+size+')<=?1 THEN "'+f+'" END AS "'+f+'"').join(',');
  const predicate=exact!==null?' WHERE id=?2':after!==null?' WHERE id>?2':'';
  const args=exact!==null?[exact]:after!==null?[after]:[];
  const row=await db.prepare('SELECT '+list+' FROM "'+table+'"'+predicate+' ORDER BY id LIMIT 1').bind(rowLimit,...args).first();
  if(row)check(row.id!==null&&(typeof row.id==='number'||typeof row.id==='string'&&row.id.length<=256),'OBS_ROW_LIMIT');
  return row;
}

function allowed(name){
  // Dedicated workflow routes own these keys outside the generic shared-state
  // writer. Legacy editorKey() emits category:line; keep each segment bounded.
  return ['processAccessControl','bomMasterControl','processAuthoringControl','routineFqcEnabled'].includes(name)||
    Object.hasOwn(photoStateModules,name)||
    (name.startsWith('processEditor:')?oldEditor(name):allowedKey(name));
}

// Detail applies only to this already-redacted values group. Earlier names
// passed the same admission predicate. Bound extra work after the first refusal.
class RecordValuesRefusal extends BackupError {
  constructor(names,first,allowed){
    super('OBS_SCOPE_RECORD_VALUES');
    const end=Math.min(names.length,first+256);
    const flags={conversion:false,editor:false,other:false,complete:end===names.length};
    for(let i=first;i<end;i++){
      const name=names[i];
      if(allowed(name))continue;
      flags[refusedCategory(name)]=true;
    }
    this.flags=flags;
  }
}

// Check portable state roots after graph redaction, including historical
// monoliths and both the inline authority and records-v1 reference maps.
function verifyModules(raw,documents,depth=0){
  check(depth<=4,'OBS_SCOPE_WRAPPER_DEPTH');
  let state;try{state=JSON.parse(raw);}catch{throw new BackupError('OBS_SCOPE_STATE_SHAPE');}
  check(state&&typeof state==='object'&&!Array.isArray(state),'OBS_SCOPE_STATE_SHAPE');
  for(const [name,value] of Object.entries(state)){
    if(name==='__processR2'){
      check(documents.has(value.key),'BACKUP_REFERENCE_MISSING');
      verifyModules(documents.get(value.key),documents,depth+1);
    }else if(name==='__processRecords'){
      for(const [group,code] of [[value.values,'OBS_SCOPE_RECORD_VALUES'],[value.legacySources===undefined?{}:value.legacySources,'OBS_SCOPE_LEGACY_SOURCES'],
        [value.allocations===undefined?{}:value.allocations,'OBS_SCOPE_ALLOCATIONS']]){
        check(group&&typeof group==='object'&&!Array.isArray(group),'OBS_SCOPE_STATE_SHAPE');
        const admitted=name=>allowed(name)||(code!=='OBS_SCOPE_ALLOCATIONS'&&historicalSlot(name));
        const names=Object.keys(group),first=names.findIndex(name=>!admitted(name));
        if(first>=0){
          if(code==='OBS_SCOPE_RECORD_VALUES')throw new RecordValuesRefusal(names,first,admitted);
          throw new BackupError(code);
        }
      }
    }else check(allowed(name),'OBS_MODULE_SCOPE');
  }
}

export async function memberPage(env,p,progress){
  const ctx=pageGraph(env.STATE_ARCHIVE,p),{graph,documents,lookup,read,keys}=ctx,key=p.key;
  async function verified(checked){
    if(!progress){await ctx.verify(checked);return true;}
    progress.references=await ctx.verifySlice(progress.references,checked);
    return !progress.references;
  }
  if(jsonResource.test(key)){
    if(progress&&key.startsWith('piece-calibration/recovery/')){
      const raw=await read(key),text=decode(raw),data=JSON.parse(text);
      check(p.type==='application/json','BACKUP_UNSUPPORTED_CONTAINER');
      verifyCheckpointMembers(key,text,data);
      const members=new Map(data.media.map(m=>['piece-calibration/recovery/v1/media/'+m.key,{type:m.mime,size:m.size}]));
      const items=[...members],stop=Math.min(items.length,progress.offset+32);
      while(progress.offset<stop){
        const [path,expected]=items[progress.offset++],pin=await lookup(path);
        check(pin.type===expected.type&&pin.size===expected.size,'BACKUP_CHECKPOINT_MEDIA');
      }
      if(progress.offset<items.length)return null;
      const clean=await projectResource(key,p,()=>raw,k=>members.get(k),graph,true);
      if(!await verified(new Set(members.keys())))return null;
      return {kind:'resource',documents:[...documents,[key,clean]]};
    }
    const text=await projectResource(key,p,read,lookup,graph,true);
    if(!await verified())return null;
    return {kind:'resource',documents:[...documents,[key,text]]};
  }
  const data=await read(key),tables=emptyTables();
  if(key.startsWith('web-feedback/')){
    const row=await oneRow(env.DB,'web_feedback_store',null,1);
    check(row,'BACKUP_ATTACHMENT_RELATION');tables.web_feedback_store.push(row);
  }
  if(key.startsWith('access-events/')){
    const row=await oneRow(env.DB,'access_event_exports',null,key.split('/').at(-1).slice(0,-4));
    check(row,'BACKUP_REPORT_RELATION');tables.access_event_exports.push(row);
  }
  const item={key,type:p.type,size:p.size,customMetadata:attachmentMetadata(p)};
  item.sha256=await verifyAttachment(item,data,{feedback:tables.web_feedback_store.length?JSON.parse(tables.web_feedback_store[0].payload):{},
    events:tables.access_event_exports,tables,keys,visit:graph.visit,
    checkOriginalJson:(raw,value)=>check(portableJson(raw,value)===raw,'BACKUP_UNSAFE_ATTACHMENT')});
  if(!await verified())return null;
  return {kind:'media',item,body:Buffer.from(data).toString('base64')};
}

// A large asset directory is a bounded JSON document but may describe many
// objects. Validate native metadata in slices against the same immutable index
// version. The original V2 policy and whole-directory fences still run.
async function indexPage(bucket,index){
  const ctx=pageGraph(bucket,index.pin),raw=await ctx.read(index.pin.key),digest=sha(raw);
  check(!index.digest||index.digest===digest,'OBS_SOURCE_CHANGED');index.digest=digest;
  const data=JSON.parse(decode(raw));checkAssetIndex(data,validateAssetIndex);
  const stop=Math.min(index.offset+32,data.assets.length);
  while(index.offset<stop){
    const a=data.assets[index.offset++],p=await ctx.lookup(a.key);
    check(p.type===a.contentType&&p.size===a.bytes&&p.customMetadata.sha256===a.sha256,'BACKUP_ASSET_INDEX');
  }
  if(index.offset<data.assets.length)return null;
  // The encrypted cursor binds the completed slices to this exact index.
  const checked=new Map(data.assets.map(a=>[a.key,{type:a.contentType,size:a.bytes,customMetadata:{sha256:a.sha256}}]));
  const text=await projectResource(index.pin.key,index.pin,()=>raw,k=>checked.get(k),ctx.graph,true);
  index.references=await ctx.verifySlice(index.references,new Set(checked.keys()));
  if(index.references)return null;
  return {kind:'resource',documents:[...ctx.documents,[index.pin.key,text]]};
}

const scopeErrors=new Set(['OBS_SCOPE_WRAPPER_DEPTH','OBS_SCOPE_STATE_SHAPE','OBS_SCOPE_RECORD_VALUES','OBS_SCOPE_LEGACY_SOURCES','OBS_SCOPE_ALLOCATIONS']);
const splittable=new Set(['OBS_GRAPH_READ_CALLS','OBS_GRAPH_INPUT_BYTES','OBS_GRAPH_DOCUMENT_COUNT','OBS_GRAPH_OUTPUT_BYTES','OBS_GRAPH_VERIFY_STALLED']);
const graphErrors=new Set([...splittable,'OBS_GRAPH_OBJECT_BYTES','OBS_GRAPH_ASSET_LIST_TRUNCATED','OBS_GRAPH_CONTINUATION_BYTES','OBS_GRAPH_BODY_COUNT','OBS_GRAPH_WRAPPER_LAYOUT']);

export async function rowPage(bucket,row,table,pending,callLimit){
  if(pending.recordSlice){
    const progress=pending.recordSlice;
    try{
      // The smallest body window cannot be subdivided further. Keep its
      // previous full graph allowance; the outer hard request meter still applies.
      const limit=progress.bodies?.batch===1?undefined:callLimit;
      return await visitRecordSlice(bucket,row,table,progress,verifyModules,limit);
    }
    catch(error){
      if(!(error instanceof BackupError)||!splittable.has(error.message))throw error;
      if(!progress.bodies)progress.bodies={offset:0,batch:8,rewrites:{}};
      else if(progress.bodies.batch>1)progress.bodies.batch=Math.floor(progress.bodies.batch/2);
      else throw error;
      delete progress.references;
      return {complete:false,page:null};
    }
  }
  try{
    const {graph,documents,verifySlice}=pageGraph(bucket,null,null,pending.fullRow?undefined:callLimit);
    const clean=await graph.visit(row,'',table,2);
    if(table==='shared_state'||table==='state_backups')verifyModules(clean.values,documents);
    pending.references=await verifySlice(pending.references);
    if(pending.references)return {complete:false,page:null};
    return {complete:true,page:{kind:'row',table,row:clean,documents:[...documents]}};
  }catch(error){
    if(!(error instanceof BackupError)||!splittable.has(error.message))throw error;
    // Only a native records root or wrapper has safe independent boundaries.
    // A speculative soft read limit must not disqualify another previously
    // admissible shape. Retry that same MAC-pinned row once at its old limit.
    const soft=callLimit!==undefined&&!pending.fullRow&&['OBS_GRAPH_READ_CALLS','OBS_GRAPH_VERIFY_STALLED'].includes(error.message);
    let plan;
    try{plan=recordSlots(row,table,verifyModules);}
    catch(layout){if(!soft)throw layout;}
    if(!plan&&!wrapperRef(row,table)){
      if(!soft)throw error;
      pending.fullRow=true;return {complete:false,page:null};
    }
    delete pending.references;
    pending.recordSlice={index:0,rewrites:{}};
    if(plan?.slots.length===1)pending.recordSlice.bodies={offset:0,batch:8,rewrites:{}};
    return {complete:false,page:null};
  }
}

export async function handleObservation(request,env,project){return observation(request,env,project,null);}
async function observation(request,env,project,internal){
  let phase='admission',graphStage='',graphDeadline=0;
  const direct=new URL(request.url).pathname===approvals.privateFilePath+'/direct';
  if(direct&&env.PROCESS_BACKUP_DIRECT_DOWNLOAD!=='1')return reply({error:'OBS_DISABLED'},404);
  const budget=direct?(internal?.budget||directBudget(env)):null;
  if(budget&&!internal)env=budget.env;
  const auth=owner=>{budget?.auth();return authorize(request,env,owner);};
  try{
    const permit=admission(request,env,project);
    let recipient=Object.hasOwn(permit,'recipientSpki')?approvedRecipient(permit.recipientSpki):null;
    if(request.body&&!direct){
      const body=request.body.getReader();
      try{const part=await body.read();if(!part.done){await body.cancel();throw Error('OBS_ORIGIN');}}
      finally{body.releaseLock();}
    }
    phase='authorization';await auth(permit.owner);
    const privateJob=permit.mode==='owner-private-file',url=new URL(request.url);
    const scriptPath=privateJob?approvals.privateFilePath+'/transfer/worker.js':workerPath;
    const nonce=randomBytes(18).toString('base64');
    if(!internal&&request.headers.has('X-Stage-Action')){
      check(privateJob&&url.pathname===approvals.privateFilePath,'OBS_DISABLED');
      const stage=activeStage(env,permit);check(stage,'OBS_DISABLED');
      check(![...request.headers.keys()].some(k=>k.startsWith('x-job-')||k.startsWith('x-observation-')&&!['x-observation-scope','x-observation-destination'].includes(k)),'OBS_APPROVAL');
      return reply(await stagedRequest({request,env,permit,stage,cookie:oneCookie(request,sessionCookieName(request)),auth:()=>authorize(request,env,permit.owner),
        observe:async context=>{
          const resp=await observation(request,env,project,context);check(resp.ok,'OBS_STAGE_REFUSED');return resp.json();
        }}));
    }
    if(internal){
      check(privateJob&&(internal.direct?direct:request.method==='POST'&&url.pathname===approvals.privateFilePath),'OBS_DISABLED');
      recipient=internal.recipient;permit.job=internal.job;permit.deadline=internal.deadline;
    }else if(privateJob){
      const binding=oneCookie(request,sessionCookieName(request));
      check(binding,'OBS_LOGIN');
      const jobKey=mac(env.PROCESS_SESSION_SECRET,json(['process-dot-export-v1',permit,sha(binding)]));
      const cookie=oneCookie(request,grantCookie);
      let grant;
      if(cookie){
        try{grant=unseal(jobKey,cookie);}catch{}
        if(grant)check(grant.kind==='recipient','OBS_APPROVAL');
      }
      const setup=['X-Job-Challenge','X-Job-Recipient','X-Job-Proof'].some(name=>request.headers.has(name));
      if(setup){
        check(!grant&&request.method==='POST'&&url.pathname===approvals.privateFilePath&&
          !['X-Observation-Continuation','X-Observation-Batch-Check','X-Observation-Transfer-Check'].some(n=>request.headers.has(n)),'OBS_APPROVAL');
        const challenge=request.headers.get('X-Job-Challenge'),spki=request.headers.get('X-Job-Recipient');
        const opened=unseal(jobKey,challenge);
        check(opened.kind==='challenge','OBS_APPROVAL');
        await verifyJobProof(challenge,spki,request.headers.get('X-Job-Proof'));
        await authorize(request,env,permit.owner);
        check(opened.deadline>now(),'OBS_CONTINUATION');
        const token=seal(jobKey,{kind:'recipient',spki,job:randomBytes(16).toString('hex'),deadline:now()+8*3600000});
        return Response.json({bound:true},{headers:{...headers,'Set-Cookie':grantCookie+'='+token+'; Path='+approvals.privateFilePath+'; HttpOnly; Secure; SameSite=Strict; Max-Age=28800'}});
      }
      if(!grant){
        check(request.method==='GET'&&url.pathname===approvals.privateFilePath,'OBS_APPROVAL');
        const challenge=seal(jobKey,{kind:'challenge',nonce:randomBytes(16).toString('hex'),deadline:now()+5*60000});
        return new Response(setupPage(nonce,challenge,permit.destination,activeStage(env,permit)?stageControls(nonce,permit.destination,env.PROCESS_STAGE_MODE==='probe-v1'):''),{headers:{...headers,'Content-Type':'text/html; charset=utf-8',
          'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
      }
      recipient=approvedRecipient(grant.spki);
      permit.job=grant.job;
      permit.recipientSpki=grant.spki;
      permit.deadline=grant.deadline;
      if(direct){
        check(![...request.headers.keys()].some(k=>k.startsWith('x-observation-')&&!['x-observation-scope','x-observation-destination'].includes(k)||k.startsWith('x-stage-')||k.startsWith('x-job-')),'OBS_APPROVAL');
        const key=mac(jobKey,json(['direct-attachment/v1',permit,sha(cookie)]));
        return directRequest(request,{key,permit,recipient,headers,authorize:()=>auth(permit.owner),observe:async(cursor,mode)=>{
          const resp=await observation(request,env,project,{direct:true,mode,budget,key:mac(key,'source'),cursor,job:grant.job,deadline:grant.deadline,recipient});
          if(resp instanceof Response){const v=await resp.json();throw Error(v.error||'DIRECT_REFUSED');}
          return resp;
        }});
      }
    }
    if(url.pathname===scriptPath){
      check(recipient&&request.method==='GET'&&request.headers.get('Service-Worker')==='script','OBS_DISABLED');
      return new Response(observationDownloadWorker(permit.destination,recipient.kid,permit.expires??null,privateJob),{headers:{...headers,
        'Content-Type':'text/javascript; charset=utf-8','Content-Security-Policy':"default-src 'none'; connect-src 'self'" }});
    }
    if(request.method==='GET'&&!internal?.direct){
      const html=recipient?encryptedObservationPage(permit.destination,nonce,recipient.kid,permit.expires??null,privateJob,privateJob&&activeStage(env,permit)?stageControls(nonce,permit.destination,env.PROCESS_STAGE_MODE==='probe-v1'):'',privateJob&&env.PROCESS_BACKUP_DIRECT_DOWNLOAD==='1'?directPage(nonce,permit.destination,permit.job):''):observationPage(permit.destination,nonce);
      return new Response(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"+(recipient?"; worker-src "+permit.origin+scriptPath:"")}});
    }
    const key=internal?internal.key:mac(env.PROCESS_SESSION_SECRET,json(['v150-observation/2/cursor-v1',permit,sha(request.headers.get('Cookie')||'')]));
    const token=internal?internal.cursor:request.headers.get('X-Observation-Continuation');
    phase='continuation';
    // The signed platform login (at most eight hours) is checked on every
    // request. Later logins have distinct nonces and cannot open this cursor.
    const deadline=(permit.mode==='owner-session'||permit.mode==='owner-private-file')?now()+8*3600000:Math.min(permit.expires,now()+3600000);
    const s=token===null?{id:privateJob?permit.job:randomBytes(16).toString('hex'),started:new Date().toISOString(),deadline,
      phase:'inventory',table:0,after:null,scan:newScan(),rows:0,raw:emptyHash,pages:0,bytes:0,coverage:emptyHash}:unseal(key,token);
    if(privateJob)s.deadline=Math.min(s.deadline,permit.deadline);
    if(internal)check(s.id===internal.job&&s.deadline===internal.deadline,'OBS_STAGE_REFUSED');
    graphDeadline=s.deadline;
    if(request.headers.has('X-Observation-Batch-Check')){
      check((permit.mode==='owner-session'||privateJob)&&recipient&&token&&request.headers.get('X-Observation-Batch-Check')==='1'&&
        !request.headers.has('X-Observation-Transfer-Check'),'OBS_CONTINUATION');
      return reply({id:s.id});
    }
    if(request.headers.has('X-Observation-Transfer-Check')){
      check((permit.mode==='owner-session'||permit.mode==='owner-private-file')&&request.headers.get('X-Observation-Transfer-Check')==='1'&&token&&s.phase==='finish','OBS_CONTINUATION');
      return reply({id:s.id});
    }
    if(!token||s.phase==='finish'){
      budget?.stage('SCHEMA');
      try{await verifySchema(env.DB);}catch(error){throw budget?.refusal??error;}
    }
    let page=null,receipt;
    phase=s.phase;budget?.stage(phase.toUpperCase());
    if(phase==='inventory'||phase==='recheck'||phase==='members'){
      if(s.resource){
        graphStage=jsonResource.test(s.resource.pin.key)?'resource':'attachment';
        page=await memberPage(env,s.resource.pin,s.resource);
        if(page)delete s.resource;
      }else if(s.indexCheck){
        graphStage='asset-index';
        page=await indexPage(env.STATE_ARCHIVE,s.indexCheck);
        if(page){s.assetEntries=s.indexCheck.offset;delete s.indexCheck;}
      }else if(s.member){
        page=await photoRange(env.STATE_ARCHIVE,s.member);
        if(s.member.offset===s.member.pin.size)delete s.member;
      }else{
        const listing=s.scan.done?null:await readDirectoryPage(env.STATE_ARCHIVE,s.scan);
        let used=0,smallBytes=0;const small=[];
        for(const pin of listing?.pins.slice(s.scan.offset)??[]){
          graphStage='attachment';
          const photo=phase==='members'&&(pin.key.includes('/photos/')||pin.key.startsWith('company-assets/objects/'))&&pin.size<=65536&&pin.type.startsWith('image/');
          if(small.length&&(!photo||smallBytes+pin.size>256*1024))break;
          used++;
          if(photo){
            small.push(await memberPage(env,pin));smallBytes+=pin.size;
            if(small.length===8)break;
            continue;
          }
          if(phase==='members'&&!storageOnly.test(pin.key)){
            if(pin.key==='company-assets/index.json'){
              s.indexCheck={pin:{key:pin.key,size:pin.size,etag:pin.etag,version:pin.version,type:pin.type},offset:0};
            }else if(jsonResource.test(pin.key)){
              s.resource={pin:{key:pin.key,size:pin.size,etag:pin.etag,version:pin.version,type:pin.type},offset:0};
            }else if(pin.size>rangeBytes&&(pin.key.includes('/photos/')||companyImage(pin))){
              const item=await admitPhoto(env.STATE_ARCHIVE,pin);
              s.member={pin:{key:pin.key,etag:pin.etag,version:pin.version,size:pin.size},item,offset:0};
            }else{
              const resume={offset:0};
              page=await memberPage(env,pin,resume);
              if(!page)s.resource={...resume,pin:{key:pin.key,size:pin.size,type:pin.type,version:pin.version,etag:pin.etag,customMetadata:attachmentMetadata(pin)}};
            }
            break;
          }
        }
        if(small.length)page={kind:'media-batch',items:small};
        if(listing)consumeDirectoryPage(s.scan,listing,used);
        if(!s.member&&!s.indexCheck&&!s.resource&&s.scan.done){
          if(phase==='inventory'){
            s.directory=s.scan.digest;s.objects=s.scan.count;s.phase='rows';
          }else{
            check(s.directory===s.scan.digest&&s.objects===s.scan.count,'OBS_SOURCE_CHANGED');
            if(phase==='members')Object.assign(s,{phase:'verify',table:0,after:null,raw:emptyHash,rows:0});
            else s.phase='finish';
          }
          s.scan=newScan();
        }
      }
    }else if(s.phase==='rows'||s.phase==='verify'){
      budget?.stage(s.phase==='rows'?'ROW':'VERIFY');
      const table=tableNames[s.table];
      const row=s.pending?await oneRow(env.DB,table,null,s.pending.id):await oneRow(env.DB,table,s.after);
      if(s.pending)check(row&&mac(key,json([table,row])).toString('hex')===s.pending.pin,'OBS_SOURCE_CHANGED');
      if(row){
        if(s.phase==='rows'&&!s.pending){
          // First admit the raw row. Only the encrypted cursor contains its
          // keyed version and primary key. Replay yields one immutable page
          // or a conflict, even before the final survey.
          s.pending={id:row.id,pin:mac(key,json([table,row])).toString('hex')};
        }else{
          let complete=true;
          if(s.phase==='rows'){
            try{
              graphStage=s.pending.recordSlice?(s.pending.recordSlice.bodies?'immutable-bodies':
                wrapperRef(row,table)?'wrapped-slot':'inline-slot'):'row';
              budget?.stage(s.pending.recordSlice?(s.pending.recordSlice.bodies?'BODIES':'SLOT'):'ROW');
              ({complete,page}=await rowPage(env.STATE_ARCHIVE,row,table,s.pending,budget?.rowGraphCalls()));
            }catch(error){
              const requested=permit.mode==='owner-session'&&request.headers.get('X-Observation-Inventory')==='manifest-names'&&
                error instanceof BackupError&&['OBS_SCOPE_RECORD_VALUES','OBS_SCOPE_LEGACY_SOURCES','OBS_SCOPE_ALLOCATIONS'].includes(error.message);
              if(!requested&&!(error instanceof RecordValuesRefusal))throw error;
              phase='authorization';
              await authorize(request,env,permit.owner);
              check(s.deadline>now(),'OBS_CONTINUATION');
              const diagnostic={error:error.message,phase:'rows'};
              if(error instanceof RecordValuesRefusal)diagnostic.classification=error.flags;
              if(requested){
                diagnostic.inventory=await inventoryRecordNames(env.DB,env.STATE_ARCHIVE,(name,g)=>allowed(name)||(g!=='allocations'&&historicalSlot(name)));
                await authorize(request,env,permit.owner);
                check(s.deadline>now(),'OBS_CONTINUATION');
              }
              return reply(diagnostic,409);
            }
          }
          if(complete){
            check(++s.rows<=50000,'OBS_ROW_LIMIT');
            s.raw=chain(s.raw,[table,row]);s.after=row.id;delete s.pending;
          }
        }
      }else{
        s.table++;s.after=null;
        if(s.table===tableNames.length){
          if(s.phase==='rows'){s.expected=s.raw;s.phase='members';}
          else{check(s.raw===s.expected,'OBS_SOURCE_CHANGED');s.phase='recheck';}
        }
      }
    }else{
      check(s.phase==='finish','OBS_CONTINUATION');
      receipt={protocol:'v150-observation/2',id:s.id,site:{project,origin:permit.origin},program:permit.program,scope,destination:permit.destination,
        sourceObjects:s.objects,assetIndexEntries:s.assetEntries||0,started:s.started,finished:new Date().toISOString(),pages:s.pages,coverage:s.coverage,cutCertified:false,
        archiveValidated:false,observation:'matching-row-and-object-surveys',unverified:['common-cut','in-flight-legacy-writers','browser-local-unsaved-data','destination-disk-landing']};
    }
    if(page){
      const serialized=json(page),n=Buffer.byteLength(serialized);
      s.bytes+=n;check(n<=responseLimit&&s.bytes<=1024*MiB,'OBS_PAGE_LIMIT');
      s.pages++;s.coverage=chain(s.coverage,sha(serialized));
    }
    phase='authorization';budget?.stage('AUTH');await auth(permit.owner);
    check(s.deadline>now(),'OBS_CONTINUATION');
    phase='delivery';
    const next=receipt?null:seal(key,s);
    check(!next||next.length<=6300,s.pending?.recordSlice?'OBS_GRAPH_CONTINUATION_BYTES':'OBS_DIRECTORY_LIMIT');
    if(recipient){
      const part={id:s.id,page,receipt:receipt||null};
      if(internal?.direct){
        const ordinal=receipt?s.pages:s.pages-1,present=!!(page||receipt);
        const normalized=receipt?{...part,receipt:{...receipt,finished:null}}:part;
        const frame=internal.mode==='file'&&present?await sealObservationFrame(recipient,ordinal,part):null;
        check(!frame||frame.length<=12*MiB,'DIRECT_CAPACITY');
        // Return the bounded component within the same invocation, avoiding a
        // second large JSON serialization/parse. Only directRequest emits bytes.
        return {id:s.id,ordinal,present,pin:mac(key,json([ordinal,normalized])).toString('base64url'),next,complete:!!receipt,frame};
      }
      const frame=page||receipt?await sealObservationFrame(recipient,receipt?s.pages:s.pages-1,part):null;
      return reply({id:s.id,frame,next,complete:!!receipt});
    }
    return reply({id:s.id,page,next,receipt:receipt||null});
  }catch(error){
    if(error instanceof DirectoryError){
      try{await authorize(request,env,env.PROCESS_IMPORT_OWNER_ID);}
      catch(denial){phase='authorization';error=denial;}
    }
    let graphDetails;
    if(error instanceof BackupError&&error.message==='OBS_GRAPH_READ_CALLS'&&error.readCounts&&graphStage){
      try{
        await authorize(request,env,env.PROCESS_IMPORT_OWNER_ID);
        check(graphDeadline>now(),'OBS_CONTINUATION');
        graphDetails={stage:graphStage,...error.readCounts};
      }
      catch(denial){phase='authorization';error=denial;}
    }
    const code=error?.message;
    const known=directBudgetCode(code)||code==='DIRECT_CAPACITY'||error instanceof DirectoryError||(error instanceof BackupError&&(graphErrors.has(code)||scopeErrors.has(code)))||(error instanceof BackupError&&/^BACKUP_[A-Z_]{1,60}$/.test(code))||/^OBS_(?:DISABLED|ORIGIN|APPROVAL|LOGIN|OWNER|IDENTITY_LAYOUT|CONTINUATION|DIRECTORY|UNKNOWN_OBJECT|MEMBER_LIMIT|DIRECTORY_LIMIT|GRAPH_LIMIT|SOURCE_CHANGED|SEAL_FAILED|STAGE_REFUSED|ROW_LIMIT|PAGE_LIMIT|RESOURCE|MODULE_SCOPE)$/.test(code);
    const directoryUnavailable=error instanceof DirectoryError&&
      (code.startsWith('OBS_DIR_LIST_API_')||code==='OBS_DIR_LIST_VERSION_HEAD_FAILED');
    return reply({error:known?code:'OBS_READ_FAILED',phase,...(graphDetails?{graph:graphDetails}:{})},code==='OBS_DISABLED'?404:code==='OBS_LOGIN'?401:
      ['OBS_OWNER','OBS_APPROVAL','OBS_ORIGIN'].includes(code)?403:!known||code==='OBS_SEAL_FAILED'||directoryUnavailable?503:409);
  }
}
