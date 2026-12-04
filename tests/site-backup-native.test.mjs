// All HTTP calls run in workerd against two disposable D1/R2 pairs. The
// production route modules are bundled verbatim with independent synthetic Site IDs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {denyLocalWorkerOutbound} from '../lib/local-worker-outbound.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const secret=()=>randomBytes(32).toString('hex');
const program='7'.repeat(40);
const routeFiles=['site-backup','process-bootstrap','snapshots','user-access','platform-login','setup/owner','routine-equipment/photo','piece-calibration/photo','mold-inspection/photo','tooling/photo'];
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
async function isolated(t,name,bindings={},pause){
  const project='appgprj_synthetic_'+name,origin='https://'+name+'.synthetic.invalid';
  const imports=routeFiles.map((r,i)=>'import * as r'+i+' from "./app/api/'+r+'/route.ts";').join('\n');
  const entry=imports+'\nimport {GET as companyAsset} from "./app/process/iqc-media/[...asset]/route.ts";\nimport {proxy} from "./proxy.ts";\nimport {problemZip} from "./lib/problem-export.ts";\nimport {encodeRecordValues} from "./lib/state-records.ts";'+
    'const routes={'+routeFiles.map((r,i)=>JSON.stringify('/api/'+r)+':r'+i).join(',')+'};'+
    'export default {async fetch(req,env){const p=new URL(req.url).pathname;'+
    'if(p==="/synthetic/report")return new Response((await problemZip(await req.json(),"access",new Set(),()=>{throw Error("unexpected image")})).bytes);'+
    'if(p==="/synthetic/encode")return new Response(await encodeRecordValues(env.STATE_ARCHIVE,await req.json()));'+
    'const refused=await proxy(req);if(refused)return refused;if(p.startsWith("/process/iqc-media/")&&req.method==="GET")return companyAsset(req);return routes[p]?.[req.method]?.(req)??new Response(null,{status:404});}}';
  const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',target:'es2022',external:['cloudflare:workers','node:*'],write:false,logLevel:'silent',
    plugins:[{name:'synthetic-site-id',setup(b){b.onLoad({filter:/[\\/]\.openai[\\/]hosting\.json$/},()=>({loader:'json',contents:JSON.stringify({project_id:project,d1:'DB',r2:'STATE_ARCHIVE'})}));}},...(pause?[pausePhotoBody()]:[])]});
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
    return mf.dispatchFetch(origin+route,{method,redirect:'manual',headers:outgoing,...(body===undefined?{}:{body:typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body)})});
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
  const eventId='event-'+randomUUID(),reportId='AE-'+randomUUID(),now=new Date().toISOString();
  const report=Buffer.from(await (await ok(await source.send('/synthetic/report',{method:'POST',body:[{id:eventId,version:1,data:{id:eventId,actor:'employee'},images:[]}]}))).arrayBuffer());
  await source.db.prepare('INSERT INTO access_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(eventId,'employee','equipment',randomUUID(),'edit',1,now,now,'unknown',null,'open',1,'[]','[]','[]').run();
  await source.db.prepare('INSERT INTO access_event_exports VALUES (?,?,?,?,?,?,?,?,?,?)').bind(reportId,'employee',randomUUID(),hash(report),now,'["equipment"]',JSON.stringify([eventId]),1,report.length,hash(report)).run();
  await source.bucket.put('access-events/v1/exports/'+reportId+'.zip',report,{httpMetadata:{contentType:'application/zip'}});
  return {password,docId,oldId,oldImage,values,reportId,checkpointKey};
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
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==dst.origin)return route.abort();
      if(['/process/site-backup.css','/process/site-backup.mjs'].includes(url.pathname)){
        return route.fulfill({body:await fs.readFile('public'+url.pathname),contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript'});
      }
      const headers=await request.allHeaders(),response=await dst.send(url.pathname+url.search,{method:request.method(),cookie:headers.cookie,headers,body:request.postDataBuffer()??undefined});
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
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
    return await response.json();
  }finally{await browser.close();}
}
await test('owner desktop file round trip through independent workerd D1/R2, current staff login and real permitted/forbidden requests',async t=>{
  const src=await isolated(t,'source'),sample=await seed(src),owner=await src.cookie('frank',sample.password),manager=await src.cookie('manager',sample.password);
  const direct='/api/process-bootstrap?system=process&view=data&dataTab=site-backup';
  const boot=await (await ok(await src.send(direct,{cookie:owner}))).json();
  assert.equal(boot.features.siteBackup,true);assert.equal(boot.destination.dataTab,'site-backup');
  await refused(await src.send(direct,{cookie:manager}),403);
  for(const action of ['page','status','export','preview','restore']){
    const method=['page','status'].includes(action)?'GET':'POST';
    await refused(await src.send(api+action,{method,cookie:manager}),403,'BACKUP_OWNER_REQUIRED');
  }
  await refused(await src.send('/api/snapshots?action=export',{cookie:manager}),403);
  await refused(await src.send(api+'status'),401);
  await src.config({PROCESS_IMPORT_OWNER_ID:''});
  await refused(await src.send(api+'status',{cookie:owner}),403);await refused(await src.send(direct,{cookie:owner}),403);
  await src.config({PROCESS_IMPORT_OWNER_ID:'frank'});
  const exportFile=()=>src.send(api+'export',{method:'POST',cookie:owner});
  await src.db.prepare('CREATE TABLE unrecognized_business_table (id INTEGER PRIMARY KEY)').run();
  await refused(await exportFile(),409,'BACKUP_UNKNOWN_TABLE');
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
  const out=await ok(await exportFile()),digest=out.headers.get('X-Backup-Manifest'),data=Buffer.from(await out.arrayBuffer());
  assert.equal(data.includes(Buffer.from('synthetic-excluded')),false);assert.equal(data.includes(Buffer.from(sample.password)),false);assert.equal(data.includes(Buffer.from('passwordHash')),false);assert.equal(data.includes(Buffer.from('authEpoch')),false);
  const post=(site,actor,action,mode,file=data,extra={})=>site.send(api+action,{method:'POST',cookie:actor,body:file,headers:{'Content-Type':'application/octet-stream','X-Backup-Mode':mode,...extra}});
  assert.equal((await (await ok(await post(src,owner,'preview','same-site'))).json()).restorable,false);
  await src.config({PROCESS_PROGRAM_COMMIT:'8'.repeat(40)});
  await refused(await post(src,owner,'preview','same-site'),409,'BACKUP_COMPATIBILITY');
  await src.config({PROCESS_PROGRAM_COMMIT:program});
  await refused(await post(src,owner,'restore','same-site'),409,'BACKUP_SAME_SITE_DISABLED');
  await refused(await post(src,owner,'restore','fresh'),409,'BACKUP_FRESH_DISABLED');
  await refused(await post(src,owner,'restore',''),409,'BACKUP_MODE_REQUIRED');
  const freshId='appgprj_synthetic_target',bootstrapKey=secret(),newOwner=secret();
  const dst=await isolated(t,'target',{PROCESS_BACKUP_FRESH_PROJECT_ID:freshId,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:'https://target.synthetic.invalid',PROCESS_IMPORT_MANIFEST_SHA256:digest,PROCESS_IMPORT_TARGET_FINGERPRINT:secret(),
    PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:bootstrapKey,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString()});
  await ok(await dst.send('/api/setup/owner',{method:'POST',body:{bootstrapKey,password:newOwner,confirmation:newOwner}}));
  await dst.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const frank=await dst.cookie('frank',newOwner);
  await refused(await dst.send(direct,{cookie:frank}),503);
  await ok(await dst.send(api+'page',{cookie:frank}));
  const headers={'X-Backup-Confirm-Site':dst.origin};
  await refused(await post(dst,frank,'preview','fresh'),413,'BACKUP_TARGET_CAPACITY');
  await dst.config({PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:freshId,targetFingerprint:dst.values.PROCESS_IMPORT_TARGET_FINGERPRINT,checkedAt:new Date().toISOString(),reference:'disposable-fixture',d1AvailableBytes:1e8,r2AvailableBytes:2e9})});
  await refused(await post(dst,frank,'restore','fresh',data,headers),409,'BACKUP_PREVIEW_REQUIRED');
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
  await refused(await post(dst,frank,'restore','fresh',data,headers),409,'BACKUP_TARGET_OCCUPIED');
  const stored=JSON.parse((await dst.db.prepare('SELECT "values" FROM shared_state').first()).values),accounts=JSON.parse(stored.platformUsers);
  assert.equal(accounts.find(u=>u.id==='frank').name,'frank');assert.equal(accounts.find(u=>u.id==='employee').passwordHash,undefined);
  assert.equal(accounts.find(u=>u.id==='inactive').enabled,false);
  const restoredAccount=await dst.bucket.get(stored.__processRecords.values.platformUsers.key);assert.equal(await restoredAccount.text(),stored.platformUsers);
  const historical=await dst.db.prepare('SELECT * FROM state_backups').first();assert.equal(historical.actor,'employee');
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
