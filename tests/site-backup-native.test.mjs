// All HTTP calls run in workerd against two disposable D1/R2 pairs. The
// production route modules are bundled verbatim with independent synthetic Site IDs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {columns,inspectBackupSchema,limits,openArchive} from '../lib/site-backup-format.mjs';
import {createExportTrace} from '../lib/site-backup-trace.mjs';
import {exportProbe} from './site-backup-export-probe.mjs';
import {portableJson} from '../lib/site-backup-graph.mjs';
import {denyLocalWorkerOutbound} from '../lib/local-worker-outbound.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const hostedLedgerSql='CREATE TABLE "__appgarden_migrations"(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)';
const secret=()=>randomBytes(32).toString('hex');
const program='7'.repeat(40);
const routeFiles=['site-backup','process-bootstrap','snapshots','user-access','platform-login','setup/owner','routine-equipment/photo','piece-calibration/photo','mold-inspection/photo','tooling/photo','access-events','web-feedback','shared-state','release-state','routine-equipment','iqc','ipqc-ab','ipqc-c','quality-equipment-replacement','state-media'];
function pausePhotoBody(){
  // Yield only after the production reader returns bytes to an authorized
  // equipment upload. Workerd still performs the real D1 reads and R2 put.
  return {name:'pause-isolated-photo-body',setup(b){
    b.onResolve({filter:/^@\/lib\/photo-upload\.mjs$/},args=>args.importer.split(path.sep).join('/').endsWith('/routine-equipment/photo/route.ts')?{path:'photo-body',namespace:'isolated-pause'}:undefined);
    b.onLoad({filter:/.*/,namespace:'isolated-pause'},()=>({loader:'js',resolveDir:process.cwd(),contents:
      'import {env} from "cloudflare:workers";import {readPhotoUpload as read} from "./lib/photo-upload.mjs";'+
      'export {photoUploadFailure} from "./lib/photo-upload.mjs";'+
      'export async function readPhotoUpload(...args){const bytes=await read(...args);await env.TEST_PAUSE.fetch("https://barrier.invalid");return bytes;}'}));
  }};
}
async function isolated(t,name,bindings={},pause,probe=false,cut=false,peers=null){
  const project='appgprj_synthetic_'+name,origin='https://'+name+'.synthetic.invalid';
  const activeRoutes=[...routeFiles,...(peers?.routeFiles||[])];
  const imports=activeRoutes.map((r,i)=>'import * as r'+i+' from "./app/api/'+r+'/route.ts";').join('\n');
  const cutPlugin={name:'isolated-equipment-version-store',setup(b){
    b.onResolve({filter:/^\.\/site-backup-feedback-write\.mjs$/},args=>args.importer.endsWith('/lib/web-feedback.ts')?{path:'coordinated-feedback',namespace:'isolated-feedback'}:undefined);
    b.onLoad({filter:/.*/,namespace:'isolated-feedback'},()=>({loader:'js',resolveDir:process.cwd(),contents:'export {coordinatedFeedback as writeFeedback} from "./tests/site-backup-cut-worker.mjs";'}));
    b.onResolve({filter:/^\.\/access-event-update\.mjs$/},args=>args.importer.endsWith('/lib/access-events.ts')?{path:'coordinated-audit',namespace:'isolated-audit'}:undefined);
    b.onLoad({filter:/.*/,namespace:'isolated-audit'},()=>({loader:'js',resolveDir:process.cwd(),contents:'export {coordinatedEventUpdate as writeAccessEventUpdate} from "./tests/site-backup-cut-worker.mjs";'}));
    if(peers?.moldFixture){
      // Exercise the original mold feature policy with its checked-in project
      // fixture inside workerd. The backup handler still has its synthetic ID.
      b.onResolve({filter:/hosting\.json$/},args=>args.importer.endsWith('/lib/mold-inspection-access.ts')?{path:'mold',namespace:'isolated-mold'}:undefined);
      b.onLoad({filter:/.*/,namespace:'isolated-mold'},async()=>({loader:'json',contents:await fs.readFile('.openai/hosting.json','utf8')}));
    }
    if(peers?.resetFixture){
      // Use the checked-in authority configuration exactly as compiled for the application.
      b.onResolve({filter:/hosting\.json$/},args=>args.importer.endsWith('/lib/routine-reset-authority.ts')?{path:'reset',namespace:'fixture-reset-config'}:undefined);
      b.onLoad({filter:/.*/,namespace:'fixture-reset-config'},async()=>({loader:'json',contents:await fs.readFile('.openai/hosting.json','utf8')}));
    }
    if(peers?.rowProbe&&peers.projectWrites!==false){
      b.onResolve({filter:/^@\/lib\/calibration-reset-write\.mjs$/},()=>({path:'reset',namespace:'isolated-reset-write'}));
      b.onLoad({filter:/.*/,namespace:'isolated-reset-write'},()=>({loader:'js',resolveDir:process.cwd(),contents:'export {coordinatedCalibrationReset as calibrationResetWrite} from "./tests/site-backup-cut-worker.mjs"; export {coordinatedResetSource as calibrationResetSource} from "./tests/site-backup-cut-worker.mjs";'}));
      b.onResolve({filter:/^@\/lib\/release-replace\.mjs$/},()=>({path:'release',namespace:'isolated-release'}));
      b.onLoad({filter:/.*/,namespace:'isolated-release'},()=>({loader:'js',resolveDir:process.cwd(),contents:'export {coordinatedReplacement as replaceReleaseState,coordinatedHandoff as writeLocalHandoff} from "./tests/site-backup-cut-worker.mjs";'}));
      b.onResolve({filter:/^cloudflare:workers$/},args=>/(?:lib\/state-media\.ts|app\/api\/state-media\/route\.ts)$/.test(args.importer)?{path:'delivery',namespace:'isolated-media'}:undefined);
      b.onLoad({filter:/.*/,namespace:'isolated-media'},()=>({loader:'js',resolveDir:process.cwd(),contents:'import {env as original} from "cloudflare:workers";import {generationMedia} from "./tests/site-backup-cut-worker.mjs";export const env=new Proxy(original,{get(t,k){return k==="STATE_ARCHIVE"?generationMedia():t[k]}});'}));
      b.onResolve({filter:/^cloudflare:workers$/},args=>/(?:lib\/(?:versioned-shared-workflow|process-state|routine-reset-authority)\.ts|app\/api\/(?:[a-z-]+\/workflow|shared-state|routine-equipment|iqc|ipqc-ab|ipqc-c|quality-equipment-replacement|user-access|routine-fqc|routine-iqc|routine-plan-intent|routine-start-retirement|routine-fqc\/page|piece-calibration|mold-inspection|routine-reset|routine-reset-enrollment)\/route\.ts)$/.test(args.importer)?{path:'writer-db',namespace:'isolated-writers'}:undefined);
      b.onLoad({filter:/.*/,namespace:'isolated-writers'},()=>({loader:'js',resolveDir:process.cwd(),contents:'import {env as base} from "cloudflare:workers";import {projectedDatabase} from "./tests/site-backup-cut-worker.mjs";export const env=new Proxy(base,{get(t,k){return k==="DB"?projectedDatabase(t.DB):t[k]}});'}));
    }
    b.onResolve({filter:/^cloudflare:workers$/},args=>args.importer.endsWith('/canonical-assets/route.ts')?{path:'canonical',namespace:'isolated-canonical'}:undefined);
    b.onLoad({filter:/.*/,namespace:'isolated-canonical'},()=>({loader:'js',resolveDir:process.cwd(),contents:'import {env as base} from "cloudflare:workers";import {canonicalStore} from "./tests/site-backup-cut-worker.mjs";export const env=new Proxy(base,{get(t,k){return k==="STATE_ARCHIVE"?canonicalStore:t[k]}});'}));
    if(peers?.calibrationPhotos){
      b.onResolve({filter:/^cloudflare:workers$/},args=>args.importer.endsWith('/piece-calibration/photo/route.ts')?{path:'photo',namespace:'isolated-cut'}:undefined);
    }
    b.onResolve({filter:/^synthetic:legacy-photo$/},()=>({path:'legacy-photo',namespace:'synthetic-legacy-photo'}));
    b.onLoad({filter:/.*/,namespace:'synthetic-legacy-photo'},async()=>({loader:'ts',resolveDir:process.cwd(),contents:await fs.readFile('app/api/routine-equipment/photo/route.ts','utf8')}));
    b.onResolve({filter:/^cloudflare:workers$/},args=>args.importer.split(path.sep).join('/').endsWith('/routine-equipment/photo/route.ts')?{path:'equipment-env',namespace:'isolated-cut'}:undefined);
    b.onLoad({filter:/.*/,namespace:'isolated-cut'},()=>({loader:'js',resolveDir:process.cwd(),contents:
      'import {env as base} from "cloudflare:workers";import {equipmentStore} from "./tests/site-backup-cut-worker.mjs";export const env=new Proxy(base,{get(target,key){return key==="STATE_ARCHIVE"?equipmentStore:target[key]}});'}));
  }};
  let cutAssets='';
  if(cut){
    for(const [name,type] of [['site-backup.mjs','text/javascript'],['site-backup-ready.mjs','text/javascript'],['site-backup-sha256.mjs','text/javascript'],['site-backup.css','text/css']]){
      const raw=await fs.readFile('public/process/'+name,'utf8');
      cutAssets+='if(p==="/process/'+name+'")return new Response('+JSON.stringify(raw)+',{headers:{"Content-Type":"'+type+'"}});';
    }
  }
  const reference='import {dispatchBackup} from "./lib/site-backup-handler.mjs";import {createSiteExport} from "./lib/site-backup-source.mjs";import {observe} from "./tests/site-backup-export-probe.mjs";'+
    'const reference=(req,env,project)=>dispatchBackup(req,env,project,createSiteExport);';
  const entry=reference+imports+(cut?'import {exercise,readyRoute,stageFixturePart} from "./tests/site-backup-cut-worker.mjs";import {PUT as legacyPhoto} from "synthetic:legacy-photo";':'')+'\nimport {GET as companyAsset} from "./app/process/iqc-media/[...asset]/route.ts";\nimport {proxy} from "./proxy.ts";\nimport {problemZip} from "./lib/problem-export.ts";\nimport {encodeChunkedValues,decodeChunkedValues} from "./lib/state-chunks.ts";import {encodeRecordValues,decodeRecordValues} from "./lib/state-records.ts";'+
    'const routes={'+activeRoutes.map((r,i)=>JSON.stringify('/api/'+r)+':r'+i).join(',')+'};'+
    'export default {async fetch(req,env){const p=new URL(req.url).pathname;'+
    'if(p==="/synthetic/reference-export")return '+(probe?'observe(reference,':'reference(')+'new Request(new URL("/api/site-backup?action=export",req.url),req),env,'+JSON.stringify(project)+');'+
    cutAssets+(cut?'if(p==="/synthetic/legacy-photo")return legacyPhoto(req);if(p==="/synthetic/cut")return exercise(req);if(p==="/synthetic/stage")return stageFixturePart(req);if(p==="/api/site-backup"&&["status","ready","download-part"].includes(new URL(req.url).searchParams.get("action")))return readyRoute(req,r0.GET);':'')+
    (probe?'if(p==="/synthetic/metrics")return Response.json(globalThis.backupProbe);':'')+
    'if(p==="/synthetic/report")return new Response((await problemZip(await req.json(),"access",new Set(),()=>{throw Error("unexpected image")})).bytes);'+
    'if(p==="/synthetic/decode-state"){const e=await req.json();return Response.json((e.__processRecords?await decodeRecordValues(env.STATE_ARCHIVE,e):await decodeChunkedValues(env.STATE_ARCHIVE,e)).values);}'+
    'if(p==="/synthetic/chunked")return new Response(await encodeChunkedValues(env.STATE_ARCHIVE,await req.json()));'+
    'if(p==="/synthetic/encode")return new Response(await encodeRecordValues(env.STATE_ARCHIVE,await req.json()));'+
    'const refused=await proxy(req);if(refused)return refused;if(p.startsWith("/process/iqc-media/")&&req.method==="GET")return companyAsset(req);return routes[p]?.[req.method]?.(req)??new Response(null,{status:404});}}';
  const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',target:'es2022',external:['cloudflare:workers','node:*'],write:false,logLevel:'silent',
    plugins:[{name:'synthetic-site-id',setup(b){b.onLoad({filter:/[\\/]\.openai[\\/]hosting\.json$/},()=>({loader:'json',contents:JSON.stringify({project_id:project,d1:'DB',r2:'STATE_ARCHIVE'})}));}},...(pause?[pausePhotoBody()]:[]),...(probe?[exportProbe]:[]),...(cut?[cutPlugin]:[])]});
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'site-backup-worker-'));
  const values={PROCESS_SESSION_SECRET:secret(),PROCESS_IMPORT_OWNER_ID:'frank',PROCESS_PROGRAM_COMMIT:program,
    PROCESS_SESSION_REVOCATION_ENABLED:'1',PROCESS_RELEASE_DISABLED:'true',DEMO_LOGIN_ENABLED:'false',PIECE_CALIBRATION_ENABLED:'1',...(cut?{CUT_PROJECT:project}:{}),...bindings};
  let rangeObserver=null;
  const probes=cut?{...(peers?.rowProbe?{ROW_PROBE:peers.rowProbe}:{}),PACK_ACTIVITY:async req=>{await rangeObserver?.(await req.json());return new Response(null,{status:204});}}:{};
  const options={host:'127.0.0.1',port:0,cf:false,modules:true,script:result.outputFiles[0].text,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],log:new Log(LogLevel.NONE),defaultPersistRoot:dir,
    d1Databases:{DB:name},r2Buckets:{STATE_ARCHIVE:name,...(cut?{PRIVATE_VERSIONS:name+'-private'}:{})},d1Persist:path.join(dir,'d1'),r2Persist:path.join(dir,'r2'),cachePersist:false,bindings:values,outboundService:denyLocalWorkerOutbound,
    serviceBindings:{...probes,...(pause?{TEST_PAUSE:pause}:{})}};
  let runtimeOptions=()=>({...options,bindings:values});
  if(peers){
    const {host,port,cf,log,defaultPersistRoot,d1Persist,r2Persist,cachePersist,...primary}=options;
    const base={modules:true,compatibilityDate:primary.compatibilityDate,compatibilityFlags:primary.compatibilityFlags,
      d1Databases:primary.d1Databases,outboundService:denyLocalWorkerOutbound};
    const scripts=await Promise.all([
      build({stdin:{contents:'import {PUT,GET} from "./app/api/routine-equipment/photo/route.ts";export default {fetch(req){return req.method==="PUT"?PUT(req):GET(req);}}',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',external:['cloudflare:workers','node:*'],write:false,plugins:peers.oldBarrier?[pausePhotoBody()]:[]}),
      build({stdin:{contents:'import {exercise} from "./tests/site-backup-cut-worker.mjs";export default {async fetch(req){if(req.method!=="POST"||new URL(req.url).pathname!=="/synthetic/cut")return new Response(null,{status:404});const a=await req.clone().json();return a.action==="pack-advance"?exercise(req):new Response(null,{status:403});}}',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',external:['cloudflare:workers','node:*'],write:false})
    ]);
    let generationWorkers=[];
    if(peers.oldBarrier){
      const compile=(contents,plugins=[])=>build({stdin:{contents,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',external:['cloudflare:workers','node:*'],write:false,plugins});
      const [reader,generation]=await Promise.all([
        compile('export {default} from "./tests/site-backup-legacy-reader.mjs";'),
        compile('import {PUT,GET} from "./app/api/routine-equipment/photo/route.ts";import {exercise} from "./tests/site-backup-cut-worker.mjs";export default {fetch(req,env){const p=new URL(req.url).pathname;if(p==="/synthetic/old-write")return env.LEGACY_READER.fetch("https://reader.invalid",{method:"PUT"});if(p==="/synthetic/cut")return exercise(req);if(p==="/api/routine-equipment/photo")return req.method==="PUT"?PUT(req):GET(req);return new Response(null,{status:404});}}',[cutPlugin])
      ]);
      generationWorkers=[
        {name:'reader',modules:true,script:reader.outputFiles[0].text,compatibilityDate:primary.compatibilityDate,compatibilityFlags:primary.compatibilityFlags,r2Buckets:{SOURCE:name},outboundService:denyLocalWorkerOutbound},
        {...base,name:'next',routes:[name+'-next.synthetic.invalid/*'],bindings:values,serviceBindings:{LEGACY_READER:'reader'},
          script:generation.outputFiles[0].text,r2Buckets:{PRIVATE_VERSIONS:name+'-private'}}
      ];
    }
    runtimeOptions=()=>({host,port,cf,log,defaultPersistRoot,d1Persist,r2Persist,cachePersist,workers:[
      {...primary,name:'interactive',bindings:values},
      {...base,name:'old',routes:[name+'-old.synthetic.invalid/*'],bindings:values,script:scripts[0].outputFiles[0].text,r2Buckets:{STATE_ARCHIVE:name},
        ...(peers.oldBarrier?{serviceBindings:{TEST_PAUSE:peers.oldBarrier}}:{})},
      {...base,name:'packing',routes:[name+'-packing.synthetic.invalid/*'],bindings:values,script:scripts[1].outputFiles[0].text,r2Buckets:primary.r2Buckets},...generationWorkers
    ]});
  }
  const mf=new Miniflare(runtimeOptions());t.after(async()=>{await mf.dispose();await fs.rm(dir,{recursive:true,force:true});});
  const mainName=peers?'interactive':undefined;
  await mf.ready;let db=await mf.getD1Database('DB',mainName),bucket=await mf.getR2Bucket('STATE_ARCHIVE',mainName),privateVersions=cut?await mf.getR2Bucket('PRIVATE_VERSIONS',mainName):null;
  for(const f of (await fs.readdir('drizzle-sites-fresh')).filter(s=>s.endsWith('.sql')).sort()){
    for(const sql of (await fs.readFile('drizzle-sites-fresh/'+f,'utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
  }
  async function send(route,{method='GET',cookie='',body,headers={},worker,localHandoff=false,moldFixture=false,resetFixture=false}={}){
    if(localHandoff&&route!=='/api/tooling/local-handoff')throw Error('Unexpected local fixture route');
    if(moldFixture&&(!peers?.moldFixture||route.split('?')[0]!=='/api/mold-inspection'))throw Error('Unexpected mold fixture route');
    if(resetFixture&&(!peers?.resetFixture||!['/api/routine-reset','/api/routine-reset-enrollment'].includes(route.split('?')[0])))throw Error('Unexpected authority fixture route');
    const destination=resetFixture?peers.resetFixture:moldFixture?peers.moldFixture:localHandoff?'http://localhost':worker?'https://'+name+'-'+worker+'.synthetic.invalid':origin;
    const outgoing=new Headers({Cookie:cookie,...(method==='GET'?{}:{Origin:destination,'Content-Type':'application/json'})});
    for(const [key,value] of Object.entries(headers))outgoing.set(key,value);
    const init={method,duplex:'half',redirect:'manual',headers:Object.fromEntries(outgoing),...(body===undefined?{}:{body:typeof body==='string'||Buffer.isBuffer(body)||body?.pipe?body:JSON.stringify(body)})};
    return mf.dispatchFetch(destination+route,init);
  }
  const login=(id,password)=>send('/api/platform-login',{method:'POST',body:{id,password}});
  async function cookie(id,password){const r=await login(id,password);await ok(r);return r.headers.get('Set-Cookie').split(';')[0];}
  const config=async patch=>{Object.assign(values,patch);await mf.setOptions(runtimeOptions());await mf.ready;db=await mf.getD1Database('DB',mainName);bucket=await mf.getR2Bucket('STATE_ARCHIVE',mainName);if(cut)privateVersions=await mf.getR2Bucket('PRIVATE_VERSIONS',mainName);};
  return {...(cut?{onRange:fn=>{rangeObserver=fn;},localUrl:(await mf.ready).origin}:{}),get privateVersions(){return privateVersions;},get db(){return db;},get bucket(){return bucket;},origin,project,send,login,cookie,config,values};
}
async function ok(r){if(r.status!==200){const e=await r.json().catch(()=>({}));assert.fail('Unexpected HTTP '+r.status+' '+(e.error||''));}return r;}
async function refused(r,status,code){assert.equal(r.status,status);if(code)assert.equal((await r.json()).error,code);}
const api='/api/site-backup?action=';
const jpeg=Buffer.from([255,216,255,224,0,16,74,70,73,70,0,255,217]);
const photo=(id,more={})=>({id,rows:[{id:'piece',photos:[id],...more}],status:'approved',kind:'initial'});
async function seed(source){
  const password=secret(),docId=hash(jpeg),oldImage=Buffer.concat([jpeg,Buffer.from('old')]),oldId=hash(oldImage);
  const users=[{id:'frank',name:'Origin Owner',role:'admin',password,authEpoch:7},{id:'manager',name:'Frank',role:'admin',password},{id:'employee',name:'Employee',role:'staff',password,accessOverrides:{'equipment.view':true,'equipment.edit':true,'users.view':false}},{id:'inactive',name:'Inactive',role:'staff',enabled:false,password}];
  const values={platformUsers:JSON.stringify(users),processRoleTemplateOverrides:'{}',processCustomRoles:'[]',processAccessControl:JSON.stringify({schemaVersion:2,primaryAdminId:'frank',audit:[{actor:{id:'employee'},before:{passwordHash:password,serviceAccountKey:'synthetic-excluded',oldPassword:'synthetic-excluded'}}]}),
    pieceCalibrationLedger:JSON.stringify({plans:[],retired:[],docs:[photo(docId,{equipmentReference:{photoId:docId}})],audit:[]}),
    moldInspectionLedger:JSON.stringify({plans:[],retired:[],docs:[photo(docId,{referencePhotoId:docId})],audit:[]}),
    publishedProcess:JSON.stringify({history:[{actor:{id:'inactive'},snapshot:{report:'synthetic historic report'}}],workflow:{working:{id:'work'},saved:{id:'saved'},cases:[{id:'pending',status:'pending',actor:{id:'employee'}}]}})};
  for(const prefix of ['piece-calibration','mold-inspection','routine-equipment','tooling'])await source.bucket.put(prefix+'/photos/'+docId,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  await source.bucket.put('mold-inspection/photos/'+oldId,oldImage,{httpMetadata:{contentType:'image/jpeg'}});
  const retiredImage=Buffer.concat([jpeg,Buffer.from('retired')]),retiredId=hash(retiredImage),retiredKey='piece-calibration/photos/'+retiredId;
  const checkpoint=JSON.stringify({schema:1,delta:{docs:[[0,{rows:[{photos:[retiredId]}]}]],retired:[]},support:[],media:[{key:retiredKey,mime:'image/jpeg',size:retiredImage.length}]});
  const checkpointKey='piece-calibration/recovery/v1/'+hash(checkpoint)+'.json';
  await source.bucket.put(checkpointKey,checkpoint,{httpMetadata:{contentType:'application/json'}});
  await source.bucket.put('piece-calibration/recovery/v1/media/'+retiredKey,retiredImage,{httpMetadata:{contentType:'image/jpeg'}});
  const ledger=JSON.parse(values.pieceCalibrationLedger);ledger.audit.push({checkpoint:hash(checkpoint)});values.pieceCalibrationLedger=JSON.stringify(ledger);
  const history={...values,moldInspectionLedger:JSON.stringify({docs:[photo(oldId,{referencePhotoId:docId})]})};
  const encode=async v=>(await ok(await source.send('/synthetic/encode',{method:'POST',body:v}))).text();
  const stored=await encode(values),old=await encode(history);
  await source.db.prepare('INSERT INTO shared_state VALUES(1,7,?,?)').bind(stored,'2026-01-02').run();
  await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind('historical-row',5,old,'synthetic','employee','2026-01-01').run();
  const oldText=JSON.stringify(history),key='snapshots/'+hash(oldText)+'.json';
  await source.bucket.put(key,oldText,{httpMetadata:{contentType:'application/json'}});
  const monolith=JSON.stringify({__processR2:{key,sha256:hash(oldText)},platformUsers:history.platformUsers});
  const chunked=await (await ok(await source.send('/synthetic/chunked',{method:'POST',body:history}))).text();
  for(const [layout,snapshot] of [['chunked',chunked],['monolith',monolith],['inline',oldText]]){
    await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind('older-'+layout,3,snapshot,'synthetic','employee','2025-12-31').run();
  }
  const eventId='event-'+randomUUID(),reportId='AE-'+randomUUID(),now=new Date().toISOString();
  const report=Buffer.from(await (await ok(await source.send('/synthetic/report',{method:'POST',body:[{id:eventId,version:1,data:{id:eventId,actor:'employee'},images:[]}]}))).arrayBuffer());
  await source.db.prepare('INSERT INTO access_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(eventId,'employee','equipment',randomUUID(),'edit',1,now,now,'unknown',null,'open',1,'[]','[]','[]').run();
  await source.db.prepare('INSERT INTO access_event_exports VALUES (?,?,?,?,?,?,?,?,?,?)').bind(reportId,'employee',randomUUID(),hash(report),now,'["equipment"]',JSON.stringify([eventId]),1,report.length,hash(report)).run();
  await source.bucket.put('access-events/v1/exports/'+reportId+'.zip',report,{httpMetadata:{contentType:'application/zip'}});
  return {password,docId,oldId,oldImage,values,reportId,checkpointKey};
}
// Build immutable historical process documents with stable actors, per-piece
// inspection evidence and a nested record reference. The redacted leaf hashes
// are computed independently of the exporter.
async function addLargeHistory(source,sample,count=18){
  const expected=new Map();
  async function store(prefix,value){
    const text=JSON.stringify(value),digest=hash(text),key=prefix+'/'+digest+'.json';
    await source.bucket.put(key,text,{httpMetadata:{contentType:'application/json'}});
    return {key,sha256:digest};
  }
  for(let i=0;i<count;i++){
    const id='bulk-'+String(i).padStart(2,'0');
    const leaf={id,actor:'employee',status:'approved',rows:Array.from({length:160},(_,n)=>({
      piece:id+'-'+n,observations:'合成的歷史檢驗紀錄。'.repeat(230),photos:[sample.oldId],referencePhotoId:sample.docId}))};
    const clean=JSON.stringify(leaf),ref=await store('state-records/v1',{...leaf,password:'fixture-private-frame-value'});
    const wrapper={moldInspectionLedger:JSON.stringify({docs:[{__immutableBody:ref}]})};
    const root=await store('snapshots',wrapper);
    await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind(id,i,JSON.stringify({__processR2:root}),'synthetic','employee','2025-12-01').run();
    expected.set(id,hash(clean));
  }
  return expected;
}

function unpackForTest(data){
  const prefixSize='PROCESS-OS-BACKUP/2\n00000000\n'.length;
  const size=Number(data.subarray(prefixSize-9,prefixSize-1).toString()),manifest=JSON.parse(data.subarray(prefixSize,prefixSize+size));
  let at=prefixSize+size;
  const take=item=>{const part=data.subarray(at,at+item.size);at+=item.size;return part;};
  return {manifest,media:manifest.media.map(take),frames:manifest.frames.map(take),size};
}
function assembleForTest(m,parts,version=2){
  const h=Buffer.from(JSON.stringify(m));
  return Buffer.concat([Buffer.from('PROCESS-OS-BACKUP/'+version+'\n'+String(h.length).padStart(8,'0')+'\n'),h,...parts,Buffer.from('\nPROCESS-OS-BACKUP-COMPLETE/'+version+'\n')]);
}
async function restoreFromBrowser(dst,cookie,data){
  const {chromium}=await import('playwright');
  const programPath=process.env.CHROMIUM_PATH;
  const browser=await chromium.launch({headless:true,...(programPath?{executablePath:programPath}:{}),args:['--disable-background-networking']});
  try{
    const context=await browser.newContext({serviceWorkers:'block'});
    const split=cookie.indexOf('=');
    await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:dst.origin,secure:true,httpOnly:true}]);
    // Route the synthetic HTTPS origins to their real Worker in-process.
    let activationResult;
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==dst.origin)return route.abort();
      if(['/process/site-backup.css','/process/site-backup.mjs'].includes(url.pathname)){
        return route.fulfill({body:await fs.readFile('public'+url.pathname),contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript'});
      }
      const headers=await request.allHeaders(),response=await dst.send(url.pathname+url.search,{method:request.method(),cookie:headers.cookie,headers,body:request.postDataBuffer()??undefined});
      const body=Buffer.from(await response.arrayBuffer());
      if(url.searchParams.get('action')==='restore'&&response.ok)activationResult=JSON.parse(body);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body});
    });
    const page=await context.newPage();page.setDefaultTimeout(7000);const failures=[];page.on('pageerror',e=>failures.push(e.message));page.on('response',async r=>{if(!r.ok())failures.push([r.status(),(await r.json().catch(()=>({}))).error]);});await page.goto(dst.origin+api+'page');
    assert.equal(await page.locator('input[type=radio]:checked').count(),0);
    await page.locator('input[value=fresh]').check();
    await page.locator('input[type=file]').setInputFiles({name:'fixture.backup',mimeType:'application/octet-stream',buffer:data});
    await page.locator('.sb-card').last().locator('button.sb-primary').click();
    const dialog=page.locator('dialog[open]'),confirm=dialog.locator('button.sb-primary');
    await dialog.waitFor().catch(async()=>{throw Error('Fresh preview dialog missing '+JSON.stringify([failures,await page.locator('.sb-message').allTextContents()]));});assert(await confirm.isDisabled());
    await dialog.locator('input[type=text]').fill(dst.origin);assert(await confirm.isDisabled());
    await dialog.locator('input[type=checkbox]').check();
    const result=page.waitForResponse(response=>response.url().endsWith('action=restore'));
    await confirm.click();const response=await result;assert.equal(response.status(),200);
    await page.getByText('隔離站點已完成還原。',{exact:true}).waitFor();
    return activationResult;
  }finally{await browser.close();}
}
await test('owner desktop file round trip through independent workerd D1/R2, current staff login and real permitted/forbidden requests',async t=>{
  const src=await isolated(t,'source'),sample=await seed(src),owner=await src.cookie('frank',sample.password),manager=await src.cookie('manager',sample.password);
  const direct='/api/process-bootstrap?system=process&view=data&dataTab=site-backup';
  const boot=await (await ok(await src.send(direct,{cookie:owner}))).json();
  assert.equal(boot.features.siteBackup,true);assert.equal(boot.destination.dataTab,'site-backup');
  await refused(await src.send(direct,{cookie:manager}),403);
  for(const action of ['page','status','schema-check','document-check','export','preview','restore']){
    const method=['page','status','schema-check'].includes(action)?'GET':'POST';
    await refused(await src.send(api+action,{method,cookie:manager}),403,'BACKUP_OWNER_REQUIRED');
  }
  await refused(await src.send('/api/snapshots?action=export',{cookie:manager}),403);
  await refused(await src.send(api+'status'),401);
  await refused(await src.send(api+'schema-check'),401);
  await refused(await src.send(api+'document-check',{method:'POST'}),401);
  await src.config({PROCESS_IMPORT_OWNER_ID:''});
  await refused(await src.send(api+'status',{cookie:owner}),403);await refused(await src.send(direct,{cookie:owner}),403);
  await refused(await src.send(api+'schema-check',{cookie:owner}),403);
  await src.config({PROCESS_IMPORT_OWNER_ID:'frank'});
  for(const [action,method] of [['export','POST'],['ready','POST'],['download-part','GET']]){
    const blocked=await src.send(api+action,{method,cookie:owner});
    assert.equal(blocked.headers.get('Content-Disposition'),null);assert.equal(blocked.headers.get('X-Backup-Manifest'),null);
    await refused(blocked,409,'BACKUP_SOURCE_CUT_UNAVAILABLE');
  }
  const exportFile=()=>src.send('/synthetic/reference-export',{method:'POST',cookie:owner});
  const schemaCheck=()=>src.send(api+'schema-check',{cookie:owner});
  const before=await (await ok(await schemaCheck())).json();
  assert.equal(hash(hostedLedgerSql),'b76d297e895f78e778326766a975e278d0facfc8da14892ca0908f33244362d9');
  await src.db.prepare(hostedLedgerSql).run();
  await src.db.prepare("INSERT INTO __appgarden_migrations(name) VALUES ('0001_synthetic_source_only.sql')").run();
  const withLedger=await (await ok(await schemaCheck())).json();
  assert.deepEqual(withLedger,{tableCount:27,sqliteStat1:false,sitesMigrationLedger:true});
  for(const table of ['__appgarden_migration','__appgarden_migrations_archive','__APPGARDEN_MIGRATIONS_copy']){
    await src.db.prepare('CREATE TABLE "'+table+'" (id INTEGER PRIMARY KEY)').run();
    const report=await schemaCheck();assert.equal(report.status,409);
    assert.deepEqual((await report.json()).unknownTables,[table]);
    await refused(await exportFile(),409,'BACKUP_UNKNOWN_TABLE');
    await src.db.prepare('DROP TABLE "'+table+'"').run();
  }
  await src.db.prepare('ALTER TABLE __appgarden_migrations ADD COLUMN business TEXT').run();
  await refused(await schemaCheck(),409,'BACKUP_SCHEMA_PLATFORM_LEDGER');
  await refused(await exportFile(),409,'BACKUP_SCHEMA_PLATFORM_LEDGER');
  await src.db.prepare('ALTER TABLE __appgarden_migrations DROP COLUMN business').run();
  await src.db.prepare('PRAGMA optimize=0x10002').all(); // isolated D1 creates its own sqlite_stat1
  const stats=await (await ok(await schemaCheck())).json();
  assert.equal(before.sqliteStat1,false);
  assert.deepEqual(stats,{...withLedger,tableCount:withLedger.tableCount+1,sqliteStat1:true});
  await src.db.prepare('CREATE TABLE unrecognized_business_table (id INTEGER PRIMARY KEY)').run();
  const info=await schemaCheck();assert.equal(info.status,409);
  assert.deepEqual(await info.json(),{...stats,tableCount:stats.tableCount+1,error:'BACKUP_UNKNOWN_TABLE',unknownCount:1,unknownTables:['unrecognized_business_table']});
  const blocked=await exportFile();assert.equal(blocked.status,409);assert.equal(blocked.headers.has('content-disposition'),false);
  assert.deepEqual(await blocked.json(),{error:'BACKUP_UNKNOWN_TABLE'});
  await src.db.prepare('DROP TABLE unrecognized_business_table').run();
  await src.bucket.delete('mold-inspection/photos/'+sample.oldId);
  await refused(await exportFile(),409,'BACKUP_REFERENCE_MISSING');
  await src.bucket.put('mold-inspection/photos/'+sample.oldId,sample.oldImage,{httpMetadata:{contentType:'image/jpeg'}});
  for(const prefix of ['piece-calibration','mold-inspection','routine-equipment','tooling']){
    const key=prefix+'/photos/'+sample.docId;await src.bucket.delete(key);
    await refused(await exportFile(),409,'BACKUP_REFERENCE_MISSING');
    await src.bucket.put(key,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  }
  await src.bucket.put('unclassified/archive.bin','synthetic',{httpMetadata:{contentType:'application/octet-stream'}});
  await refused(await exportFile(),409,'BACKUP_UNSUPPORTED_CONTAINER');
  await src.bucket.delete('unclassified/archive.bin');
  const small=unpackForTest(Buffer.from(await (await ok(await exportFile())).arrayBuffer()));
  const legacy={...small.manifest,format:'PROCESS_OS_SITE_BACKUP_V1',documents:{...small.manifest.documents}};
  small.manifest.frames.forEach((item,i)=>{legacy.documents[item.key]=small.frames[i].toString();});delete legacy.frames;
  const v1=assembleForTest(legacy,small.media,1);
  const largeHistory=await addLargeHistory(src,sample);
  const usage=await (await ok(await src.send(api+'document-check',{method:'POST',cookie:owner}))).json();
  assert(usage.complete&&usage.documentBytes>limits.header&&usage.largestDocumentBytes<2*1024**2);
  const out=await ok(await exportFile()),digest=out.headers.get('X-Backup-Manifest'),data=Buffer.from(await out.arrayBuffer());
  assert(!data.includes(Buffer.from('0001_synthetic_source_only.sql')));
  assert(!data.includes(Buffer.from('__appgarden_migrations')));
  assert.equal(data.includes(Buffer.from('synthetic-excluded')),false);assert.equal(data.includes(Buffer.from(sample.password)),false);assert.equal(data.includes(Buffer.from('passwordHash')),false);assert.equal(data.includes(Buffer.from('authEpoch')),false);
  const post=(site,actor,action,mode,file=data,extra={})=>site.send(api+action,{method:'POST',cookie:actor,body:file,headers:{'Content-Type':'application/octet-stream','X-Backup-Mode':mode,...extra}});
  const previewFile=blob=>post(src,owner,'preview','same-site',blob);
  assert.equal((await (await ok(await previewFile(v1))).json()).restorable,false);
  const split=unpackForTest(data),manifest=split.manifest;
  assert.equal(manifest.format,'PROCESS_OS_SITE_BACKUP_V2');
  t.diagnostic(JSON.stringify({documents:usage.documentCount,documentBytes:usage.documentBytes,largestDocumentBytes:usage.largestDocumentBytes,manifestBytes:split.size,archiveBytes:data.length}));
  assert(split.size<100000);assert(split.frames.reduce((n,p)=>n+p.length,0)>limits.header);
  assert(!data.includes(Buffer.from('fixture-private-frame-value')));
  const headerOnly=assembleForTest(manifest,[]);
  const swapped=[...small.frames];[swapped[0],swapped[1]]=[swapped[1],swapped[0]];
  await refused(await previewFile(assembleForTest(small.manifest,[...small.media,...swapped])),409,'BACKUP_DOCUMENT_HASH');
  const duplicate={...manifest,frames:[...manifest.frames,manifest.frames[0]]};
  await refused(await previewFile(assembleForTest(duplicate,[])),409,'BACKUP_DOCUMENT_FRAME');
  const orphan=Buffer.from('{"fixture":"unreferenced"}'),orphanKey='snapshots/'+hash(orphan)+'.json';
  await refused(await previewFile(assembleForTest({...manifest,frames:[...manifest.frames,{key:orphanKey,size:orphan.length}]},[...split.media,...split.frames,orphan])),409,'BACKUP_UNREACHABLE_DOCUMENT');
  async function previewExtra(value){
    const body=Buffer.from(JSON.stringify(value)),sha256=hash(body),key='snapshots/'+sha256+'.json';
    const history={...small.manifest.tables.state_backups[0],id:'synthetic-frame',values:JSON.stringify({__processR2:{key,sha256}})};
    const catalog={...small.manifest,tables:{...small.manifest.tables,state_backups:[...small.manifest.tables.state_backups,history]},
      frames:[{key,size:body.length},...small.manifest.frames]};
    return previewFile(assembleForTest(catalog,[...small.media,body,...small.frames]));
  }
  await refused(await previewExtra({password:'synthetic-poison'}),409,'BACKUP_UNSAFE_DOCUMENT');
  await refused(await previewExtra({moldInspectionLedger:{docs:[{rows:[{photos:['0'.repeat(64)]}]}]}}),409,'BACKUP_REFERENCE_MISSING');
  const usersKey=JSON.parse(small.manifest.tables.shared_state[0].values).__processRecords.values.platformUsers.key;
  const withoutAuthority={...small.manifest,documents:{...small.manifest.documents}};
  delete withoutAuthority.documents[usersKey];
  await refused(await previewFile(assembleForTest(withoutAuthority,[])),409,'BACKUP_ACCOUNT_LAYOUT');
  assert.equal((await (await ok(await post(src,owner,'preview','same-site'))).json()).restorable,false);
  await src.config({PROCESS_PROGRAM_COMMIT:'8'.repeat(40)});
  await refused(await post(src,owner,'preview','same-site',headerOnly),409,'BACKUP_COMPATIBILITY');
  await src.config({PROCESS_PROGRAM_COMMIT:program});
  await refused(await post(src,owner,'restore','same-site',headerOnly),409,'BACKUP_SAME_SITE_DISABLED');
  await refused(await post(src,owner,'restore','fresh',headerOnly),409,'BACKUP_FRESH_DISABLED');
  await refused(await post(src,owner,'restore','',headerOnly),409,'BACKUP_MODE_REQUIRED');
  const freshId='appgprj_synthetic_target',bootstrapKey=secret(),newOwner=secret();
  const dst=await isolated(t,'target',{PROCESS_BACKUP_FRESH_PROJECT_ID:freshId,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:'https://target.synthetic.invalid',PROCESS_IMPORT_MANIFEST_SHA256:digest,PROCESS_IMPORT_TARGET_FINGERPRINT:secret(),
    PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:bootstrapKey,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString()});
  // Equivalent ledger created by the official Wrangler local migration runner.
  await dst.db.prepare(`CREATE TABLE __appgarden_migrations(
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  )`).run();
  await dst.db.prepare("INSERT INTO __appgarden_migrations(name) VALUES ('0001_synthetic_target_only.sql')").run();
  const targetLedger=()=>dst.db.prepare('SELECT * FROM __appgarden_migrations ORDER BY id').all();
  const targetLedgerBefore=(await targetLedger()).results;
  await ok(await dst.send('/api/setup/owner',{method:'POST',body:{bootstrapKey,password:newOwner,confirmation:newOwner}}));
  await dst.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const frank=await dst.cookie('frank',newOwner);
  await refused(await dst.send(direct,{cookie:frank}),503);
  await ok(await dst.send(api+'page',{cookie:frank}));
  const headers={'X-Backup-Confirm-Site':dst.origin};
  await refused(await post(dst,frank,'preview','fresh',headerOnly),413,'BACKUP_TARGET_CAPACITY');
  await dst.config({PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:freshId,targetFingerprint:dst.values.PROCESS_IMPORT_TARGET_FINGERPRINT,checkedAt:new Date().toISOString(),reference:'disposable-fixture',d1AvailableBytes:1e8,r2AvailableBytes:2e9})});
  await refused(await post(dst,frank,'restore','fresh',headerOnly,headers),409,'BACKUP_PREVIEW_REQUIRED');
  await refused(await post(dst,frank,'preview','fresh',data.subarray(0,-20)),409,'BACKUP_TRUNCATED');
  assert.equal((await dst.bucket.list()).objects.length,0);
  const preview=await (await ok(await post(dst,frank,'preview','fresh'))).json();
  assert.equal(preview.digest,digest);assert.equal(preview.summary.attachments,7);
  assert.equal((await dst.bucket.list()).objects.length,0);
  headers['X-Backup-Confirmation']=preview.confirmation;
  const interrupted=await post(dst,frank,'restore','fresh',data.subarray(0,-20),headers);
  await refused(interrupted,409,'BACKUP_TRUNCATED');
  assert.equal((await dst.db.prepare('SELECT revision FROM shared_state').first()).revision,0);
  await refused(await dst.send(direct,{cookie:frank}),503);
  const activation=process.env.BACKUP_BROWSER_RESTORE==='1'?await restoreFromBrowser(dst,frank,data):await (await ok(await post(dst,frank,'restore','fresh',data,headers))).json();
  assert.equal(activation.restored,true);
  await refused(await post(dst,frank,'restore','fresh',headerOnly,headers),409,'BACKUP_TARGET_OCCUPIED');
  const stored=JSON.parse((await dst.db.prepare('SELECT "values" FROM shared_state').first()).values),accounts=JSON.parse(stored.platformUsers);
  assert.equal(accounts.find(u=>u.id==='frank').name,'frank');assert.equal(accounts.find(u=>u.id==='employee').passwordHash,undefined);
  assert.equal(accounts.find(u=>u.id==='inactive').enabled,false);
  const restoredAccount=await dst.bucket.get(stored.__processRecords.values.platformUsers.key);assert.equal(await restoredAccount.text(),stored.platformUsers);
  const histories=(await dst.db.prepare('SELECT * FROM state_backups ORDER BY id').all()).results;
  assert.deepEqual(histories.map(row=>row.id),[...largeHistory.keys(),'historical-row','older-chunked','older-inline','older-monolith']);
  for(const row of histories){
    assert.equal(row.actor,'employee');
    assert(!row.values.includes(sample.password));
    assert(!row.values.includes('passwordHash'));
  }
  const materialize=async value=>{
    const parsed=JSON.parse(value);
    return parsed.__processR2?JSON.parse(await (await dst.bucket.get(parsed.__processR2.key)).text()):parsed;
  };
  for(const row of histories.filter(r=>largeHistory.has(r.id))){
    const outer=await materialize(row.values),ref=JSON.parse(outer.moldInspectionLedger).docs[0].__immutableBody;
    const body=await (await dst.bucket.get(ref.key)).text();
    assert.equal(hash(body),largeHistory.get(row.id));assert.equal(ref.sha256,hash(body));
    assert.equal(JSON.parse(body).rows[0].photos[0],sample.oldId);
  }
  for(const row of histories.filter(r=>r.id.startsWith('older-'))){
    const restored=await materialize(row.values);
    assert.equal(JSON.parse(restored.moldInspectionLedger).docs[0].rows[0].photos[0],sample.oldId);
    assert(!restored.platformUsers.includes(sample.password));
    assert(!restored.platformUsers.includes('passwordHash'));
  }
  assert.deepEqual((await targetLedger()).results,targetLedgerBefore);
  const historical=histories.find(row=>row.id==='historical-row');assert.equal(historical.actor,'employee');
  const r2Text=async ref=>(await dst.bucket.get(ref.key)).text();
  const oldLedger=JSON.parse(await r2Text(JSON.parse(historical.values).__processRecords.values.moldInspectionLedger));assert.equal(oldLedger.docs[0].rows[0].photos[0],sample.oldId);
  const workflow=JSON.parse(await r2Text(stored.__processRecords.values.publishedProcess)).workflow;assert.equal(workflow.cases[0].actor.id,'employee');assert.equal(workflow.saved.id,'saved');
  assert.equal((await dst.db.prepare('SELECT actor_id FROM access_events').first()).actor_id,'employee');
  assert(await dst.bucket.get('access-events/v1/exports/'+sample.reportId+'.zip'));
  assert(await dst.bucket.get(sample.checkpointKey));
  await refused(await dst.login('employee',sample.password),401);await refused(await dst.login('frank',sample.password),401);await refused(await dst.login('inactive',sample.password),401);
  const password=secret();await ok(await dst.send('/api/user-access',{cookie:frank,method:'POST',body:{action:'password',id:'employee',baseRevision:7,password,confirmation:password}}));
  const staff=await dst.cookie('employee',password);
  const evidence=Buffer.concat([jpeg,Buffer.from('staff-upload')]);
  const uploaded=await (await ok(await dst.send('/api/routine-equipment/photo',{method:'PUT',cookie:staff,headers:{'Content-Type':'image/jpeg'},body:evidence}))).json();
  assert.equal(uploaded.id,hash(evidence));
  const image=await ok(await dst.send('/api/routine-equipment/photo?id='+sample.docId,{cookie:staff}));assert.equal(hash(Buffer.from(await image.arrayBuffer())),sample.docId);
  await refused(await dst.send(direct,{cookie:staff}),403);await refused(await dst.send(api+'status',{cookie:staff}),403);
  await refused(await dst.send('/api/user-access',{cookie:staff,method:'POST',body:{baseRevision:8,action:'password',id:'frank',password,confirmation:password}}),403);
  await ok(await dst.login('frank',newOwner));
  assert.equal((await (await ok(await dst.send(api+'status',{cookie:frank}))).json()).freshPhase,'active');
  // After headers are received, the source changes while the real response
  // is backpressured. The browser must never see a valid completion marker.
  const reader=(await ok(await exportFile())).body.getReader();
  assert(!(await reader.read()).done);
  await src.db.prepare('UPDATE shared_state SET revision=revision+1 WHERE id=1').run();
  const marker=Buffer.from('\nPROCESS-OS-BACKUP-COMPLETE/2\n');let tail=Buffer.alloc(0);
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      tail=Buffer.concat([tail,Buffer.from(value).subarray(-marker.length)]).subarray(-marker.length);
    }
  }catch(error){assert(error instanceof Error);}
  assert(!tail.equals(marker));
  const giant=JSON.stringify({fixture:'x'.repeat(limits.document)}),sha256=hash(giant),key='snapshots/'+sha256+'.json';
  await src.bucket.put(key,giant,{httpMetadata:{contentType:'application/json'}});
  await src.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind('oversize',1,JSON.stringify({__processR2:{key,sha256}}),'synthetic','employee','2025-12-01').run();
  const partial=await src.send(api+'document-check',{method:'POST',cookie:owner});assert.equal(partial.status,413);
  const report=await partial.json();assert.equal(report.complete,false);assert.equal(report.error,'BACKUP_DOCUMENT_WORKING_CAPACITY');
  assert.equal(report.largestSourceRecordBytes,Buffer.byteLength(giant));assert(!JSON.stringify(report).includes(key));
  const denied=await exportFile();assert(!denied.headers.has('Content-Disposition'));await refused(denied,413,'BACKUP_DOCUMENT_WORKING_CAPACITY');
});

await test('same-site preflight refuses activation and the current maintenance flag cannot drain a real writer', {timeout:45000},async t=>{
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  const site=await isolated(t,'freeze',{},async()=>{entered.resolve();await release.promise;return new Response(null,{status:204});});
  const ownerPassword=secret(),oldPassword=secret(),newPassword=secret();
  const values={platformUsers:JSON.stringify([
    {id:'frank',name:'Owner',role:'admin',enabled:true,password:ownerPassword},
    {id:'inspector',name:'Inspector',role:'staff',enabled:true,password:oldPassword,accessOverrides:{'equipment.view':true,'equipment.edit':true}}
  ]),processRoleTemplateOverrides:'{}',processCustomRoles:'[]',processAccessControl:JSON.stringify({schemaVersion:2,primaryAdminId:'frank',audit:[]})};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),'synthetic').run();
  const frank=await site.cookie('frank',ownerPassword);
  await ok(await site.send('/api/process-bootstrap?system=process&view=data&dataTab=site-backup',{cookie:frank}));
  const archive=Buffer.from(await (await ok(await site.send('/synthetic/reference-export',{method:'POST',cookie:frank}))).arrayBuffer());
  await ok(await site.send('/api/user-access',{method:'POST',cookie:frank,body:{action:'password',id:'inspector',baseRevision:1,password:newPassword,confirmation:newPassword}}));
  const inspector=await site.cookie('inspector',newPassword);
  const asset=Buffer.concat([jpeg,Buffer.from('synthetic-in-flight')]),assetKey='routine-equipment/photos/'+hash(asset);
  assert.equal(await site.bucket.head(assetKey),null);
  const uploading=site.send('/api/routine-equipment/photo',{method:'PUT',cookie:inspector,headers:{'Content-Type':'image/jpeg'},body:asset});
  try{
    await Promise.race([entered.promise,uploading.then(r=>{throw Error('Upload did not reach the test barrier: '+r.status);})]);
    const row=await site.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
    const changed=await site.db.prepare('UPDATE shared_state SET revision=?,"values"=? WHERE id=1 AND revision=?')
      .bind(row.revision+1,JSON.stringify({...JSON.parse(row.values),maintenanceMode:'1'}),row.revision).run();
    assert.equal(changed.meta.changes,1);
  }finally{release.resolve();}
  await ok(await uploading);
  assert.equal(hash(Buffer.from(await (await site.bucket.get(assetKey)).arrayBuffer())),hash(asset));
  const current=()=>site.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
  const frozen=await current();assert.equal(JSON.parse(frozen.values).maintenanceMode,'1');
  const options={method:'POST',cookie:frank,body:archive,headers:{'Content-Type':'application/octet-stream','X-Backup-Mode':'same-site','X-Backup-Confirm-Site':site.origin}};
  const preview=await (await ok(await site.send(api+'preview',options))).json();
  assert.equal(preview.summary.revision,1);assert.equal(preview.currentRevision,frozen.revision);assert.equal(preview.restorable,false);
  await refused(await site.send(api+'restore',options),409,'BACKUP_SAME_SITE_DISABLED');
  assert.deepEqual(await current(),frozen);
  await refused(await site.login('inspector',oldPassword),401);await ok(await site.login('inspector',newPassword));

  // Inject an interrupted two-store sequence on the disposable pair. The
  // active fixed R2 key has no generation selector shared with the D1 row.
  const index='company-assets/index.json',prior=JSON.stringify({format:'PROCESS_OS_COMPANY_ASSETS_V1',assets:[]});
  const changed=JSON.stringify({format:'PROCESS_OS_COMPANY_ASSETS_V1',assets:[{path:'/process/iqc-media/fixture.jpg',key:'company-assets/objects/'+hash(asset),sha256:hash(asset),bytes:asset.length,contentType:'image/jpeg',permissions:['iqc.view']}]});
  await site.bucket.put('company-assets/objects/'+hash(asset),asset,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{sha256:hash(asset)}});
  await site.bucket.put(index,prior,{httpMetadata:{contentType:'application/json'}});
  const assetUrl='/process/iqc-media/fixture.jpg';
  await refused(await site.send(assetUrl,{cookie:frank}),404);
  const pin=await site.bucket.head(index);
  await site.bucket.put(index,changed,{onlyIf:{etagMatches:pin.etag},httpMetadata:{contentType:'application/json'}});
  await assert.rejects(site.db.batch([
    site.db.prepare('UPDATE shared_state SET revision=revision+1 WHERE id=1'),
    site.db.prepare('INSERT INTO shared_state SELECT * FROM shared_state WHERE id=1')
  ]),/UNIQUE|constraint/i);
  assert.deepEqual(await current(),frozen);
  assert.equal(await (await site.bucket.get(index)).text(),changed);
  const visible=await ok(await site.send(assetUrl,{cookie:frank}));
  assert.equal(hash(Buffer.from(await visible.arrayBuffer())),hash(asset));
});

await test('schema refusals distinguish failed queries, invalid rows, missing roots, unknown tables and changed columns',async()=>{
  const names=Object.keys(columns);
  const rows=names=>({success:true,results:names.map(name=>({name}))});
  const catalog=rows(names),fields=Object.values(columns).map(rows);
  const fake=(catalogResult=catalog,columnResults=fields)=>({
    prepare(){return {async all(){if(catalogResult instanceof Error)throw catalogResult;return catalogResult;}};},
    async batch(){if(columnResults instanceof Error)throw columnResults;return columnResults;}
  });
  for(const result of [new Error('private provider error'),{success:false,results:[]}]){
    assert.deepEqual(await inspectBackupSchema(fake(result)),{error:'BACKUP_SCHEMA_QUERY'});
  }
  for(const result of [{results:[]},{success:true},{success:true,results:[{}]},{success:true,results:[{name:42}]},rows([...names,names[0]])]){
    assert.deepEqual(await inspectBackupSchema(fake(result)),{error:'BACKUP_SCHEMA_RESULT'});
  }
  const missing=await inspectBackupSchema(fake(rows(names.slice(1))));
  assert.equal(missing.error,'BACKUP_SCHEMA_MISSING_TABLE');assert.deepEqual(missing.missing,[names[0]]);
  const unknown=['_cf_application_table','planner_stat1','space in schema name','u1','u2','u3','u4','u5'];
  const report=await inspectBackupSchema(fake(rows([...names,...unknown])));
  assert.equal(report.error,'BACKUP_UNKNOWN_TABLE');assert.equal(report.unknownCount,unknown.length);
  assert.deepEqual(report.unknownTables,['_cf_application_table','planner_stat1','u1','u2','u3']);
  assert.equal((await inspectBackupSchema(fake(catalog,new Error('private batch error')))).error,'BACKUP_SCHEMA_QUERY');
  assert.equal((await inspectBackupSchema(fake(catalog,[]))).error,'BACKUP_SCHEMA_RESULT');
  for(const [first,code] of [[{success:false},'BACKUP_SCHEMA_QUERY'],[{success:true,results:[{}]},'BACKUP_SCHEMA_RESULT'],[rows(['wrong']),'BACKUP_SCHEMA_COLUMNS']]){
    assert.deepEqual(await inspectBackupSchema(fake(catalog,[first,...fields.slice(1)])),
      {tableCount:names.length,sqliteStat1:false,error:code,table:names[0]});
  }
});

await test('owner export includes the last permitted history row and refuses row and byte overflows before sending a file',async t=>{
  const src=await isolated(t,'historylimits'),sample=await seed(src),owner=await src.cookie('frank',sample.password);
  const exportFile=()=>src.send('/synthetic/reference-export',{method:'POST',cookie:owner});
  const count=await src.db.prepare('SELECT COUNT(*) AS n FROM state_backups').first();
  const insert="INSERT INTO state_backups SELECT 'synthetic-' || n,1,'{}','limit','employee','2026-01-01' FROM seq";
  await src.db.prepare('WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<?) '+insert)
    .bind(limits.rows-count.n).run();
  const response=await ok(await exportFile());
  const archive=await openArchive(response.body);
  try{
    assert.equal(archive.manifest.tables.state_backups.length,limits.rows);
    assert(archive.manifest.tables.state_backups.some(row=>row.id==='synthetic-'+(limits.rows-count.n)));
    for(const item of archive.manifest.media)await archive.read(item.size);
    for(const item of archive.manifest.frames||[])await archive.read(item.size);
    await archive.finish();
  }finally{await archive.close();}
  await src.db.prepare("INSERT INTO state_backups VALUES('overflow',1,'{}','limit','employee','2026-01-01')").run();
  async function capacityRefusal(code){
    const response=await exportFile();assert.equal(response.headers.has('content-disposition'),false);
    await refused(response,413,code);
  }
  await capacityRefusal('BACKUP_DATABASE_CAPACITY');
  await src.db.prepare("DELETE FROM state_backups WHERE id='overflow'").run();
  // Nine individually valid D1 rows exceed the aggregate 12 MiB preflight.
  await src.db.prepare(`UPDATE state_backups SET "values"=json_object('description',hex(zeroblob(710000))) WHERE id IN (SELECT id FROM state_backups ORDER BY id LIMIT 9)`).run();
  await capacityRefusal('BACKUP_DATABASE_CAPACITY');
  // These rows fit the raw byte budget; escaping their JSON in the archive does not.
  await src.db.prepare(`UPDATE state_backups SET "values"=json_object('description',replace(hex(zeroblob(240000)),'0',char(92))) WHERE id IN (SELECT id FROM state_backups ORDER BY id LIMIT 9)`).run();
  await capacityRefusal('BACKUP_HEADER_CAPACITY');
});

await test('portable JSON preserves safe formatting and drops bytes lost by the parser',()=>{
  const spaced=' { "label" : "x y", "id":2 } ';
  assert.equal(portableJson(spaced,JSON.parse(spaced)),spaced);
  const duplicate='{"detail":{"password":"retired"},"detail":4e0}';
  assert.equal(portableJson(duplicate,JSON.parse(duplicate)),'{"detail":4}');
});

await test('aggregate over 128 MiB exports, previews and restores through file streams',{skip:process.env.BACKUP_STREAM_STRESS!=='1'},async t=>{
  const desktop=process.env.BACKUP_CUT_DESKTOP==='1';
  const src=await isolated(t,'stresssource',{},null,false,desktop,desktop?{}:null),sample=await seed(src),owner=await src.cookie('frank',sample.password);
  const expected=await addLargeHistory(src,sample,124);
  if(desktop){
    for(let i=0;i<1005;i++){
      const raw=JSON.stringify({fixture:i});
      await src.bucket.put('state-records/v1/'+hash(raw)+'.json',raw,{httpMetadata:{contentType:'application/json'}});
    }
  }
  const referenceStarted=performance.now();
  const out=await ok(await src.send('/synthetic/reference-export',{method:'POST',cookie:owner}));
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'site-backup-stream-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  let file=path.join(dir,'synthetic.backup');
  await pipeline(out.body,createWriteStream(file,{mode:0o600}));
  const length=(await fs.stat(file)).size;assert(length>128*1024**2);
  let digest=out.headers.get('X-Backup-Manifest');
  if(desktop){
    const {verifyDesktopDelivery}=await import('./site-backup-cut-desktop.mjs');
    ({digest,file}=await verifyDesktopDelivery(t,{site:src,owner,employee:await src.cookie('employee',sample.password),file,dir,initialDigest:digest,referenceMs:Math.round(performance.now()-referenceStarted)}));
  }
  const name='stresstarget';
  const id='appgprj_synthetic_'+name,origin='https://'+name+'.synthetic.invalid',init=secret(),pw=secret(),fingerprint=secret();
  const dst=await isolated(t,name,{PROCESS_BACKUP_FRESH_PROJECT_ID:id,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,PROCESS_IMPORT_MANIFEST_SHA256:digest,PROCESS_IMPORT_TARGET_FINGERPRINT:fingerprint,
    PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:init,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:id,targetFingerprint:fingerprint,checkedAt:new Date().toISOString(),reference:'synthetic',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await dst.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:init,password:pw,confirmation:pw}}));
  await dst.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const actor=await dst.cookie('frank',pw),headers={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh'};
  const post=action=>dst.send(api+action,{cookie:actor,method:'POST',body:createReadStream(file),headers});
  const preview=await (await ok(await post('preview'))).json();
  assert.equal((await dst.bucket.list()).objects.length,0);
  headers['X-Backup-Confirmation']=preview.confirmation;headers['X-Backup-Confirm-Site']=origin;
  assert((await (await ok(await post('restore'))).json()).restored);
  const rows=(await dst.db.prepare("SELECT id,\"values\" FROM state_backups WHERE id LIKE 'bulk-%'").all()).results;
  assert.equal(rows.length,expected.size);
  for(const row of rows){
   const root=JSON.parse(row.values).__processR2,outer=JSON.parse(await (await dst.bucket.get(root.key)).text());
   const ref=JSON.parse(outer.moldInspectionLedger).docs[0].__immutableBody;
   assert.equal(hash(await (await dst.bucket.get(ref.key)).text()),expected.get(row.id));
  }
  t.diagnostic(JSON.stringify({archiveBytes:length,historicalFrameChainsVerified:rows.length}));
});

