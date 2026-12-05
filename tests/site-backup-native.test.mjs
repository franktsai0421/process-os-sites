// All HTTP calls run in workerd against two disposable D1/R2 pairs. The
// production route modules are bundled verbatim with independent synthetic Site IDs.
import test from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {columns,inspectBackupSchema,limits,openArchive} from '../lib/site-backup-format.mjs';
import {createExportTrace} from '../lib/site-backup-trace.mjs';
import {observationReadProbe} from './observation-read-probe.mjs';
import {exportProbe} from './site-backup-export-probe.mjs';
import {portableJson} from '../lib/site-backup-graph.mjs';
import {denyLocalWorkerOutbound} from '../lib/local-worker-outbound.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const hostedLedgerSql='CREATE TABLE "__appgarden_migrations"(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)';
const secret=()=>randomBytes(32).toString('hex');
const program='7'.repeat(40);
const routeFiles=['site-backup-observation','site-backup','process-bootstrap','snapshots','user-access','platform-login','setup/owner','routine-equipment/photo','piece-calibration/photo','mold-inspection/photo','tooling/photo'];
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
async function isolated(t,name,bindings={},pause,probe=false,observation=false){
  const project='appgprj_synthetic_'+name,origin='https://'+name+'.synthetic.invalid';
  const imports=routeFiles.map((r,i)=>'import * as r'+i+' from "./app/api/'+r+'/route.ts";').join('\n');
  const entry=imports+'\nimport {GET as companyAsset} from "./app/process/iqc-media/[...asset]/route.ts";\nimport {proxy} from "./proxy.ts";\nimport {problemZip} from "./lib/problem-export.ts";\nimport {encodeChunkedValues} from "./lib/state-chunks.ts";import {encodeRecordValues} from "./lib/state-records.ts";'+
    'const routes={'+routeFiles.map((r,i)=>JSON.stringify('/api/'+r)+':r'+i).join(',')+'};'+
    'export default {async fetch(req,env){const p=new URL(req.url).pathname;'+
    (observation?'if(p==="/synthetic/obs-stats")return Response.json(globalThis.lastObs);if(p==="/api/site-backup-observation"||p==="/synthetic/obs-control"){globalThis.observationStats={sql:0,get:0,list:0,writes:0,dbWrites:0,objectWrites:0,cacheWrites:0};try{if(p==="/synthetic/obs-control"){await globalThis.observationControl();return Response.json(globalThis.observationStats);}const gate=await proxy(req);return gate||await routes[p][req.method](req);}finally{globalThis.lastObs=globalThis.observationStats;globalThis.observationStats=null;}}':'')+
    (probe?'if(p==="/synthetic/metrics")return Response.json(globalThis.backupProbe);':'')+
    'if(p==="/synthetic/report")return new Response((await problemZip(await req.json(),"access",new Set(),()=>{throw Error("unexpected image")})).bytes);'+
    'if(p==="/synthetic/chunked")return new Response(await encodeChunkedValues(env.STATE_ARCHIVE,await req.json()));'+
    'if(p==="/synthetic/encode")return new Response(await encodeRecordValues(env.STATE_ARCHIVE,await req.json()));'+
    'const refused=await proxy(req);if(refused)return refused;if(p.startsWith("/process/iqc-media/")&&req.method==="GET")return companyAsset(req);return routes[p]?.[req.method]?.(req)??new Response(null,{status:404});}}';
  const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',target:'es2022',external:['cloudflare:workers','node:*'],write:false,logLevel:'silent',
    plugins:[{name:'synthetic-site-id',setup(b){b.onLoad({filter:/[\\/]\.openai[\\/]hosting\.json$/},()=>({loader:'json',contents:JSON.stringify({project_id:project,d1:'DB',r2:'STATE_ARCHIVE'})}));}},...(pause?[pausePhotoBody()]:[]),...(probe?[exportProbe]:[]),...(observation?[observationReadProbe]:[])]});
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'site-backup-worker-'));
  const values={PROCESS_SESSION_SECRET:secret(),PROCESS_IMPORT_OWNER_ID:'frank',PROCESS_PROGRAM_COMMIT:program,
    PROCESS_SESSION_REVOCATION_ENABLED:'1',PROCESS_RELEASE_DISABLED:'true',DEMO_LOGIN_ENABLED:'false',PIECE_CALIBRATION_ENABLED:'1',...bindings};
  const options={host:'127.0.0.1',port:0,cf:false,modules:true,script:result.outputFiles[0].text,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],log:new Log(LogLevel.NONE),defaultPersistRoot:dir,
    d1Databases:{DB:name},r2Buckets:{STATE_ARCHIVE:name},d1Persist:path.join(dir,'d1'),r2Persist:path.join(dir,'r2'),cachePersist:false,bindings:values,outboundService:denyLocalWorkerOutbound,
    ...(pause?{serviceBindings:{TEST_PAUSE:pause}}:{})};
  const mf=new Miniflare(options);t.after(async()=>{await mf.dispose();await fs.rm(dir,{recursive:true,force:true});});
  await mf.ready;let db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('STATE_ARCHIVE');
  for(const f of (await fs.readdir('drizzle-sites-fresh')).filter(s=>s.endsWith('.sql')).sort()){
    for(const sql of (await fs.readFile('drizzle-sites-fresh/'+f,'utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
  }
  async function send(route,{method='GET',cookie='',body,headers={}}={}){
    const outgoing=new Headers({Cookie:cookie,...(method==='GET'?{}:{Origin:origin,'Content-Type':'application/json'})});
    for(const [key,value] of Object.entries(headers))outgoing.set(key,value);
    return mf.dispatchFetch(origin+route,{method,duplex:'half',redirect:'manual',headers:outgoing,...(body===undefined?{}:{body:typeof body==='string'||Buffer.isBuffer(body)||body?.pipe?body:JSON.stringify(body)})});
  }
  const login=(id,password)=>send('/api/platform-login',{method:'POST',body:{id,password}});
  async function cookie(id,password){const r=await login(id,password);await ok(r);return r.headers.get('Set-Cookie').split(';')[0];}
  const config=async patch=>{Object.assign(values,patch);await mf.setOptions({...options,bindings:values});await mf.ready;db=await mf.getD1Database('DB');bucket=await mf.getR2Bucket('STATE_ARCHIVE');};
  return {get db(){return db;},get bucket(){return bucket;},origin,project,send,login,cookie,config,values};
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
  const exportFile=()=>src.send(api+'export',{method:'POST',cookie:owner});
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
  const archive=Buffer.from(await (await ok(await site.send(api+'export',{method:'POST',cookie:frank}))).arrayBuffer());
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
  const exportFile=()=>src.send(api+'export',{method:'POST',cookie:owner});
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
  const src=await isolated(t,'stresssource'),sample=await seed(src),owner=await src.cookie('frank',sample.password);
  const expected=await addLargeHistory(src,sample,124);
  const out=await ok(await src.send(api+'export',{method:'POST',cookie:owner}));
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'site-backup-stream-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'synthetic.backup');
  await pipeline(out.body,createWriteStream(file,{mode:0o600}));
  const length=(await fs.stat(file)).size;assert(length>128*1024**2);
  const digest=out.headers.get('X-Backup-Manifest'),name='stresstarget';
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
  const start=()=>src.send(api+'export',{method:'POST',cookie:owner}),metrics=async()=>(await src.send('/synthetic/metrics')).json();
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
    const start=performance.now(),r=await ok(await src.send(api+'export',{method:'POST',cookie:owner})),headers=performance.now();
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

await test('read-only fallback route binds owner, pages, destination and verified disk file',async t=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'v150-observation-case-'));
  t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const receiverModule=path.join(folder,'receiver.mjs');
  await build({entryPoints:['scripts/site-backup-observation-receiver.mjs'],bundle:true,format:'esm',platform:'node',outfile:receiverModule,logLevel:'silent'});
  const {receiveObservation,receiveObservationFile}=await import(receiverModule);
  const source=await isolated(t,'observation',{},undefined,false,true);
  const sample=await seed(source);
  const attachmentId='ATT-isolated-demo-photo',attachmentPath='web-feedback/v1/'+attachmentId;
  const feedback={issues:[{id:'issue-1',attachments:[attachmentId],audit:{signingKey:'synthetic-signing-sentinel',sessionState:'synthetic-session-sentinel'}}],
    attachments:[{id:attachmentId,type:'image/jpeg',size:jpeg.length,sha256:hash(jpeg)}],batches:[],handoffs:[]};
  await source.db.prepare('INSERT INTO web_feedback_store VALUES(1,1,?)').bind(JSON.stringify(feedback)).run();
  await source.bucket.put(attachmentPath,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  const scope='v150-portable-business-v2',destination='private-offline-frank-demo',endpoint='/api/site-backup-observation';
  const policy={project:source.project,origin:source.origin,owner:'frank',scope,destination,notBefore:Date.now()-60000,expires:Date.now()+3600000};
  const owner=await source.cookie('frank',sample.password),staff=await source.cookie('employee',sample.password),otherAdmin=await source.cookie('manager',sample.password);
  const headers={'X-Observation-Scope':scope,'X-Observation-Destination':destination};
  const counts={requests:0,maxSql:0,maxGets:0,maxLists:0,maxHeads:0,maxRequestMs:0,dbWrites:0,objectWrites:0,cacheWrites:0};
  const control=await(await source.send('/synthetic/obs-control')).json();
  assert.deepEqual([control.dbWrites,control.objectWrites,control.cacheWrites],[1,1,1]);
  async function observed(method,route,options={}){
    const began=performance.now(),res=await source.send(route,{method,...options});
    counts.maxRequestMs=Math.max(counts.maxRequestMs,Math.round(performance.now()-began));
    const m=await(await source.send('/synthetic/obs-stats')).json();
    assert.deepEqual([m.writes,m.dbWrites,m.objectWrites,m.cacheWrites],[0,0,0,0]);
    counts.requests++;counts.maxSql=Math.max(counts.maxSql,m.sql);counts.maxGets=Math.max(counts.maxGets,m.get);counts.maxLists=Math.max(counts.maxLists,m.list);counts.maxHeads=Math.max(counts.maxHeads,m.head||0);
    return res;
  }
  const post=(cursor=null,cookie=owner,extra={},route=endpoint)=>observed('POST',route,{cookie,headers:{...headers,...(cursor?{'X-Observation-Continuation':cursor}:{}),...extra}});
  async function failure(response,status,code){const body=await response.json();assert.equal(body.error,code,JSON.stringify(body));assert.equal(response.status,status);}
  await failure(await post(),404,'OBS_DISABLED');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify(policy)});
  await failure(await post(null,''),401,'OBS_LOGIN');
  for(const cookie of [otherAdmin,staff])await failure(await post(null,cookie),403,'OBS_OWNER');
  await failure(await post(null,owner,{Origin:'https://unrelated.invalid'}),403,'OBS_ORIGIN');
  await failure(await post(null,owner,{'Sec-Fetch-Site':'cross-site'}),403,'OBS_ORIGIN');
  await failure(await post(null,owner,{'X-Observation-Destination':'private-offline-other'}),403,'OBS_APPROVAL');
  await failure(await post(null,owner,{},endpoint+'?key=state-records'),403,'OBS_ORIGIN');
  await failure(await observed('GET',endpoint,{cookie:staff}),403,'OBS_OWNER');
  const sentinels=[sample.password,'synthetic-excluded','passwordHash','oldPassword','serviceAccountKey','synthetic-signing-sentinel','synthetic-session-sentinel'];
  async function next(cursor){
    const res=await post(cursor);
    const reply=await res.json();
    if(!res.ok)throw Error(reply.error+'@'+reply.phase);
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    for(const sentinel of sentinels)assert(!JSON.stringify(reply).includes(sentinel));
    return reply;
  }
  // Exercise native pagination without loading these regenerable cache bodies.
  const caches=Array.from({length:129},(_,i)=>'delivery/v1/'+hash('synthetic-cache-'+i)+'.json');
  for(let i=0;i<caches.length;i+=8)await Promise.all(caches.slice(i,i+8).map(k=>source.bucket.put(k,'{}',{httpMetadata:{contentType:'application/json'}})));
  async function exhaust(cursor){
    let reply;
    do{reply=await next(cursor);cursor=reply.next;}while(cursor);
    return reply;
  }
  let paginated=await next(null);paginated=await next(paginated.next);
  assert.equal(counts.maxLists,1);
  await source.bucket.delete(caches);
  await assert.rejects(exhaust(paginated.next),/OBS_SOURCE_CHANGED/);
  const start=await next(null);
  assert.equal(start.page,null);assert(start.id);
  await failure(await post(start.next+'x'),409,'OBS_CONTINUATION');
  await failure(await post(start.next,staff),403,'OBS_OWNER');
  const newerSession=await source.cookie('frank',sample.password);
  await failure(await post(start.next,newerSession),409,'OBS_CONTINUATION');
  const revokedStart=await (await ok(await post(null,newerSession))).json();
  await source.db.prepare('INSERT INTO process_revoked_sessions VALUES(?,?,?)').bind(hash(newerSession.slice(newerSession.indexOf('=')+1)),Date.now()+3600000,Date.now()).run();
  await failure(await post(revokedStart.next,newerSession),401,'OBS_LOGIN');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify({...policy,expires:Date.now()-1})});
  await failure(await post(start.next),404,'OBS_DISABLED');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify({...policy,project:'appgprj_other'})});
  await failure(await post(),404,'OBS_DISABLED');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify({...policy,destination:'private-offline-other'})});
  await failure(await post(start.next,owner,{'X-Observation-Destination':'private-offline-other'}),409,'OBS_CONTINUATION');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify(policy)});
  const retry1=await next(start.next),retry2=await next(start.next);
  assert.deepEqual([retry1.id,retry1.page],[retry2.id,retry2.page]);
  const privateDir=path.join(folder,'owner-files');await fs.mkdir(privateDir,{mode:0o700});
  const receive=requestPage=>receiveObservation({requestPage,project:source.project,origin:source.origin,program,destination,privateDirectory:privateDir});
  const independent=Buffer.concat([jpeg,Buffer.from('detached image')]),photoId=hash(independent);
  await source.bucket.put('routine-equipment/photos/'+photoId,independent,{httpMetadata:{contentType:'image/jpeg'}});
  await assert.rejects(exhaust(start.next),/OBS_SOURCE_CHANGED/);
  const inventory=await next(null),initial=await next(inventory.next),current=await next(initial.next);
  assert.equal(current.page.table,'shared_state');
  // Change a D1 row after it has been read; R2 is identical at every page.
  await source.db.prepare('UPDATE shared_state SET revision=revision+1 WHERE id=1').run();
  await failure(await post(initial.next),409,'OBS_SOURCE_CHANGED');
  let first=true;
  await assert.rejects(receive(cursor=>{if(first){first=false;return current;}return next(cursor);}),/OBS_SOURCE_CHANGED@verify/);
  assert.deepEqual(await fs.readdir(privateDir),[]);
  const missing='mold-inspection/photos/'+sample.oldId;
  await source.bucket.delete(missing);
  await assert.rejects(receive(next),/BACKUP_REFERENCE_MISSING@rows/);
  assert.deepEqual(await fs.readdir(privateDir),[]);
  await source.bucket.put(missing,sample.oldImage,{httpMetadata:{contentType:'image/jpeg'}});
  await source.config({OBS_TEST_FAULT:attachmentPath});
  await assert.rejects(receive(next),/OBS_READ_FAILED@members/);
  assert.deepEqual(await fs.readdir(privateDir),[]);
  await source.config({OBS_TEST_FAULT:''});
  await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind('out-of-scope',9,'{"unknownModule":"private sentinel"}','synthetic','employee','2026-01-01').run();
  await assert.rejects(receive(next),/OBS_MODULE_SCOPE@rows/);
  assert.deepEqual(await fs.readdir(privateDir),[]);
  await source.db.prepare('DELETE FROM state_backups WHERE id=?').bind('out-of-scope').run();
  await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind('large-row',9,JSON.stringify({publishedProcess:'x'.repeat(1024**2)}),'synthetic','employee','2026-01-01').run();
  let bigRow=await next(null);
  while(bigRow.next&&bigRow.page?.row?.id!=='large-row')bigRow=await next(bigRow.next);
  assert.equal(JSON.parse(bigRow.page.row.values).publishedProcess.length,1024**2);
  await source.db.prepare('DELETE FROM state_backups WHERE id=?').bind('large-row').run();

  const scale=process.env.OBSERVATION_SCALE==='1',expectedLeaves=scale?await addLargeHistory(source,sample,124):new Map();
  const bigPhoto=Buffer.concat([jpeg,Buffer.alloc(5*1024**2,71)]),bigKey='routine-equipment/photos/'+hash(bigPhoto);
  if(scale){
    // Original V150 corpus plus 520 independently addressed business members.
    for(let i=0;i<1005;i+=16)await Promise.all(Array.from({length:Math.min(16,1005-i)},async(_,j)=>{
      const text=JSON.stringify({fixture:i+j});await source.bucket.put('state-records/v1/'+hash(text)+'.json',text,{httpMetadata:{contentType:'application/json'}});
    }));
    const assets=[];
    for(let i=0;i<520;i+=16)assets.push(...await Promise.all(Array.from({length:Math.min(16,520-i)},async(_,j)=>{
      const bytes=Buffer.concat([jpeg,Buffer.from('indexed-business-photo-'+(i+j))]),sha256=hash(bytes),key='company-assets/objects/'+sha256;
      await source.bucket.put(key,bytes,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{sha256}});
      return {key,sha256,bytes:bytes.length,contentType:'image/jpeg',path:'/process/iqc-media/fixture-'+(i+j)+'.jpeg',permissions:['equipment.view']};
    })));
    await source.bucket.put('company-assets/index.json',JSON.stringify({format:'PROCESS_OS_COMPANY_ASSETS_V1',assets}),{httpMetadata:{contentType:'application/json'}});
    const history={publishedProcess:JSON.stringify({savedEvidence:assets.map(a=>a.key)})};
    await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind('retained-index-links',8,JSON.stringify(history),'synthetic','employee','2026-01-01').run();
  }
  await source.bucket.put(bigKey,bigPhoto,{httpMetadata:{contentType:'image/jpeg'}});
  if(!scale){
    let reply=await next(null);
    while(reply.next&&reply.page?.kind!=='media-range')reply=await next(reply.next);
    assert.equal(reply.page.offset,0);
    await source.bucket.put(bigKey,bigPhoto,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{createdBy:'employee'}});
    await assert.rejects(next(reply.next),/OBS_SOURCE_CHANGED@members/);
    const wrong=Buffer.from(bigPhoto);wrong[wrong.length-1]^=1;
    await source.bucket.put(bigKey,wrong,{httpMetadata:{contentType:'image/jpeg'}});
    await assert.rejects(receive(next),/BACKUP_MEDIA_HASH@members/);
    assert.deepEqual(await fs.readdir(privateDir),[]);
    await source.bucket.put(bigKey,bigPhoto,{httpMetadata:{contentType:'image/jpeg'}});
  }
  // Drive the real standalone page. Chromium writes to its local, origin-
  // private test directory. No picker, cookie or storage is connected to TEST.
  const {chromium}=await import('playwright');
  const nativePicker=process.env.OBSERVATION_NATIVE_PICKER==='1',pickerParent=path.join(folder,'private-locations'),picked=path.join(pickerParent,'picked-directory');
  await fs.mkdir(picked,{recursive:true,mode:0o700});
  const pickerConfig=path.join(folder,'native-picker-config');
  if(nativePicker){
    for(const version of ['gtk-3.0','gtk-4.0']){
      const config=path.join(pickerConfig,version);await fs.mkdir(config,{recursive:true,mode:0o700});
      await fs.writeFile(path.join(config,'bookmarks'),pathToFileURL(pickerParent).href+' CAPTURE\n',{mode:0o600});
    }
  }
  const launch={headless:!nativePicker,...(nativePicker?{env:{...process.env,XDG_CONFIG_HOME:pickerConfig}}:{}),...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--disable-background-networking','--force-renderer-accessibility','--lang=en-US']};
  const instance=nativePicker?await chromium.launchPersistentContext(path.join(folder,'browser-profile'),{...launch,serviceWorkers:'block'}):await chromium.launch(launch);
  const capturePath=path.join(folder,'observed.capture');
  let diskPath=capturePath,diskFault=false,writableDir;
  let browserCalls=0,jobId,discarded=0,rangePages=0,rangeBytesSeen=0,lastSavedSteps=0;
  const began=performance.now();let captureMs;
  try{
    const context=nativePicker?instance:await instance.newContext({serviceWorkers:'block'});
    const split=owner.indexOf('=');
    await context.addCookies([{name:owner.slice(0,split),value:owner.slice(split+1),url:source.origin,secure:true,httpOnly:true}]);
    const seen=[];
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());seen.push([req.method(),url.pathname]);
      if(url.origin!==source.origin||url.pathname!==endpoint)return route.abort();
      const incoming=await req.allHeaders();
      const result=await observed(req.method(),url.pathname,{cookie:incoming.cookie||'',headers:incoming});
      const raw=Buffer.from(await result.arrayBuffer());
      if(req.method()==='POST'&&result.ok){
        const reply=JSON.parse(raw);jobId??=reply.id;assert.equal(reply.id,jobId);
        if(reply.page?.kind==='media-range'){
          assert.equal(reply.page.digest,hash(Buffer.from(reply.page.body,'base64')));
          if(reply.page.offset===512*1024&&discarded<3){discarded++;return route.abort('failed');}
          rangePages++;rangeBytesSeen+=Buffer.from(reply.page.body,'base64').length;
        }
      }
      await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:raw});
    });
    if(!nativePicker)await context.addInitScript(()=>{window.showDirectoryPicker=()=>navigator.storage.getDirectory();});
    const page=await context.newPage();
    async function choose(mode='choose'){
      if(!nativePicker){await page.locator('#start').click();return;}
      const action=promisify(execFile)('/usr/bin/python3',['tests/observation-native-picker.py',mode,picked],{timeout:40000});
      const [driver]=await Promise.all([action,page.locator('#start').click()]);
      if(driver.stdout)console.log(driver.stdout.slice(-2400));
      if(mode==='choose')await page.waitForFunction(()=>!document.querySelector('#status').textContent.startsWith('請選擇'),null,{timeout:25000});
    }
    await page.goto(source.origin+endpoint);await page.getByRole('button').waitFor();
    assert.deepEqual(seen,[['GET',endpoint]]);
    if(nativePicker){
      await choose('cancel');
      await page.getByText(/PICKER_CANCELLED/).waitFor();
      assert.deepEqual(seen,[['GET',endpoint]]);assert.deepEqual(await fs.readdir(picked),[]);
    }
    await choose();
    await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.includes('未完成'),null,{timeout:240000});
    assert.equal(discarded,3,JSON.stringify({status:await page.locator('#status').textContent(),requests:seen.length,selectedDirectoryEntries:nativePicker?(await fs.readdir(picked)).length:null}));
    if(nativePicker&&await page.locator('#status').textContent().then(v=>v.includes('PICKER_UNAVAILABLE')))throw Error('native directory permission denied');
    const saved=nativePicker?JSON.parse(await fs.readFile(path.join(picked,(await fs.readdir(picked)).find(k=>k.startsWith('.process-observation-')),'checkpoint'),'utf8')):await page.evaluate(async()=>{
      const root=await navigator.storage.getDirectory();
      for await(const [k,h] of root.entries())if(k.startsWith('.process-observation-')){
        const s=JSON.parse(await(await(await h.getFileHandle('checkpoint')).getFile()).text());
        return {id:s.id,steps:s.steps,segments:s.segments};
      }
    });
    assert.equal(saved.id,jobId);assert(saved.steps>=8&&saved.segments>0);lastSavedSteps=saved.steps;
    const beforeReload=seen.length;await page.reload();await page.locator('#start').waitFor();
    assert.deepEqual(seen.slice(beforeReload),[['GET',endpoint]]);
    if(nativePicker){
      const name=(await fs.readdir(picked)).find(k=>k.startsWith('.process-observation-'));
      writableDir=path.join(picked,name);
      // Block writes to this already verified private workspace, while
      // leaving its existing checkpoint and immutable segments readable.
      await fs.chmod(writableDir,0o500);
      await assert.rejects(fs.writeFile(path.join(writableDir,'test-write-probe'),'x',{flag:'wx'}),{code:'EACCES'});
    }
    const beforeDiskRetry=seen.length;
    await choose();
    if(nativePicker){
      await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('未完成'),null,{timeout:240000});
      const status=await page.locator('#status').textContent();
      const attempted=seen.slice(beforeDiskRetry).filter(([m])=>m==='POST').length;
      assert(attempted>0&&/LOCAL_WRITE_DENIED|LOCAL_OR_NETWORK_FAILURE/.test(status),JSON.stringify({status,attempted,steps:saved.steps,entries:(await fs.readdir(picked)).length}));
      diskFault=true;assert(!(await fs.readdir(picked)).some(k=>k.endsWith('.capture')));
      await fs.chmod(writableDir,0o700);
      const cp=JSON.parse(await fs.readFile(path.join(writableDir,'checkpoint'),'utf8'));assert.equal(cp.id,jobId);
      await page.reload();await choose();
    }
    await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.includes('待離線驗證'),null,{timeout:240000});
    if(nativePicker){
      const captures=(await fs.readdir(picked)).filter(k=>k.endsWith('.capture'));assert.equal(captures.length,1);
      diskPath=path.join(picked,captures[0]);assert((await fs.stat(diskPath)).isFile());
    }else{
    const download=page.waitForEvent('download');
    await page.evaluate(async()=>{
      const root=await navigator.storage.getDirectory();
      for await(const [name,f] of root.entries())if(name.endsWith('.capture')){
        const link=document.createElement('a');link.href=URL.createObjectURL(await f.getFile());link.download=name;link.click();return;
      }
      throw Error('capture missing');
    });
    await(await download).saveAs(capturePath);
    }
    captureMs=Math.round(performance.now()-began);
    assert(seen.every(([m,p])=>(m==='POST'||m==='GET')&&p===endpoint));browserCalls=seen.length;
  }finally{if(writableDir)await fs.chmod(writableDir,0o700).catch(()=>{});await instance.close();}
  const optionsFile={project:source.project,origin:source.origin,program,destination,privateDirectory:privateDir};
  if(!scale){
  const text=await fs.readFile(diskPath,'utf8');
  assert(!text.includes('X-Observation-Continuation')&&!text.includes(owner));
  for(const sentinel of sentinels)assert(!text.includes(sentinel));
  const lines=text.trimEnd().split('\n');
  const broken=path.join(folder,'damaged.capture');
  await fs.writeFile(broken,lines.slice(0,-1).join('\n')+'\n');
  await assert.rejects(receiveObservationFile(broken,optionsFile),/OBS_INCOMPLETE/);
  await fs.writeFile(broken,lines.slice(1).join('\n')+'\n');
  await assert.rejects(receiveObservationFile(broken,optionsFile),/OBS_RECEIPT/);
  assert.deepEqual(await fs.readdir(privateDir),[]);
  }
  const landed=createHash('sha256');
  for await(const bytes of createReadStream(diskPath))landed.update(bytes);
  const diskDigest=landed.digest('hex');
  const output=await receiveObservationFile(diskPath,optionsFile);
  assert.deepEqual(output.receipt.captureFile,{bytes:(await fs.stat(diskPath)).size,sha256:diskDigest});
  const stored=path.join(output.directory,'observed.backup'),receipt=JSON.parse(await fs.readFile(path.join(output.directory,'receipt.json')));
  const storedHash=createHash('sha256');for await(const block of createReadStream(stored))storedHash.update(block);
  assert.equal(receipt.fileSha256,storedHash.digest('hex'));assert.equal(receipt.cutCertified,false);
  const opened=await openArchive(new Response(createReadStream(stored)).body),manifest=opened.manifest;
  await opened.close();
  assert.equal(receipt.id,jobId);assert(rangePages>=11&&rangeBytesSeen>=bigPhoto.length);
  if(!scale){const data=await fs.readFile(stored);for(const text of sentinels)assert(!data.includes(text));}
  assert(manifest.media.some(item=>item.key==='routine-equipment/photos/'+photoId));
  assert(manifest.media.some(item=>item.key===bigKey&&item.sha256===hash(bigPhoto)));
  assert.equal(manifest.tables.state_backups.length,4+expectedLeaves.size+Number(scale));
  if(scale){assert.equal(receipt.assetIndexEntries,520);assert(receipt.sourceObjects>=1277&&manifest.media.length>512&&receipt.fileBytes>=141000000);}
  const targetName='observationtarget',origin='https://'+targetName+'.synthetic.invalid',project='appgprj_synthetic_'+targetName;
  const fingerprint=secret(),bootstrap=secret(),password=secret();
  const target=await isolated(t,targetName,{PROCESS_BACKUP_FRESH_PROJECT_ID:project,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,
    PROCESS_IMPORT_MANIFEST_SHA256:receipt.manifestSha256,PROCESS_IMPORT_TARGET_FINGERPRINT:fingerprint,PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',
    PROCESS_OWNER_BOOTSTRAP_SECRET:bootstrap,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:project,targetFingerprint:fingerprint,checkedAt:new Date().toISOString(),reference:'isolated',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await target.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:bootstrap,password,confirmation:password}}));
  await target.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const cookie=await target.cookie('frank',password);
  const options={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh','X-Backup-Confirm-Site':origin};
  const transfer=async action=>target.send(api+action,{method:'POST',cookie,body:createReadStream(stored),headers:options});
  const preview=await (await ok(await transfer('preview'))).json();
  assert.equal(preview.digest,receipt.manifestSha256);options['X-Backup-Confirmation']=preview.confirmation;
  assert((await (await ok(await transfer('restore'))).json()).restored);
  for(const item of [...manifest.media,...manifest.frames]){
    assert.equal(hash(Buffer.from(await(await target.bucket.get(item.key)).arrayBuffer())),item.sha256??item.key.split('/').pop().slice(0,-5));
  }
  for(const [key,text] of Object.entries(manifest.documents))assert.equal(await(await target.bucket.get(key)).text(),text);
  if(scale)assert.equal(JSON.parse(await(await target.bucket.get('company-assets/index.json')).text()).assets.length,520);
  const histories=(await target.db.prepare('SELECT * FROM state_backups ORDER BY id').all()).results;
  assert.deepEqual(histories,manifest.tables.state_backups);
  for(const row of histories.filter(r=>expectedLeaves.has(r.id))){
    const root=JSON.parse(row.values).__processR2,outer=JSON.parse(await(await target.bucket.get(root.key)).text());
    const leaf=JSON.parse(outer.moldInspectionLedger).docs[0].__immutableBody;
    assert.equal(hash(await(await target.bucket.get(leaf.key)).text()),expectedLeaves.get(row.id));
  }
  for(const table of ['web_feedback_store','access_events','access_event_exports']){
    assert.deepEqual((await target.db.prepare('SELECT * FROM '+table+' ORDER BY id').all()).results,manifest.tables[table]);
  }
  const currentRow=await target.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first(),values=JSON.parse(currentRow.values);
  const accounts=JSON.parse(values.platformUsers);
  assert.equal(accounts.find(u=>u.id==='inactive').enabled,false);
  assert.equal(accounts.find(u=>u.id==='employee').accessOverrides['equipment.edit'],true);
  const flow=JSON.parse(await(await target.bucket.get(values.__processRecords.values.publishedProcess.key)).text());
  assert.equal(flow.workflow.saved.id,'saved');assert.equal(flow.workflow.cases[0].status,'pending');
  assert.equal(flow.history[0].actor.id,'inactive');
  assert.equal(JSON.parse(await(await target.bucket.get(flow.workflow.working.__immutableBody.key)).text()).id,'work');
  await failure(await target.send(endpoint,{cookie}),404,'OBS_DISABLED');
  await refused(await target.login('employee',sample.password),401);
  const row=await target.db.prepare('SELECT * FROM shared_state').first(),newPassword=secret();
  await ok(await target.send('/api/user-access',{cookie,method:'POST',body:{action:'password',id:'employee',baseRevision:row.revision,password:newPassword,confirmation:newPassword}}));
  const employee=await target.cookie('employee',newPassword);
  assert.deepEqual(Buffer.from(await(await ok(await target.send('/api/routine-equipment/photo?id='+photoId,{cookie:employee}))).arrayBuffer()),independent);
  await refused(await target.send(api+'status',{cookie:employee}),403);
  t.diagnostic(JSON.stringify({sourceRoute:counts,browserRequests:browserCalls,offlineSteps:receipt.receiverSteps,coveragePages:receipt.pages,history:histories.length,nativePicker,diskFault,sourceObjects:receipt.sourceObjects,assetIndexEntries:receipt.assetIndexEntries,captureFile:receipt.captureFile,fileSha256:receipt.fileSha256,manifestSha256:receipt.manifestSha256,bytes:receipt.fileBytes,media:manifest.media.length,frames:manifest.frames.length,captureMs,lastSavedSteps,discarded,rangePages,rangeBytesSeen}));
});
