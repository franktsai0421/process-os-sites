// Read-only, stateless observation. Only a server-created continuation chooses
// a table, record or object. No request provides storage locators or SQL.
import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {identity,verifiedSession,responseHeaders,allowedKey} from './process-state';
import {decodeRecordValues} from './state-records';
import {backupOwner} from './site-backup-owner.mjs';
import {BackupError,check,columns,decode,sameKeys,sha,verifySchema} from './site-backup-format.mjs';
import {sourceGraph,planGraph} from './site-backup-source.mjs';
import {recordPath,storageOnly,portableJson} from './site-backup-graph.mjs';
import {isMediaKey,jsonResource,attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {observationApproval} from './site-backup-observation-approval.mjs';
import {observationPage} from './site-backup-observation-page.mjs';
import {photoStateModules} from './snapshot-photo-references.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const MiB=1024**2;
const rowLimit=MiB,memberLimit=4*MiB,responseLimit=8*MiB;
const tableNames=Object.keys(columns);
const scope='v150-portable-business-v2';
const headers={...responseHeaders,'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'};
const reply=(value,status=200)=>Response.json(value,{headers,status});
const emptyTables=()=>Object.fromEntries(tableNames.map(name=>[name,[]]));
const mac=(key,text)=>createHmac('sha256',key).update(text).digest();
const emptyHash=sha('');
const json=value=>JSON.stringify(value);
const chain=(previous,value)=>sha(json([previous,value]));
const now=()=>Date.now();

function admission(request,env,project){
  const approval=observationApproval(),program=env.PROCESS_PROGRAM_COMMIT;
  const permit=approval&&{...approval,program};
  const url=new URL(request.url);
  check(permit&&sameKeys(permit,['project','origin','program','owner','scope','destination','expires'])&&
    permit.project===project&&permit.origin===url.origin&&url.protocol==='https:'&&
    /^[0-9a-f]{40}$/.test(permit.program)&&!/^0+$/.test(permit.program)&&
    permit.scope===scope&&permit.owner===env.PROCESS_IMPORT_OWNER_ID&&typeof permit.owner==='string'&&
    typeof permit.destination==='string'&&/^private-offline-[a-z0-9-]{1,64}$/.test(permit.destination)&&
    Number.isSafeInteger(permit.expires)&&permit.expires>now()&&permit.expires<=now()+7*86400000&&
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
      check(recordPath.test(key)&&++gets<=8,'OBS_IDENTITY_LAYOUT');
      const obj=await env.STATE_ARCHIVE.get(key);
      if(!obj)return null;
      if(obj.size>128*1024){await obj.body.cancel();throw Error('OBS_IDENTITY_LAYOUT');}
      return {text:async()=>decode(await readBoundedBody(obj.body,128*1024))};
    }};
    ({values}=await decodeRecordValues(bounded,envelope,{keys:['platformUsers']}));
  }
  const actor=await identity(request,{values});
  check(backupOwner(actor,owner,values.platformUsers),'OBS_OWNER');
}

function seal(key,state){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  return Buffer.concat([iv,cipher.update(Buffer.from(json(state))),cipher.final(),cipher.getAuthTag()]).toString('base64url');
}
function unseal(key,token){
  try{
    check(/^[a-zA-Z0-9_-]{40,3500}$/.test(token),'OBS_CONTINUATION');
    const b=Buffer.from(token,'base64url'),cipher=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    cipher.setAuthTag(b.subarray(-16));
    const s=JSON.parse(Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]));
    check(s.deadline>now(),'OBS_CONTINUATION');return s;
  }catch{throw Error('OBS_CONTINUATION');}
}

async function directory(bucket,key){
  const pins=new Map();
  let cursor,digest=emptyHash,total=0,prior='';
  for(let i=0;i<4;i++){
    const page=await bucket.list({limit:128,cursor,include:['httpMetadata','customMetadata']});
    for(const obj of page.objects){
      check(obj.key>prior&&obj.key.length<=512&&obj.etag&&obj.version&&Number.isSafeInteger(obj.size)&&obj.size>=0,'OBS_DIRECTORY');
      const pin={key:obj.key,version:obj.version,etag:obj.etag,size:obj.size,type:obj.httpMetadata?.contentType?.split(';')[0]||'',customMetadata:obj.customMetadata||{}};
      check(storageOnly.test(obj.key)||jsonResource.test(obj.key)||isMediaKey(obj.key),'OBS_UNKNOWN_OBJECT');
      if(!storageOnly.test(obj.key)){
        total+=obj.size;check(total<=128*MiB&&obj.size<=memberLimit,'OBS_MEMBER_LIMIT');
      }
      digest=chain(digest,[obj.key,obj.version,obj.etag,obj.size,pin.type,Object.entries(pin.customMetadata).sort(([a],[b])=>a<b?-1:a>b?1:0)]);
      pins.set(obj.key,pin);prior=obj.key;
    }
    if(!page.truncated)return {pins,digest:mac(key,digest).toString('hex')};
    check(page.cursor&&page.cursor!==cursor,'OBS_DIRECTORY');cursor=page.cursor;
  }
  throw Error('OBS_DIRECTORY_LIMIT');
}