await test('export phase diagnostics are bounded, private, correlated and distinguish faults across headers',async t=>{
  const src=await isolated(t,'diagnostics',{},null,true),sample=await seed(src),owner=await src.cookie('frank',sample.password);
  const start=()=>src.send('/synthetic/reference-export',{method:'POST',cookie:owner}),metrics=async()=>(await src.send('/synthetic/metrics')).json();
  const manager=await src.cookie('manager',sample.password);
  const no=await src.send(api+'export',{method:'POST',cookie:manager});await refused(no,403);
  assert.equal((await metrics()).events.length,0);
  const response=await ok(await start()),run=response.headers.get('X-Backup-Run'),blob=Buffer.from(await response.arrayBuffer());
  const {events,pre,stream,peakGets}=await metrics();
  const stages=['database','inventory','graph','media','manifest','stream','completion'];
  assert.deepEqual(events.filter(e=>e.status==='started').map(e=>e.phase),stages);
  assert.deepEqual(events.filter(e=>e.status==='finished').map(e=>e.phase),stages);
  const fields=['event','run','phase','status','phaseMs','elapsedMs','d1Calls','d1Statements','r2Lists','listed','r2Gets','readBytes','documents','media','archiveBytes'];
  for(const e of events){
    assert.deepEqual(Object.keys(e).sort(),[...fields].sort());assert.equal(e.run,run);
    for(const name of fields.slice(4))assert(Number.isSafeInteger(e[name])&&e[name]>=0);
  }
  const finish=events.filter(e=>e.status==='finished'),sum=(name)=>finish.reduce((n,e)=>n+e[name],0);
  assert.equal(sum('archiveBytes'),blob.length);assert.equal(sum('r2Gets'),pre.gets+stream.gets);
  assert.equal(sum('d1Statements'),pre.statements+stream.statements);assert(peakGets>=2&&peakGets<=4);
  // Two 1.1 MiB assets cannot overlap; a single 2.1 MiB asset must run alone.
  for(const [i,size] of [1100000,1100000,2200000].entries()){
    const raw=JSON.stringify({id:i,description:'x'.repeat(size)});
    await src.bucket.put('company-assets/objects/'+hash(raw),raw,{httpMetadata:{contentType:'application/json'}});
  }
  await src.config({PROBE_BYTES:'1'});
  await (await ok(await start())).arrayBuffer();
  const sizes=await metrics();assert(sizes.peakOverlappingBytes>0&&sizes.peakOverlappingBytes<=2*1024**2);
  assert.equal(sizes.largeReads,2);
  await src.config({PROBE_BYTES:''});
  for(const [fault,code] of [['query','BACKUP_DATABASE_QUERY'],['shape','BACKUP_DATABASE_RESULT']]){
    await src.config({PROBE_FAULT:fault});await refused(await start(),503,code);
    const last=(await metrics()).events.at(-1);assert.equal(last.phase,'database');assert.equal(last.error,code);
  }
  for(const phase of ['inventory','graph','media']){
    await src.config({PROBE_FAULT:phase});const failed=await start();assert.equal(failed.status,503);
    const failure=await failed.json();assert.equal(failure.error,'BACKUP_EXPORT_'+phase.toUpperCase()+'_FAILED');
    const last=(await metrics()).events.at(-1);assert.equal(last.run,failed.headers.get('X-Backup-Run'));assert.equal(last.phase,phase);
    assert.equal(last.status,'failed');assert.equal(last.error,failure.error);
  }
  for(const phase of ['stream','completion']){
    await src.config({PROBE_FAULT:phase});const broken=await ok(await start());
    const short=await broken.arrayBuffer().catch(()=>null);
    if(short)assert(short.byteLength<Number(broken.headers.get('X-Backup-Bytes')));
    const last=(await metrics()).events.at(-1);assert.equal(last.phase,phase);
    assert.equal(last.error,'BACKUP_EXPORT_'+phase.toUpperCase()+'_FAILED');
    assert(!JSON.stringify(last).includes('private provider'));
  }
  await src.config({PROBE_FAULT:'',PROBE_RACE:'empty'});await refused(await start(),409,'BACKUP_SOURCE_CHANGED');
  await src.db.prepare('DELETE FROM web_feedback_store').run();
  await src.config({PROBE_RACE:'bytes'});await refused(await start(),409,'BACKUP_SOURCE_CHANGED');
});

