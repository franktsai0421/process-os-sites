import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash,createPrivateKey} from 'node:crypto';
import {createServer} from 'node:http';
import {createDotJob,discardDotKey} from '../scripts/site-backup-dot-job.mjs';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {nativeFixture} from './observation-authenticated-fixture.mjs';
import {addMixedFixture} from './observation-mixed-fixture.mjs';
import {openArchive} from '../lib/site-backup-format.mjs';
import {privateFileApproval,privateFilePath} from '../lib/site-backup-observation-approval.mjs';

// Model the managed receiver's /tmp metadata without changing host permissions.
test('Dot receiver checks the real temporary parent before creating a private job', {skip:process.platform==='win32'}, async t=>{
  const uid=process.getuid(),rootOwner=uid+1,foreign=uid+2;
  let owner=uid,mode=0o755,real='/tmp',directory=true;
  const {lstat,realpath,stat}=fs;
  t.mock.method(fs,'stat',async (p,...args)=>p==='/'?{uid:rootOwner}:stat(p,...args));
  t.mock.method(fs,'lstat',async (p,...args)=>p==='/tmp'?{uid:owner,mode,isDirectory:()=>directory}:lstat(p,...args));
  t.mock.method(fs,'realpath',async (p,...args)=>p==='/tmp'?real:realpath(p,...args));
  const challenge='synthetic-local-directory-check-'.repeat(2);
  for(const [allowedOwner,allowedMode] of [[uid,0o755],[rootOwner,0o1777]]){
    owner=allowedOwner;mode=allowedMode;
    const job=await createDotJob(challenge);
    try{
      const dir=await lstat(job.directory),key=await lstat(path.join(job.directory,'transport.pem'));
      assert.equal(dir.uid,uid);assert.equal(dir.mode&0o777,0o700);
      assert(key.isFile());assert.equal(key.uid,uid);assert.equal(key.mode&0o777,0o600);assert.equal(key.nlink,1);
      const wrongKid=(job.kid[0]==='0'?'1':'0')+job.kid.slice(1);
      await assert.rejects(discardDotKey(job.directory,wrongKid),/OBS_JOB_IDENTITY/);
      await discardDotKey(job.directory,job.kid);
      assert.deepEqual(await fs.readdir(job.directory),[]);
    }finally{await fs.rm(job.directory,{recursive:true,force:true});}
  }
  const create=t.mock.method(fs,'mkdtemp',()=>assert.fail('untrusted parent reached job creation'));
  for(const [badOwner,badMode] of [[uid,0o775],[uid,0o757],[uid,0o777],[uid,0o1777],
    [rootOwner,0o755],[rootOwner,0o777],[foreign,0o755],[foreign,0o1777]]){
    owner=badOwner;mode=badMode;
    await assert.rejects(createDotJob(challenge),/OBS_PRIVATE_DIRECTORY/);
  }
  owner=uid;mode=0o755;real='/different';
  await assert.rejects(createDotJob(challenge),/OBS_PRIVATE_DIRECTORY/);
  real='/tmp';directory=false;
  await assert.rejects(createDotJob(challenge),/OBS_PRIVATE_DIRECTORY/);
  assert.equal(create.mock.callCount(),0);
});