function reader(bucket,pins){
  let gets=0,bytes=0;
  return async key=>{
    const p=pins.get(key);check(p,'BACKUP_REFERENCE_MISSING');
    bytes+=p.size;check(++gets<=48&&p.size<=memberLimit&&bytes<=6*MiB,'OBS_GRAPH_LIMIT');
    const obj=await bucket.get(key,{onlyIf:{etagMatches:p.etag}});
    if(!obj?.body||obj.version!==p.version||obj.size!==p.size||obj.etag!==p.etag){
      await obj?.body?.cancel();throw Error('OBS_SOURCE_CHANGED');
    }
    const data=await readBoundedBody(obj.body,p.size);
    check(data.length===p.size,'OBS_SOURCE_CHANGED');return data;
  };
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

function graphPage(pins,read){
  const documents=new Map();let bytes=0;
  const graph=sourceGraph(pins,read,{portableStrings:true,inputSize:k=>pins.get(k)?.size||0,save(key,text){
    if(documents.has(key))return;
    bytes+=Buffer.byteLength(text);check(documents.size<96&&bytes<=4*MiB,'OBS_GRAPH_LIMIT');
    documents.set(key,text);
  }});
  return {graph,documents};
}

// Check portable state roots after graph redaction, including historical
// monoliths and both the inline authority and records-v1 reference maps.
function verifyModules(raw,documents,depth=0){
  check(depth<=4,'OBS_MODULE_SCOPE');
  const state=JSON.parse(raw);
  check(state&&typeof state==='object'&&!Array.isArray(state),'OBS_MODULE_SCOPE');
  function allowed(name){
    return name==='processAccessControl'||Object.hasOwn(photoStateModules,name)||
      (name.startsWith('processEditor:')?/^processEditor:[A-Za-z0-9_-]{1,64}$/.test(name):allowedKey(name));
  }
  for(const [name,value] of Object.entries(state)){
    if(name==='__processR2'){
      check(documents.has(value.key),'BACKUP_REFERENCE_MISSING');
      verifyModules(documents.get(value.key),documents,depth+1);
    }else if(name==='__processRecords'){
      for(const group of [value.values,value.legacySources||{},value.allocations||{}])
        check(Object.keys(group).every(allowed),'OBS_MODULE_SCOPE');
    }else check(allowed(name),'OBS_MODULE_SCOPE');
  }
}

async function memberPage(env,pins,read,key){
  if(jsonResource.test(key)){
    // Run the existing JSON-resource policy with all media/storage locators.
    // A relationship to an unsupported additional resource fails closed.
    const subset=new Map([...pins].filter(([k])=>k===key||!jsonResource.test(k)));
    const graph=await planGraph(emptyTables(),subset,read,{portableStrings:true});
    check(typeof graph.documents[key]==='string','OBS_RESOURCE');
    return {kind:'resource',documents:Object.entries(graph.documents)};
  }
  const p=pins.get(key),data=await read(key),tables=emptyTables();
  if(key.startsWith('web-feedback/')){
    const row=await oneRow(env.DB,'web_feedback_store',null,1);
    check(row,'BACKUP_ATTACHMENT_RELATION');tables.web_feedback_store.push(row);
  }
  if(key.startsWith('access-events/')){
    const row=await oneRow(env.DB,'access_event_exports',null,key.split('/').at(-1).slice(0,-4));
    check(row,'BACKUP_REPORT_RELATION');tables.access_event_exports.push(row);
  }
  const {graph}=graphPage(pins,read);
  const item={key,type:p.type,size:p.size,customMetadata:attachmentMetadata(p)};
  item.sha256=await verifyAttachment(item,data,{feedback:tables.web_feedback_store.length?JSON.parse(tables.web_feedback_store[0].payload):{},
    events:tables.access_event_exports,tables,keys:new Set(pins.keys()),visit:graph.visit,
    checkOriginalJson:(raw,value)=>check(portableJson(raw,value)===raw,'BACKUP_UNSAFE_ATTACHMENT')});
  return {kind:'media',item,body:Buffer.from(data).toString('base64')};
}

export async function handleObservation(request,env,project){
  let phase='admission';
  try{
    const permit=admission(request,env,project);
    if(request.body){
      const body=request.body.getReader();
      try{const part=await body.read();if(!part.done){await body.cancel();throw Error('OBS_ORIGIN');}}
      finally{body.releaseLock();}
    }
    phase='authorization';await authorize(request,env,permit.owner);
    if(request.method==='GET'){
      const nonce=randomBytes(18).toString('base64');
      return new Response(observationPage(permit.destination,nonce),{headers:{...headers,'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
    }
    const key=mac(env.PROCESS_SESSION_SECRET,json(['v150-observation/1',permit,sha(request.headers.get('Cookie')||'')]));
    const token=request.headers.get('X-Observation-Continuation');
    phase='continuation';
    const s=token===null?{id:randomBytes(16).toString('hex'),started:new Date().toISOString(),deadline:Math.min(permit.expires,now()+3600000),
      phase:'rows',table:0,after:null,index:0,rows:0,raw:emptyHash,pages:0,bytes:0,coverage:emptyHash}:unseal(key,token);
    phase='directory';
    if(!token||s.phase==='finish')await verifySchema(env.DB);
    const {pins,digest}=await directory(env.STATE_ARCHIVE,key);
    if(token)check(digest===s.directory,'OBS_SOURCE_CHANGED');else s.directory=digest;
    const read=reader(env.STATE_ARCHIVE,pins);
    let page=null,receipt;
    phase=s.phase;
    if(s.phase==='rows'||s.phase==='verify'){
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
          check(++s.rows<=1200,'OBS_ROW_LIMIT');
          s.raw=chain(s.raw,[table,row]);s.after=row.id;delete s.pending;
          if(s.phase==='rows'){
            const {graph,documents}=graphPage(pins,read);
            const clean=await graph.visit(row,'',table,2);
            if(table==='shared_state'||table==='state_backups')verifyModules(clean.values,documents);
            page={kind:'row',table,row:clean,documents:[...documents]};
          }
        }
      }else{
        s.table++;s.after=null;
        if(s.table===tableNames.length){
          if(s.phase==='rows'){s.expected=s.raw;s.phase='members';}
          else{check(s.raw===s.expected,'OBS_SOURCE_CHANGED');s.phase='finish';}
        }
      }
    }else if(s.phase==='members'){
      const keys=[...pins.keys()].filter(k=>!storageOnly.test(k));
      if(s.index<keys.length)page=await memberPage(env,pins,read,keys[s.index++]);
      else{Object.assign(s,{phase:'verify',table:0,after:null,raw:emptyHash,rows:0});}
    }else{
      check(s.phase==='finish','OBS_CONTINUATION');
      receipt={protocol:'v150-observation/1',id:s.id,site:{project,origin:permit.origin},program:permit.program,scope,destination:permit.destination,
        started:s.started,finished:new Date().toISOString(),pages:s.pages,coverage:s.coverage,cutCertified:false,
        archiveValidated:false,observation:'matching-row-and-object-surveys',unverified:['common-cut','in-flight-legacy-writers','browser-local-unsaved-data','destination-disk-landing']};
    }
    if(page){
      const serialized=json(page),n=Buffer.byteLength(serialized);
      s.bytes+=n;check(n<=responseLimit&&s.bytes<=192*MiB,'OBS_PAGE_LIMIT');
      s.pages++;s.coverage=chain(s.coverage,sha(serialized));
    }
    phase='authorization';await authorize(request,env,permit.owner);
    check(s.deadline>now(),'OBS_CONTINUATION');
    phase='delivery';return reply({id:s.id,page,next:receipt?null:seal(key,s),receipt:receipt||null});
  }catch(error){
    const code=error?.message;
    const known=(error instanceof BackupError&&/^BACKUP_[A-Z_]{1,60}$/.test(code))||/^OBS_(?:DISABLED|ORIGIN|APPROVAL|LOGIN|OWNER|IDENTITY_LAYOUT|CONTINUATION|DIRECTORY|UNKNOWN_OBJECT|MEMBER_LIMIT|DIRECTORY_LIMIT|GRAPH_LIMIT|SOURCE_CHANGED|ROW_LIMIT|PAGE_LIMIT|RESOURCE|MODULE_SCOPE)$/.test(code);
    return reply({error:known?code:'OBS_READ_FAILED',phase},code==='OBS_DISABLED'?404:code==='OBS_LOGIN'?401:
      ['OBS_OWNER','OBS_APPROVAL','OBS_ORIGIN'].includes(code)?403:!known?503:409);
  }
}