await test('measure isolated export phases',{skip:process.env.BACKUP_EXPORT_BENCH!=='1'},async t=>{
  const delay=Number(process.env.BACKUP_BENCH_DELAY_MS||0);
  assert(Number.isSafeInteger(delay)&&delay>=0&&delay<=50);
  const src=await isolated(t,'bench',{PROBE_DELAY:delay},null,true),sample=await seed(src),owner=await src.cookie('frank',sample.password);
  await addLargeHistory(src,sample);
  const sharp=(await import('sharp')).default;
  for(let i=0;i<220;i++){
    const png=await sharp({create:{width:32,height:32,channels:3,background:{r:i,g:32,b:128}}}).png().toBuffer();
    await src.bucket.put('routine-iqc/photos/'+hash(png),png,{httpMetadata:{contentType:'image/png'}});
  }
  for(let i=0;i<18;i++){
    let state=i+1;const pixels=Buffer.alloc(768*768*3);
    for(let n=0;n<pixels.length;n++){state^=state<<13;state^=state>>>17;state^=state<<5;pixels[n]=state&255;}
    const data=await sharp(pixels,{raw:{width:768,height:768,channels:3}}).jpeg({quality:84}).toBuffer();
    await src.bucket.put('iqc/photos/'+hash(data),data,{httpMetadata:{contentType:'image/jpeg'}});
    if(i<6)await src.bucket.put('tooling/photos/'+hash(data),data,{httpMetadata:{contentType:'image/jpeg'}});
  }
  for(let i=0;i<730;i++)await src.bucket.put('delivery/v1/'+hash('projection'+i)+'.json','{}',{httpMetadata:{contentType:'application/json'}});
  for(let i=0;i<3;i++){
    const start=performance.now(),r=await ok(await src.send('/synthetic/reference-export',{method:'POST',cookie:owner})),headers=performance.now();
    const archive=Buffer.from(await r.arrayBuffer()),elapsed=Math.round(performance.now()-start);
    assert(archive.subarray(-30).toString().endsWith('PROCESS-OS-BACKUP-COMPLETE/2\n'));
    const {pre,stream,peakGets,events}=await (await src.send('/synthetic/metrics')).json();
    t.diagnostic(JSON.stringify({delay,bytes:archive.length,headersMs:Math.round(headers-start),elapsedMs:elapsed,pre,stream,peakGets,
      phases:Object.fromEntries(events.filter(e=>e.status==='finished').map(e=>[e.phase,e.phaseMs]))}));
  }
});