test('private browser, live owner pages to exact-file blank restore',async t=>{
  const startTime=performance.now(),scale=process.env.PRIVATE_FILE_SCALE==='1'||process.env.OBSERVATION_CIPHER_SCALE==='1';
  const {isolated,seed,secret,hash,jpeg,program,api,ok}=await nativeFixture(t,true);
  const src=await isolated(t,'encryptedobs',{},undefined,false,true),sample=await seed(src);
  const dest='private-offline-dot-receiver',headers={'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':dest};
  async function call(method,cookie,h={},route=privateFilePath){
    const res=await src.send(route,{method,cookie,headers:{...headers,...h}});
    const body=await res.arrayBuffer();
    const stats=await(await src.send('/synthetic/obs-stats')).json();
    assert.deepEqual([stats.writes,stats.dbWrites,stats.objectWrites,stats.cacheWrites],[0,0,0,0]);
    assert.match(res.headers.get('cache-control')||'',/no-store/);return new Response(body,{status:res.status,headers:res.headers});
  }
  const [owner,staff,admin]=await Promise.all(['frank','employee','manager'].map(id=>src.cookie(id,sample.password)));
  assert.equal((await call('GET',owner)).status,404);
  const enabled={PROCESS_BACKUP_PRIVATE_FILE_ENABLED:'1'};
  assert.equal(privateFileApproval(enabled,'other',src.origin),null);
  assert.equal(privateFileApproval(enabled,src.project,'https://other.invalid'),null);
  await src.config(enabled);
  for(const [cookie,status] of [['',401],[staff,403],[admin,403]])for(const method of ['GET','POST'])assert.equal((await call(method,cookie)).status,status);
  for(const h of [{Origin:'https://wrong.invalid'},{'X-Observation-Destination':'other'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await call('POST',owner,h)).status,403);
  const challengeOf=async cookie=>{const html=await(await ok(await call('GET',cookie))).text();return html.match(/id="challenge">([-\w]+)</)[1];};
  const challenge=await challengeOf(owner),job=await createDotJob(challenge);
  t.after(()=>fs.rm(job.directory,{recursive:true,force:true}));
  const [spki,proof]=job.publicReply.split('.');
  const bind={'X-Job-Challenge':challenge,'X-Job-Recipient':spki,'X-Job-Proof':proof};
  await src.config({OBS_TEST_CLOCK_MS:6*60000});assert.equal((await call('POST',owner,bind)).status,409);await src.config({OBS_TEST_CLOCK_MS:0});
  const newLogin=await src.cookie('frank',sample.password);
  assert.equal((await call('POST',owner)).status,403);
  assert.equal((await call('POST',newLogin,bind)).status,409);
  const other=await createDotJob(challenge);t.after(()=>fs.rm(other.directory,{recursive:true,force:true}));
  assert.equal((await call('POST',owner,{...bind,'X-Job-Recipient':other.publicReply.split('.')[0]})).status,403);
  const issued=await ok(await call('POST',owner,bind)),cookie=issued.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly; Secure; SameSite=Strict/);
  const grant=cookie.split(';')[0],session=owner+'; '+grant;
  assert.equal((await call('POST',session,bind)).status,403);
  const first=await(await ok(await call('POST',session))).json(),cont={'X-Observation-Continuation':first.next};
  assert.equal((await call('POST',newLogin+'; '+grant,cont)).status,403);
  assert.equal((await call('POST',admin+'; '+grant,cont)).status,403);
  await src.config({OBS_TEST_CLOCK_MS:70*60000});assert.equal((await call('POST',session,cont)).status,200);await src.config({OBS_TEST_CLOCK_MS:0});
  const secondChallenge=await challengeOf(owner),second=await createDotJob(secondChallenge);
  t.after(()=>fs.rm(second.directory,{recursive:true,force:true}));
  const [sk,ps]=second.publicReply.split('.');
  const secondGrant=(await ok(await call('POST',owner,{'X-Job-Challenge':secondChallenge,'X-Job-Recipient':sk,'X-Job-Proof':ps}))).headers.get('set-cookie').split(';')[0];
  assert.equal((await call('POST',owner+'; '+secondGrant,cont)).status,409);
  await src.db.prepare('INSERT INTO process_revoked_sessions VALUES(?,?,?)').bind(hash(owner.slice(owner.indexOf('=')+1)),Date.now()+3600000,Date.now()).run();
  assert.equal((await call('POST',session,cont)).status,401);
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
  const signIn=await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import LoginClient from './app/login/login-client.tsx';createRoot(document.querySelector('main')).render(React.createElement(LoginClient,{initialSystem:'process',initialLine:'A'}))",resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
  await build({entryPoints:['scripts/site-backup-observation-parts.mjs'],outfile:path.join(local,'parts.mjs'),bundle:true,platform:'node',format:'esm',logLevel:'silent'});
  const {partDigest,receiveCipherParts}=await import(path.join(local,'parts.mjs'));
  let count=0,maxResponse=0,firstResponse,firstPage,began,peak=0,logBodies=0,loopOrigin;
  const server=createServer(async(req,res)=>{
    try{
      const pathname=new URL(req.url,loopOrigin).pathname;
      if(req.headers.host!==new URL(loopOrigin).host)return res.writeHead(403).end();
      if(req.method==='GET'&&pathname==='/login')return res.writeHead(200,{'Content-Type':'text/html'}).end('<main></main><script src="/synthetic-login.js"></script>');
      if(req.method==='GET'&&pathname==='/synthetic-login.js')return res.writeHead(200,{'Content-Type':'application/javascript'}).end(signIn.outputFiles[0].text);
      if(req.method==='POST'&&req.headers.origin!==loopOrigin)return res.writeHead(403).end();
      let response;
      if(pathname==='/api/platform-login'&&req.method==='POST'){
        let body='';for await(const b of req)body+=b;
        response=await src.send(pathname,{method:'POST',body});
      }else{
        if(![privateFilePath,privateFilePath+'/transfer/worker.js'].includes(req.url))return res.writeHead(404).end();
        const hh={...req.headers};if(hh.origin===loopOrigin)hh.origin=src.origin;
        response=await call(req.method,hh.cookie||'',hh,pathname);
      }
      const out=Object.fromEntries(response.headers),bytes=Buffer.from(await response.arrayBuffer());
      delete out['content-length'];
      if(out['content-security-policy'])out['content-security-policy']=out['content-security-policy'].replace('worker-src '+src.origin,'worker-src '+loopOrigin);
      if(req.method==='POST'&&pathname===privateFilePath&&response.ok&&!req.headers['x-job-proof']){
        const data=JSON.parse(bytes);
        assert(!Object.hasOwn(data,'page')&&!Object.hasOwn(data,'receipt'));
        if(data.frame){assert.match(data.frame,/^[\w-]+\.[\w-]+\.[\w-]+\.[\w-]+\.[\w-]+$/);firstPage??=performance.now();}
        count++;firstResponse??=performance.now();maxResponse=Math.max(maxResponse,bytes.length);
      }
      res.writeHead(response.status,out).end(bytes);
    }catch(e){t.diagnostic('Synthetic adapter '+req.method+' '+new URL(req.url,loopOrigin).pathname+' '+e.stack?.split('\n').slice(0,6).join(' '));res.writeHead(500).end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));loopOrigin='http://127.0.0.1:'+server.address().port;
  t.after(()=>{server.closeAllConnections();server.close();});
  const files=[],shared=await fs.mkdtemp(path.join(dir,'exchange-'));
  let id,chain,actual,firstDisk,verifyDelivery;
  {
    const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(()=>b.close());
    const context=await b.newContext({acceptDownloads:true});const page=await context.newPage();
    page.on('console',m=>{if(m.type()==='log')logBodies++;});
    await page.goto(loopOrigin+'/login?next='+encodeURIComponent(privateFilePath));
    await page.locator('input[name="id"]').fill('frank');await page.locator('input[name="password"]').fill(sample.password);
    await page.locator('button[value="platform"]').click();await page.waitForURL(loopOrigin+privateFilePath);
    assert.equal(await page.locator('#reply').isVisible(),false);await page.getByText('Dot 接收操作 / Điều khiển nhận của Dot',{exact:true}).click();
    actual=await createDotJob(await page.locator('#challenge').textContent());t.after(()=>fs.rm(actual.directory,{recursive:true,force:true}));
    await page.locator('#reply').fill(actual.publicReply);await page.locator('#bind').click();
    await page.getByText('Dot 接收資訊 / Thông tin nhận của Dot',{exact:true}).click();await page.getByText(actual.kid,{exact:true}).waitFor();began=performance.now();
    verifyDelivery=async()=>{
      if(!scale){
        await src.config({OBS_TEST_CLOCK_MS:9*3600000});await page.locator('#deliverycheck').click();
        await page.locator('#batchstatus').filter({hasText:'OBS_CONTINUATION'}).waitFor();assert.equal(await page.locator('#deliverystatus').textContent(),'');
        await src.config({OBS_TEST_CLOCK_MS:0});
      }
      await page.locator('#deliverycheck').click();await page.getByText('ID '+id+' · '+chain,{exact:true}).waitFor();
    };
    for(let i=0;i<128;i++){
      await page.locator('#batch').click();await page.locator('#batchsave').waitFor({timeout:180000});
      const event=page.waitForEvent('download');await page.locator('#batchsave').click();const download=await event;
      assert.equal(await download.failure(),null);
      const target=path.join(shared,download.suggestedFilename());await download.saveAs(target);
      firstDisk??=performance.now();files.push(target);const digest=await partDigest(target);await page.locator('#diskhash').fill(digest);if(!scale&&i===0){
        await src.config({OBS_TEST_CLOCK_MS:9*3600000});await page.locator('#ack').click();
        await page.locator('#batchstatus').filter({hasText:'OBS_CONTINUATION'}).waitFor();
        assert.equal(await page.locator('#batchproof').textContent(),'');await src.config({OBS_TEST_CLOCK_MS:0});
      }
      await page.locator('#ack').click();
      await page.waitForFunction(()=>!document.querySelector('#diskhash').value);
      peak=Math.max(peak,await page.evaluate(()=>performance.memory?.usedJSHeapSize||0));
      const receipt=await page.locator('#batchproof').textContent();
      if(receipt){[,id,chain]=/^ID ([a-f0-9]{32}) · [0-9]+ bytes · SHA-256 chain ([a-f0-9]{64})$/.exec(receipt);break;}
    }
  }
  const settings={privateDirectory:dir,id,chain,project:src.project,origin:src.origin,program,destination:dest,
    privateKey:createPrivateKey(await fs.readFile(path.join(actual.directory,'transport.pem')))};
  assert.equal((await fs.stat(actual.directory)).mode&0o777,0o700);
  assert.equal((await fs.stat(path.join(actual.directory,'transport.pem'))).mode&0o777,0o600);
  await assert.rejects(receiveCipherParts(files,{...settings,chain:'0'.repeat(64)}));
  if(files.length>1)await assert.rejects(receiveCipherParts([...files].reverse(),settings),/OBS_PART_ORDER/);
  await assert.rejects(receiveCipherParts(files,{...settings,privateKey:createPrivateKey(await fs.readFile(path.join(other.directory,'transport.pem')))}));
  const result=await receiveCipherParts(files,settings);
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
  const targetCookie=await target.cookie('frank',password),options={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh','X-Backup-Confirm-Site':origin};
  const post=async action=>(await ok(await target.send(api+action,{method:'POST',cookie:targetCookie,body:createReadStream(file),headers:options}))).json();
  const preview=await post('preview');assert.equal(preview.digest,receipt.manifestSha256);
  options['X-Backup-Confirmation']=preview.confirmation;assert((await post('restore')).restored);
  for(const item of manifest.media){const bytes=Buffer.from(await(await target.bucket.get(item.key)).arrayBuffer());assert.equal(hash(bytes),item.sha256);}
  for(const [key,h] of spot)assert(manifest.media.some(m=>m.key===key&&m.sha256===h));
  for(const k of ['mold-inspection/photos/'+sample.oldId,'piece-calibration/photos/'+sample.docId,'tooling/photos/'+sample.docId])assert(manifest.media.some(m=>m.key===k));
  assert.deepEqual((await target.db.prepare('SELECT * FROM state_backups ORDER BY id').all()).results,manifest.tables.state_backups);
  await verifyDelivery();const restoredAt=performance.now();
  await assert.rejects(discardDotKey(actual.directory,other.kid),/OBS_JOB_IDENTITY/);
  await discardDotKey(actual.directory,actual.kid);
  await assert.rejects(fs.stat(path.join(actual.directory,'transport.pem')),{code:'ENOENT'});
  t.diagnostic(JSON.stringify({scale,batches:files.length,bytes:receipt.fileBytes,sha256:receipt.fileSha256,media:manifest.media.length,histories:manifest.tables.state_backups.length,pages:receipt.pages,requests:count,firstDiskBatchMs:Math.round(firstDisk-began),firstResponseMs:Math.round(firstResponse-began),firstDataMs:Math.round(firstPage-began),clickToValidatedDiskMs:Math.round(captured-began),clickThroughBlankRestoreMs:Math.round(restoredAt-began),totalFixtureMs:Math.round(performance.now()-startTime),peakRendererJSHeap:peak,nodeHarnessMaxRssKiB:process.resourceUsage().maxRSS,maxResponse,sourceWrites:0}));
});
