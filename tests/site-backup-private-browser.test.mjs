import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {nativeFixture} from './observation-authenticated-fixture.mjs';
import {addMixedFixture} from './observation-mixed-fixture.mjs';
import {openArchive} from '../lib/site-backup-format.mjs';
import {privateFileApproval,privateFilePath} from '../lib/site-backup-observation-approval.mjs';

test('private browser, live owner pages to exact-file blank restore',async t=>{
  const startTime=performance.now(),scale=process.env.PRIVATE_FILE_SCALE==='1'||process.env.OBSERVATION_CIPHER_SCALE==='1';
  const {isolated,seed,secret,hash,jpeg,program,api,ok}=await nativeFixture(t,true);
  const src=await isolated(t,'encryptedobs',{},undefined,false,true),sample=await seed(src);
  const dest='private-offline-dot-receiver',headers={'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':dest};
  async function call(method,cookie,h={}){
    const res=await src.send(privateFilePath,{method,cookie,headers:{...headers,...h}});
    const stats=await(await src.send('/synthetic/obs-stats')).json();
    assert.deepEqual([stats.writes,stats.dbWrites,stats.objectWrites,stats.cacheWrites],[0,0,0,0]);
    assert.match(res.headers.get('cache-control')||'',/no-store/);return res;
  }
  const [owner,staff,admin]=await Promise.all(['frank','employee','manager'].map(id=>src.cookie(id,sample.password)));
  assert.equal((await call('GET',owner)).status,404);
  const enabled={PROCESS_BACKUP_PRIVATE_FILE_ENABLED:'1'};
  assert.equal(privateFileApproval(enabled,'other',src.origin),null);
  assert.equal(privateFileApproval(enabled,src.project,'https://other.invalid'),null);
  await src.config(enabled);
  for(const [cookie,status] of [['',401],[staff,403],[admin,403]])for(const method of ['GET','POST'])assert.equal((await call(method,cookie)).status,status);
  for(const h of [{Origin:'https://wrong.invalid'},{'X-Observation-Destination':'other'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await call('POST',owner,h)).status,403);
  const first=await(await ok(await call('POST',owner))).json(),cont={'X-Observation-Continuation':first.next};
  const newLogin=await src.cookie('frank',sample.password);
  assert.equal((await call('POST',newLogin,cont)).status,409);
  assert.equal((await call('POST',admin,cont)).status,403);
  await src.db.prepare('INSERT INTO process_revoked_sessions VALUES(?,?,?)').bind(hash(owner.slice(owner.indexOf('=')+1)),Date.now()+3600000,Date.now()).run();
  assert.equal((await call('POST',owner,cont)).status,401);
  const identityRow=await src.db.prepare('SELECT "values" AS v FROM shared_state WHERE id=1').first();
  const revokedUsers=JSON.parse(sample.values.platformUsers).map(user=>user.id==='frank'?{...user,enabled:false}:user);
  const inactive=await(await ok(await src.send('/synthetic/encode',{method:'POST',body:{...sample.values,platformUsers:JSON.stringify(revokedUsers)}}))).text();
  await src.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(inactive).run();
  assert.equal((await call('POST',newLogin)).status,403);
  await src.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(identityRow.v).run();
  await src.config({OBS_TEST_CLOCK_MS:9*3600000});assert.equal((await call('POST',newLogin)).status,401);await src.config({OBS_TEST_CLOCK_MS:0});
  assert.equal((await src.send('/api/site-backup-observation',{cookie:newLogin})).status,404);
  const spot=new Map();
  await addMixedFixture(src,jpeg,scale);
  for(let i=0;i<(scale?9:1);i++){
    const raw=Buffer.concat([jpeg,Buffer.alloc(scale?16*1024**2:1024,i)]);
    const key='routine-equipment/photos/'+hash(raw);await src.bucket.put(key,raw,{httpMetadata:{contentType:'image/jpeg'}});spot.set(key,hash(raw));
  }
  const dir=await fs.mkdtemp('/tmp/private-v2-proof-');t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const local=await fs.mkdtemp(path.resolve('.synthetic-private-browser-'));t.after(()=>fs.rm(local,{recursive:true,force:true}));
  const entry=path.join(local,'site-backup-private-browser.mjs');
  await fs.copyFile('scripts/site-backup-private-browser.mjs',entry);
  await build({entryPoints:['scripts/site-backup-observation-receiver.mjs'],outfile:path.join(local,'site-backup-observation-receiver.mjs'),bundle:true,platform:'node',format:'esm',logLevel:'silent'});
  const {collectPrivateFile,endpoint}=await import(entry);
  const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});t.after(()=>b.close());
  const context=await b.newContext({serviceWorkers:'block',acceptDownloads:false});
  const page=await context.newPage(),cdp=await context.newCDPSession(page);await cdp.send('Performance.enable');
  let revokeAtFinish=false,firstPage,firstResponse,began,count=0,peak=0,maxResponse=0,logBodies=0;
  page.on('console',msg=>{if(msg.type()==='log')logBodies++;});
  const signIn=await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import LoginClient from './app/login/login-client.tsx';createRoot(document.querySelector('main')).render(React.createElement(LoginClient,{initialSystem:'process',initialLine:'A'}))",resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==src.origin)return route.abort();
    if(u.pathname==='/login'&&req.method()==='GET')return route.fulfill({contentType:'text/html',body:'<main></main><script src="/synthetic/login-form.js"></script>'});
    if(u.pathname==='/synthetic/login-form.js')return route.fulfill({contentType:'application/javascript',body:signIn.outputFiles[0].text});
    if(u.pathname==='/api/platform-login'){
      const response=await src.send(u.pathname,{method:'POST',body:req.postData()});
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
    }
    if(u.pathname!==privateFilePath)return route.abort();
    const incoming=await req.allHeaders();
    if(revokeAtFinish&&incoming['x-observation-transfer-check']==='1'){
      const token=incoming.cookie.slice(incoming.cookie.indexOf('=')+1);
      await src.db.prepare('INSERT INTO process_revoked_sessions VALUES(?,?,?)').bind(hash(token),Date.now()+3600000,Date.now()).run();
    }
    const r=await call(req.method(),incoming.cookie||'',incoming);
    const bytes=Buffer.from(await r.arrayBuffer());maxResponse=Math.max(maxResponse,bytes.length);
    if(req.method()==='POST'){count++;firstResponse??=performance.now();if(!firstPage&&JSON.parse(bytes).page)firstPage=performance.now();}
    return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:bytes});
  });
  await page.goto(src.origin+'/login?next='+encodeURIComponent(privateFilePath));
  await page.locator('input[name="id"]').fill('frank');
  await page.locator('input[name="password"]').fill(sample.password);
  await page.locator('button[value="platform"]').click();
  await page.waitForURL(endpoint);
  let running=true;const snap=(async()=>{while(running){const m=await cdp.send('Performance.getMetrics');peak=Math.max(peak,m.metrics.find(d=>d.name==='JSHeapUsedSize').value);await new Promise(r=>setTimeout(r,100));}})();
  let result;
  try{const done=collectPrivateFile(page,dir,program);await page.waitForFunction(()=>!document.querySelector('button').disabled);
    began=performance.now();await page.locator('button').click();result=await done;
  }finally{running=false;await snap;}
  const captured=performance.now(),{receipt,directory}=result,file=path.join(directory,'observed.backup');
  assert.equal(receipt.cutCertified,false);assert.equal(receipt.archiveValidated,true);assert.equal(logBodies,0);
  assert.equal((await fs.stat(file)).mode&0o077,0);
  const digest=createHash('sha256');for await(const bytes of createReadStream(file))digest.update(bytes);
  assert.equal(digest.digest('hex'),receipt.fileSha256);
  const ar=await openArchive(new Response(createReadStream(file)).body),manifest=ar.manifest;await ar.close();
  const name='privateblank',project='appgprj_synthetic_'+name,origin='https://'+name+'.synthetic.invalid',key=secret(),boot=secret(),password=secret();
  const target=await isolated(t,name,{PROCESS_BACKUP_FRESH_PROJECT_ID:project,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,
    PROCESS_IMPORT_MANIFEST_SHA256:receipt.manifestSha256,PROCESS_IMPORT_TARGET_FINGERPRINT:key,PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:boot,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:project,targetFingerprint:key,checkedAt:new Date().toISOString(),reference:'isolated',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await target.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:boot,password,confirmation:password}}));
  await target.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const cookie=await target.cookie('frank',password),options={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh','X-Backup-Confirm-Site':origin};
  const post=async action=>(await ok(await target.send(api+action,{method:'POST',cookie,body:createReadStream(file),headers:options}))).json();
  const preview=await post('preview');assert.equal(preview.digest,receipt.manifestSha256);
  options['X-Backup-Confirmation']=preview.confirmation;assert((await post('restore')).restored);
  for(const item of manifest.media){const bytes=Buffer.from(await(await target.bucket.get(item.key)).arrayBuffer());assert.equal(hash(bytes),item.sha256);}
  for(const [key,h] of spot)assert(manifest.media.some(m=>m.key===key&&m.sha256===h));
  for(const k of ['mold-inspection/photos/'+sample.oldId,'piece-calibration/photos/'+sample.docId,'tooling/photos/'+sample.docId])assert(manifest.media.some(m=>m.key===k));
  assert.deepEqual((await target.db.prepare('SELECT * FROM state_backups ORDER BY id').all()).results,manifest.tables.state_backups);
  const restoredAt=performance.now();
  if(!scale){
    const refusedDir=await fs.mkdtemp(path.join(dir,'denied-'));
    await page.reload();revokeAtFinish=true;
    const stopped=assert.rejects(collectPrivateFile(page,refusedDir,program),/OWNER_READ_HTTP_401/);
    await page.locator('button').click();await stopped;
    assert.deepEqual(await fs.readdir(refusedDir),[]);
  }
  t.diagnostic(JSON.stringify({scale,bytes:receipt.fileBytes,sha256:receipt.fileSha256,media:manifest.media.length,histories:manifest.tables.state_backups.length,pages:receipt.pages,requests:count,firstResponseMs:Math.round(firstResponse-began),firstDataMs:Math.round(firstPage-began),clickToValidatedDiskMs:Math.round(captured-began),clickThroughBlankRestoreMs:Math.round(restoredAt-began),totalFixtureMs:Math.round(performance.now()-startTime),peakRendererJSHeap:peak,nodeHarnessMaxRssKiB:process.resourceUsage().maxRSS,maxResponse,sourceWrites:0}));
});