await test('export trace caps progress messages, emits cancellation once and drops arbitrary provider text',()=>{
  let clock=0;const events=[],trace=createExportTrace({now:()=>clock,write:e=>events.push(e)});
  trace.begin('inventory');
  for(let i=0;i<50;i++){clock+=15001;trace.progress();}
  assert.equal(events.filter(e=>e.status==='progress').length,8);
  trace.cancel();trace.begin('completion');trace.cancel();trace.finish();trace.progress();
  assert.equal(events.at(-1).status,'cancelled');assert.equal(events.length,10);
  assert.equal(trace.fail(Error('BACKUP_UNTRUSTED_PRIVATE_TEXT')).message,'BACKUP_EXPORT_INVENTORY_FAILED');
});

await test('private coordinated version catalog slices use real native storage and authenticated employee uploads',async t=>{
  const {runCutCases}=await import('./site-backup-cut-cases.mjs');
  await runCutCases(t,{isolated,seed,jpeg,hash,ok});
});

await test('distinct media generations isolate old uploads but require an authoritative final migration boundary',{timeout:60000},async t=>{
  const {generationCase}=await import('./site-backup-generation.mjs');
  await generationCase(t,{isolated,seed,jpeg,hash,ok});
});

await test('inline state, history and real audit handling publish redacted after-images with the business CAS',async t=>{
  const {projectedRowsCase}=await import('./site-backup-generation.mjs');
  await projectedRowsCase(t,{isolated,seed,ok});
});

