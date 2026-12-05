import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {build} from 'esbuild';
import {cipherBrowser} from './observation-cipher-browser.mjs';

// The Windows receiver separately pins this shared synthetic harness. Extend
// only its disposable route registry and read instrumentation for this test.
async function nativeFixture(t){
  const original=(await fs.readFile('tests/site-backup-native.test.mjs','utf8')).replaceAll('\r\n','\n');
  assert.equal(createHash('sha256').update(original).digest('hex'),'009f57ebb9c6f8a8c588937862b23c26dc723e4ececc60292d71f48fc25b73db');
  const prefix=original.slice(0,original.indexOf('async function addLargeHistory'));
  const contents=prefix.replaceAll("from './","from '../tests/")
    .replace("const routeFiles=['site-backup-observation',","const routeFiles=['site-backup-observation','site-backup-observation/transfer/worker.js',")
    .replace('p==="/api/site-backup-observation"||p==="/synthetic/obs-control"','p==="/api/site-backup-observation"||p==="/api/site-backup-observation/transfer/worker.js"||p==="/synthetic/obs-control"');
  const dir=await fs.mkdtemp(path.resolve('.synthetic-encrypted-fixture-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'fixture.mjs');await fs.writeFile(filename,contents+'\nexport {isolated,seed,secret,hash,jpeg,program,api,ok,refused};',{mode:0o600});
  return import(filename);
}

await test('encrypted owner observation, bounded cipher landing and independent empty restore',async t=>{
  const {isolated,seed,secret,hash,jpeg,program,api,ok,refused}=await nativeFixture(t);
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'dot-encrypted-observation-'));t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const entry=path.join(folder,'unseal.mjs');
  await build({entryPoints:['scripts/site-backup-observation-unseal.mjs'],bundle:true,format:'esm',platform:'node',outfile:entry,logLevel:'silent'});
  const {receiveSealedObservation}=await import(entry);
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
  const source=await isolated(t,'encryptedobs',{},undefined,false,true),sample=await seed(source);
  const scope='v150-portable-business-v2',destination='private-offline-dot-synthetic',endpoint='/api/site-backup-observation';
  const policy={project:source.project,origin:source.origin,owner:'frank',scope,destination,notBefore:Date.now()-60000,expires:Date.now()+3600000,
    recipientSpki:publicKey.export({format:'der',type:'spki'}).toString('base64url')};
  const [owner,staff,admin]=await Promise.all(['frank','employee','manager'].map(id=>source.cookie(id,sample.password)));
  const controls=await(await source.send('/synthetic/obs-control')).json();assert.equal(controls.writes,3);
  const observed=async(method,cookie,headers={},route=endpoint)=>{
    const r=await source.send(route,{method,cookie,headers}),stats=await(await source.send('/synthetic/obs-stats')).json();
    assert.deepEqual([stats.writes,stats.dbWrites,stats.objectWrites,stats.cacheWrites],[0,0,0,0]);return r;
  };
  const headers={'X-Observation-Scope':scope,'X-Observation-Destination':destination};
  await refused(await observed('GET',owner),404,'OBS_DISABLED');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify({...policy,recipientSpki:''})});await refused(await observed('GET',owner),404,'OBS_DISABLED');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify(policy)});
  for(const [cookie,status,code] of [['',401,'OBS_LOGIN'],[staff,403,'OBS_OWNER'],[admin,403,'OBS_OWNER']]){
    for(const method of ['GET','POST'])await refused(await observed(method,cookie,headers),status,code);
  }
  await refused(await observed('POST',owner,{...headers,Origin:'https://other.invalid'}),403,'OBS_ORIGIN');
  const script=endpoint+'/transfer/worker.js',workerHeaders={'Service-Worker':'script'};
  await refused(await observed('GET',owner,{},script),404,'OBS_DISABLED');
  await refused(await observed('GET',staff,workerHeaders,script),403,'OBS_OWNER');
  const worker=await ok(await observed('GET',owner,workerHeaders,script));
  assert.equal(worker.headers.get('content-type'),'text/javascript; charset=utf-8');assert.equal(worker.headers.get('service-worker-allowed'),null);
  const first=await(await ok(await observed('POST',owner,headers))).json();
  await refused(await observed('POST',owner,{...headers,'X-Observation-Continuation':first.next+'x'}),409,'OBS_CONTINUATION');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify({...policy,destination:'private-offline-other'})});
  await refused(await observed('POST',owner,{...headers,'X-Observation-Destination':'private-offline-other','X-Observation-Continuation':first.next}),409,'OBS_CONTINUATION');
  await source.config({OBS_TEST_APPROVAL:JSON.stringify(policy)});
  const scale=process.env.OBSERVATION_CIPHER_SCALE==='1';
  const expected=new Map();
  for(let i=0;i<(scale?5:1);i++){
    const bytes=Buffer.concat([jpeg,Buffer.alloc(scale?27*1024**2:1024**2,65+i)]);
    const sha=hash(bytes),key='routine-equipment/photos/'+sha;
    await source.bucket.put(key,bytes,{httpMetadata:{contentType:'image/jpeg'}});expected.set(key,sha);
  }
  const manual=process.env.OBSERVATION_MANAGED_DESKTOP==='1';
  const landing=await cipherBrowser(t,{source,owner,endpoint,observed,folder,manual});
  const privateDirectory=path.join(folder,'private');await fs.mkdir(privateDirectory,{mode:0o700});
  const settings={id:landing.id,chain:landing.chain,privateKey,privateDirectory,project:source.project,origin:source.origin,program,destination};
  const copy=path.join(folder,'invalid.jwel');
  await fs.copyFile(landing.file,copy);await fs.truncate(copy,(await fs.stat(copy)).size-2);
  await assert.rejects(receiveSealedObservation(copy,settings));assert.deepEqual(await fs.readdir(privateDirectory),[]);
  if(!scale){
    await assert.rejects(receiveSealedObservation(landing.file,{...settings,chain:'0'.repeat(64)}),/OBS_TRUSTED_RECEIPT/);
    const lines=(await fs.readFile(landing.file,'ascii')).trimEnd().split('\n');
    assert(!lines.join('').includes('publishedProcess'));assert(!lines.join('').includes(owner));
    for(const bad of [[lines[1],lines[0],...lines.slice(2)],[lines[0],...lines],lines.slice(0,-1)]){
      await fs.writeFile(copy,bad.join('\n')+'\n');await assert.rejects(receiveSealedObservation(copy,settings));
    }
    const damaged=lines[0].split('.');damaged[4]=(damaged[4][0]==='A'?'B':'A')+damaged[4].slice(1);
    await fs.writeFile(copy,damaged.join('.')+'\n');await assert.rejects(receiveSealedObservation(copy,settings),/OBS_DECRYPT/);
    assert.deepEqual(await fs.readdir(privateDirectory),[]);
  }
  const result=await receiveSealedObservation(landing.file,settings),r=result.receipt;
  assert.equal(r.cutCertified,false);assert.equal(r.archiveValidated,true);if(scale)assert(r.fileBytes>=141000000);
  const file=path.join(result.directory,'observed.backup');
  const name='encryptedtarget',origin='https://'+name+'.synthetic.invalid',project='appgprj_synthetic_'+name;
  const fingerprint=secret(),bootstrap=secret(),password=secret();
  const target=await isolated(t,name,{PROCESS_BACKUP_FRESH_PROJECT_ID:project,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,PROCESS_IMPORT_MANIFEST_SHA256:r.manifestSha256,
    PROCESS_IMPORT_TARGET_FINGERPRINT:fingerprint,PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:bootstrap,
    PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:project,targetFingerprint:fingerprint,checkedAt:new Date().toISOString(),reference:'isolated',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await target.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:bootstrap,password,confirmation:password}}));
  await target.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const cookie=await target.cookie('frank',password);
  const h={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh','X-Backup-Confirm-Site':origin};
  const send=action=>target.send(api+action,{method:'POST',cookie,body:createReadStream(file),headers:h});
  const preview=await(await ok(await send('preview'))).json();assert.equal(preview.digest,r.manifestSha256);
  h['X-Backup-Confirmation']=preview.confirmation;assert((await(await ok(await send('restore'))).json()).restored);
  for(const [key,sha] of expected){
    const hash=createHash('sha256');for await(const chunk of (await target.bucket.get(key)).body)hash.update(chunk);assert.equal(hash.digest('hex'),sha);
  }
  assert.equal((await target.db.prepare('SELECT COUNT(*) AS n FROM state_backups').first()).n,4);
  t.diagnostic(JSON.stringify({calls:landing.calls,maxFrameBytes:landing.largestFrame,heap:landing.heap,encryptedBytes:r.captureFile.bytes,cipherSHA:r.captureFile.sha256,
    chain:landing.chain,v2Bytes:r.fileBytes,v2SHA:r.fileSha256,media:r.attachments,sourceWrites:0,manual}));
  if(manual)await fs.unlink(landing.file);
});