await test('external state and historical writers, calibration rehydration and owner feedback deletion retain one atomic view',async t=>{
  const {runExternalRows}=await import('./site-backup-external-rows.mjs');
  await runExternalRows(t,{isolated,seed,hash,jpeg,ok});
});

await test('module writes, read-generated media and transactional release replacement retain a restorable cut',async t=>{
  const {moduleWrites}=await import('./site-backup-module-writes.mjs');
  await moduleWrites(t,{isolated,ok,jpeg,assembleForTest});
});

await test('bounded coordinated real workflow modules',async t=>{
  const {moduleWorkflows}=await import('./site-backup-module-workflows.mjs');
  await moduleWorkflows(t,{isolated,ok,jpeg});
});

await test('routine commands retain unchanged FQC evidence while IQC commits and incomplete cuts refuse packing',async t=>{
  const {routineCuts}=await import('./site-backup-routine-cuts.mjs');
  await routineCuts(t,{isolated,ok});
});

await test('equipment replacement and piece calibration preserve the owned scope and row CAS',async t=>{
  const {equipmentWriters}=await import('./site-backup-equipment-writers.mjs');
  await equipmentWriters(t,{isolated,ok});
});

await test('local-only tooling handoff binds the historical source and replacement to one cut',async t=>{
  const {toolingHandoff}=await import('./site-backup-equipment-writers.mjs');
  await t.test('default Local storage',st=>toolingHandoff(st,{isolated,ok},false));
  await t.test('candidate catalog',st=>toolingHandoff(st,{isolated,ok}));
});

await test('mold inspection keeps its compiled origin policy and exact stored-row guard',async t=>{
  const {moldWriter}=await import('./site-backup-equipment-writers.mjs');
  await moldWriter(t,{isolated,ok});
});

await test('whole-page routine save preserves old receipts and its idempotent retry',async t=>{
  const {routinePage}=await import('./site-backup-routine-cuts.mjs');
  await routinePage(t,{isolated,ok});
});

await test('offline canonical repair has a partial-write window and native reset authority stays closed',async t=>{
  const {maintenanceBoundaries}=await import('./site-backup-maintenance-boundaries.mjs');
  await maintenanceBoundaries(t,{isolated,ok});
});

await test('calibration reset atomically publishes its inverse, both archived photos and original business CAS',async t=>{
  const {maintenanceReset}=await import('./site-backup-maintenance-reset.mjs');
  await maintenanceReset(t,{isolated,ok});
});

await test('offline sync atomically publishes two canonical WebPs, the business row and a recoverable base receipt',async t=>{
  const {offlineImport}=await import('./site-backup-offline-import.mjs');
  await offlineImport(t,{isolated,ok});
});

await test('enrollment and reset commit with the local authority fixture and original D1 lineage predicates',async t=>{
  const {protectedReset}=await import('./site-backup-protected-reset.mjs');
  await protectedReset(t,{isolated,ok});
});

await test('large calibration reset and inverse resume against private immutable media and an external row',async t=>{
  const {maintenanceReset}=await import('./site-backup-maintenance-reset.mjs');
  await maintenanceReset(t,{isolated,ok},true);
});
await test('large Local multi-image preparation resumes, cleans private staging and retains shared bodies',async t=>{
  const {offlineImport}=await import('./site-backup-offline-import.mjs');
  await offlineImport(t,{isolated,ok},true);
});

for(const codec of ['encode','chunked']){
  await test('encoded calibration '+codec+' retains native history through reset and inverse',async t=>{
    const {maintenanceReset}=await import('./site-backup-maintenance-reset.mjs');
    await maintenanceReset(t,{isolated,ok},false,codec);
  });
  await test('encoded maintenance '+codec+' verifies history, independent cancellation and blank-site restore',async t=>{
    const {offlineImport}=await import('./site-backup-offline-import.mjs');
    await offlineImport(t,{isolated,ok},false,codec);
  });
}
