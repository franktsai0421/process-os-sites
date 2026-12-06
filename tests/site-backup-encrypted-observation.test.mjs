import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {build} from 'esbuild';
import {attachLegacyAuthoring} from './observation-authoring-fixture.mjs';
import {addMixedFixture} from './observation-mixed-fixture.mjs';
import './observation-r2-directory.mjs';
import './observation-graph-limits.mjs';
import './observation-manifest-inventory.mjs';
import {cipherBrowser} from './observation-cipher-browser.mjs';

// The Windows receiver separately pins this shared synthetic harness. Extend
// only its disposable route registry and read instrumentation for this test.
async function nativeFixture(t,standing){
  const original=(await fs.readFile('tests/site-backup-native.test.mjs','utf8')).replaceAll('\r\n','\n');
  assert.equal(createHash('sha256').update(original).digest('hex'),'009f57ebb9c6f8a8c588937862b23c26dc723e4ececc60292d71f48fc25b73db');
  let prefix=original.slice(0,original.indexOf('async function addLargeHistory'));
  if(standing){
    // Dispatch into loopback workerd only. Use the production grant module,
    // an editable fixture clock and the exact routing IDs on disposable stores.
    prefix=prefix.replace('import {observationReadProbe}', 'import {reviewedObservationProbe as observationReadProbe}')
      .replace("const project='appgprj_synthetic_'+name", "const project=name==='encryptedobs'?'appgprj_6ad9abaff47c8191846eb9821034696b':'appgprj_synthetic_'+name")
      .replace("origin='https://'+name+'.synthetic.invalid'", "origin=name==='encryptedobs'?'https://process-os-test.franktsai0421.chatgpt.site':'https://'+name+'.synthetic.invalid'")
      .replace('||p==="/synthetic/obs-control"){', '||p==="/synthetic/obs-control"||p==="/api/site-backup"&&req.method==="GET"){')
      .replace('export default {async fetch(req,env){const p=', 'const clock=Date.now.bind(Date);export default {async fetch(req,env){Date.now=()=>clock()+Number(env.OBS_TEST_CLOCK_MS||0);const p=');
  }
  const contents=prefix.replaceAll("from './","from '../tests/")
    .replace("const routeFiles=['site-backup-observation',","const routeFiles=['site-backup-observation','site-backup-observation/transfer/worker.js',")
    .replace('p==="/api/site-backup-observation"||p==="/synthetic/obs-control"','p==="/api/site-backup-observation"||p==="/api/site-backup-observation/transfer/worker.js"||p==="/synthetic/obs-control"');
  const dir=await fs.mkdtemp(path.resolve('.synthetic-encrypted-fixture-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'fixture.mjs');await fs.writeFile(filename,contents+'\nexport {isolated,seed,secret,hash,jpeg,program,api,ok,refused};',{mode:0o600});
  return import(filename);
}

async function exercise(t,standing,batches=false){
  const {isolated,seed,secret,hash,jpeg,program,api,ok,refused}=await nativeFixture(t,standing);
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'dot-encrypted-observation-'));t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const entry=path.join(folder,'unseal.mjs');
  await build({entryPoints:['scripts/site-backup-observation-unseal.mjs'],bundle:true,format:'esm',platform:'node',outfile:entry,logLevel:'silent'});
  const {receiveSealedObservation}=await import(entry);
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
  const source=await isolated(t,'encryptedobs',{},undefined,false,true),sample=await seed(source);
  const scope='v150-portable-business-v2',destination=standing?'private-offline-test-frank-capture':'private-offline-dot-synthetic',endpoint='/api/site-backup-observation';
  const policy={project:source.project,origin:source.origin,owner:'frank',scope,destination,notBefore:Date.now()-60000,expires:Date.now()+3600000,
    recipientSpki:publicKey.export({format:'der',type:'spki'}).toString('base64url')};
  const [owner,staff,admin]=await Promise.all(['frank','employee','manager'].map(id=>source.cookie(id,sample.password)));
  const controls=await(await source.send('/synthetic/obs-control')).json();assert.equal(controls.writes,3);
  const observed=async(method,cookie,headers={},route=endpoint)=>{
    const started=performance.now();
    const r=await source.send(route,{method,cookie,headers}),stats=await(await source.send('/synthetic/obs-stats')).json();
    if(!new Headers(headers).has('X-Observation-Inventory')||r.ok)assert.equal(stats.manifestReads||0,0);
    if(stats.manifestReads)t.diagnostic('Synthetic refused request including auth and graph '+JSON.stringify({ms:Math.round(performance.now()-started),
      sql:stats.sql,manifestProjections:stats.manifestReads,head:stats.head||0,get:stats.get,writes:stats.writes}));
    assert.deepEqual([stats.writes,stats.dbWrites,stats.objectWrites,stats.cacheWrites],[0,0,0,0]);return r;
  };
  const headers={'X-Observation-Scope':scope,'X-Observation-Destination':destination};
  await refused(await observed('GET',owner),404,'OBS_DISABLED');
  const configPin=pin=>source.config(standing?{PROCESS_BACKUP_OBSERVATION_RECIPIENT_SPKI:pin}:{OBS_TEST_APPROVAL:JSON.stringify({...policy,recipientSpki:pin})});
  await configPin('not-an-approved-public-key');await refused(await observed('GET',owner),404,'OBS_DISABLED');
  if(standing)assert.equal((await(await ok(await observed('GET',owner,{},api+'status'))).json()).ownerCapture,'disabled');
  await configPin(policy.recipientSpki);
  if(standing)assert.equal((await(await ok(await observed('GET',owner,{},api+'status'))).json()).ownerCapture,'available');
  for(const [cookie,status,code] of [['',401,'OBS_LOGIN'],[staff,403,'OBS_OWNER'],[admin,403,'OBS_OWNER']]){
    for(const method of ['GET','POST'])await refused(await observed(method,cookie,headers),status,code);
  }
  await refused(await observed('POST',owner,{...headers,Origin:'https://other.invalid'}),403,'OBS_ORIGIN');
  const script=endpoint+'/transfer/worker.js',workerHeaders={'Service-Worker':'script'};
  await refused(await observed('GET',owner,{},script),404,'OBS_DISABLED');
  await refused(await observed('GET',staff,workerHeaders,script),403,'OBS_OWNER');
  const worker=await ok(await observed('GET',owner,workerHeaders,script));
  assert.equal(worker.headers.get('content-type'),'text/javascript; charset=utf-8');assert.equal(worker.headers.get('service-worker-allowed'),null);
  if(standing)await source.config({OBS_TEST_DIRECTORY_SHUFFLE:'1'});
  const first=await(await ok(await observed('POST',owner,headers))).json();
  await refused(await observed('POST',owner,{...headers,'X-Observation-Continuation':first.next+'x'}),409,'OBS_CONTINUATION');
  for(const n of [6300,6301])await refused(await observed('POST',owner,{...headers,'X-Observation-Continuation':'a'.repeat(n)}),409,'OBS_CONTINUATION');
  if(standing){
    await source.config({PROCESS_IMPORT_OWNER_ID:'manager'});
    await refused(await observed('GET',owner),404,'OBS_DISABLED');
    await source.config({PROCESS_IMPORT_OWNER_ID:'frank'});
    for(const [fault,status,code] of [['version',409,'OBS_DIR_LIST_VERSION_HEAD_HAS_VERSION'],
      ['api',503,'OBS_DIR_LIST_API_FIRST'],['duplicate',409,'OBS_DIR_DUPLICATE']]){
      await source.config({OBS_TEST_DIRECTORY_FAULT:fault});
      const r=await observed('POST',owner,headers);
      assert.equal(r.status,status);
      assert.deepEqual(await r.json(),{error:code,phase:'inventory'});
      await refused(await observed('POST',staff,headers),403,'OBS_OWNER');
    }
    await source.config({OBS_TEST_DIRECTORY_FAULT:''});
    const cursor={...headers,'X-Observation-Continuation':first.next};
    await refused(await observed('POST',owner,{...cursor,'X-Observation-Transfer-Check':'1'}),409,'OBS_CONTINUATION');
    await refused(await observed('POST',staff,cursor),403,'OBS_OWNER');
    await refused(await observed('POST',owner,{...cursor,'X-Observation-Destination':'private-offline-other'}),403,'OBS_APPROVAL');
    await refused(await source.send(endpoint,{method:'POST',cookie:owner,headers,body:{recipientSpki:'other'}}),403,'OBS_ORIGIN');
    const newLogin=await source.cookie('frank',sample.password);
    const separate=await(await ok(await observed('POST',newLogin,headers))).json();
    await refused(await observed('POST',newLogin,cursor),409,'OBS_CONTINUATION');
    await ok(await source.send('/api/platform-login',{method:'POST',cookie:newLogin,body:{action:'logout'}}));
    await refused(await observed('POST',newLogin,{...headers,'X-Observation-Continuation':separate.next}),401,'OBS_LOGIN');
    const nextPin=generateKeyPairSync('rsa',{modulusLength:3072}).publicKey.export({format:'der',type:'spki'}).toString('base64url');
    await configPin(nextPin);await refused(await observed('POST',owner,cursor),409,'OBS_CONTINUATION');
    await configPin('');await refused(await observed('POST',owner,cursor),404,'OBS_DISABLED');
    await configPin(policy.recipientSpki);
    await source.config({OBS_TEST_CLOCK_MS:70*60000});
    assert.equal((await(await ok(await observed('POST',owner,cursor))).json()).id,first.id);
    await source.config({OBS_TEST_CLOCK_MS:9*3600000});
    await refused(await observed('POST',owner,cursor),401,'OBS_LOGIN');
    await source.config({OBS_TEST_CLOCK_MS:0});
  }else{
    await source.config({OBS_TEST_APPROVAL:JSON.stringify({...policy,destination:'private-offline-other'})});
    await refused(await observed('POST',owner,{...headers,'X-Observation-Destination':'private-offline-other','X-Observation-Continuation':first.next}),409,'OBS_CONTINUATION');
    await configPin(policy.recipientSpki);
  }
  const scale=process.env.OBSERVATION_CIPHER_SCALE==='1';
  const expected=new Map();
  for(let i=0;i<(scale?5:1);i++){
    const bytes=Buffer.concat([jpeg,Buffer.alloc(scale&&standing&&i===0?32*1024**2-jpeg.length:scale?27*1024**2:1024**2,65+i)]);
    const sha=hash(bytes),key='routine-equipment/photos/'+sha;
    await source.bucket.put(key,bytes,{httpMetadata:{contentType:'image/jpeg'}});expected.set(key,sha);
  }
  // Wide first D1 row exercises actual fallback, opaque continuation, cipher
  // delivery and the independent receiver. Inject fixture data before capture.
  const wide=new Map();
  if(standing){
    const row=await source.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first();
    const state=JSON.parse(row.payload);
    for(let i=0;i<65;i++){
      const name='processEditor:fixture'+i,doc={fixture:i,linked:'routine-equipment/photos/'+hash(jpeg)};
      const raw=JSON.stringify(i===42?{...doc,passwordHash:'fixture-private-sentinel'}:doc);
      const digest=hash(raw),key='state-records/v1/'+digest+'.json';
      await source.bucket.put(key,raw,{httpMetadata:{contentType:'application/json'}});
      state.__processRecords.values[name]={key,sha256:digest};wide.set(name,JSON.stringify(doc));
    }
    const update=payload=>source.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(payload).run();
    const frozen=JSON.stringify(state);
    // A single oversized native object remains indivisible. Exercise the
    // sanitized HTTP response, including the backend phase, on an empty walk.
    const huge=JSON.stringify('x'.repeat(6*1024**2)),digest=hash(huge),key='state-records/v1/'+digest+'.json';
    await source.bucket.put(key,huge,{httpMetadata:{contentType:'application/json'}});
    state.__processRecords.values={'processEditor:oversized':{key,sha256:digest},...state.__processRecords.values};
    await update(JSON.stringify(state));
    let cursor=null,blocked=false;
    for(let i=0;i<100;i++){
      const response=await observed('POST',owner,{...headers,...(cursor?{'X-Observation-Continuation':cursor}:{})});
      const body=await response.json();
      if(!response.ok){
        assert.equal(response.status,409);
        assert.deepEqual(body,{error:'OBS_GRAPH_OBJECT_BYTES',phase:'rows'});blocked=true;break;
      }
      assert(!body.frame&&!body.complete);cursor=body.next;
    }
    assert(blocked);await update(frozen);
    // First emitted frame belongs to the wide admitted row. Change that row
    // and make the production route reject its continuation without a frame.
    let step;for(let i=0;i<100&&!step?.frame;i++){
      const requestHeaders={...headers,...(step?{'X-Observation-Continuation':step.next}:{})};
      step=await(await ok(await observed('POST',owner,requestHeaders))).json();
    }
    assert(step?.frame&&step.next);
    await update(frozen+' ');
    const changed=await observed('POST',owner,{...headers,'X-Observation-Continuation':step.next});
    assert.equal(changed.status,409);assert.deepEqual(await changed.json(),{error:'OBS_SOURCE_CHANGED',phase:'rows'});
    await update(frozen);
  }
  const verifyMixed=standing?await addMixedFixture(source,jpeg,scale):null;
  const verifyLegacy=standing?await attachLegacyAuthoring(source,jpeg,scale,async()=>{
    let cursor=null;
    for(let i=0;i<600;i++){
      const response=await observed('POST',owner,{...headers,...(cursor?{'X-Observation-Continuation':cursor}:{})});
      const body=await response.json();
      if(!response.ok){
        assert.equal(response.status,409);assert.deepEqual(body,{error:'BACKUP_AUTHORING_REDACTION',phase:'rows'});return;
      }
      assert(!body.frame&&!body.complete);cursor=body.next;
    }
    assert.fail('protected original did not refuse within fixture limit');
  }):null;
  const manual=process.env.OBSERVATION_MANAGED_DESKTOP==='1';
  // Seed the failing group before the browser click. Restore the isolated fixture
  // afterwards so the same UI also takes the regular full-file path.
  async function installRejectedGroup(){
    const before=await source.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first();
    const state=JSON.parse(before.payload),values=state.__processRecords.values;
    const ref=values.processAuthoringControl;
    assert(ref);
    Object.assign(values,{'processEditor:非公開':ref,'synthetic-private-id':ref,privateKey:ref});
    const update=raw=>source.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(raw).run();
    await update(JSON.stringify(state));
    const historical={__processRecords:{version:1,values:{publishedProcess:ref},legacySources:{'processEditor:非公開':ref},allocations:{'synthetic-history-id':ref}}};
    const text=JSON.stringify(historical),digest=hash(text),key='snapshots/'+digest+'.json';
    await source.bucket.put(key,text,{httpMetadata:{contentType:'application/json'}});
    const id='001-synthetic-inventory';
    await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)').bind(id,1,JSON.stringify({__processR2:{key,sha256:digest}}),'synthetic','fixture','2025-01-01').run();
    return async cursor=>{
      const resumed={...headers,'X-Observation-Continuation':cursor,'X-Observation-Inventory':'manifest-names'};
      for(const [cookie,code,status] of [[staff,'OBS_OWNER',403],[admin,'OBS_OWNER',403],['','OBS_LOGIN',401]]){
        const rejected=await observed('POST',cookie,resumed);
        assert.equal(rejected.status,status);
        assert.deepEqual(await rejected.json(),{error:code,phase:'authorization'});
      }
      await source.config({OBS_TEST_OWNER_GONE_ON_RECHECK:'after-inventory'});
      try{
        const lost=await observed('POST',owner,resumed);
        assert.equal(lost.status,403);
        assert.deepEqual(await lost.json(),{error:'OBS_OWNER',phase:'authorization'});
      }finally{
        await source.config({OBS_TEST_OWNER_GONE_ON_RECHECK:''});await update(before.payload);
        await source.db.prepare('DELETE FROM state_backups WHERE id=?').bind(id).run();await source.bucket.delete(key);
      }
    };
  }
  async function installReadCap(){
    const before=await source.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first(),state=JSON.parse(before.payload);
    const ids=Array.from({length:70},(_,i)=>hash('synthetic-read-cap-'+i)),images=ids.map(id=>'canonical-images/'+id+'/'+hash('synthetic-version')+'.webp');
    const raw=JSON.stringify(ids.map(id=>'asset:'+id)),digest=hash(raw),key='state-records/v1/'+digest+'.json';
    for(const image of images)await source.bucket.put(image,'synthetic',{httpMetadata:{contentType:'image/webp'}});
    await source.bucket.put(key,raw,{httpMetadata:{contentType:'application/json'}});
    state.__processRecords.values={processAuthoringControl:{key,sha256:digest},platformUsers:state.__processRecords.values.platformUsers};
    state.__processRecords.legacySources={};delete state.__processRecords.allocations;
    const update=raw=>source.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(raw).run();
    await update(JSON.stringify(state));
    return async cursor=>{
      const h={...headers,'X-Observation-Continuation':cursor};
      await refused(await observed('POST',staff,h),403,'OBS_OWNER');
      await source.config({OBS_TEST_OWNER_GONE_ON_RECHECK:'checked'});
      try{
        const denied=await observed('POST',owner,h);assert.equal(denied.status,403);
        assert.deepEqual(await denied.json(),{error:'OBS_OWNER',phase:'authorization'});
      }finally{
        await source.config({OBS_TEST_OWNER_GONE_ON_RECHECK:''});
        await update(before.payload);await source.bucket.delete(key);for(const image of images)await source.bucket.delete(image);
      }
    };
  }
  const freshOwner=async()=>{
    const signed=await source.cookie('frank',sample.password);assert.notEqual(signed,owner);return signed;
  };
  const landing=await cipherBrowser(t,{source,owner,endpoint,observed,folder,manual,standing,staff,freshOwner,installRejectedGroup,installReadCap,batches});
  const privateDirectory=path.join(folder,'private');await fs.mkdir(privateDirectory,{mode:0o700});
  const settings={id:landing.id,chain:landing.chain,privateKey,privateDirectory,project:source.project,origin:source.origin,program,destination};
  let joined;
  if(batches){
    const receiver=path.join(folder,'parts.mjs');
    await build({entryPoints:['scripts/site-backup-observation-parts.mjs'],bundle:true,format:'esm',platform:'node',outfile:receiver,logLevel:'silent'});
    const {receiveCipherParts}=await import(receiver);
    await assert.rejects(receiveCipherParts([...landing.files].reverse(),settings),/OBS_PART_ORDER/);
    await assert.rejects(receiveCipherParts(landing.files.slice(0,-1),settings));
    await assert.rejects(receiveCipherParts([landing.files[0],...landing.files],settings),/OBS_PART_ORDER/);
    const badDir=path.join(folder,'bad-parts');await fs.mkdir(badDir,{mode:0o700});
    const bad=path.join(badDir,path.basename(landing.files[0]));
    await fs.symlink(landing.files[0],bad);
    await assert.rejects(receiveCipherParts([bad,...landing.files.slice(1)],settings),/ELOOP/);
    await fs.unlink(bad);await fs.copyFile(landing.files[0],bad);
    const damaged=await fs.open(bad,'r+');
    try{await damaged.write(Buffer.from('!'),0,1,0);}finally{await damaged.close();}
    await assert.rejects(receiveCipherParts([bad,...landing.files.slice(1)],settings));
    assert.deepEqual(await fs.readdir(privateDirectory),[]);
    joined=await receiveCipherParts(landing.files,settings);landing.file=joined.ciphertext;
  }
  if(!batches){
    const copy=path.join(folder,'invalid.jwel');
    await fs.copyFile(landing.file,copy);await fs.truncate(copy,(await fs.stat(copy)).size-2);
    await assert.rejects(receiveSealedObservation(copy,settings));assert.deepEqual(await fs.readdir(privateDirectory),[]);
    if(!scale){
      if(standing){
        // Sparse synthetic files isolate the receiver's size admission without
        // filling the disk. A bad first envelope distinguishes admission from a
        // size refusal at the exact boundary.
        for(const extra of [0,1]){
          await fs.writeFile(copy,'x\n');await fs.truncate(copy,1500*1024**2+extra);
          await assert.rejects(receiveSealedObservation(copy,settings),{message:extra?'OBS_LOCAL_LIMIT':'OBS_ENVELOPE'});
          await fs.writeFile(copy,Buffer.alloc(12*1024**2+extra,65));await fs.appendFile(copy,'\n');
          await assert.rejects(receiveSealedObservation(copy,settings),{message:extra?'OBS_LOCAL_LIMIT':'OBS_ENVELOPE'});
        }
        assert.deepEqual(await fs.readdir(privateDirectory),[]);
      }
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
  }
  const result=joined||await receiveSealedObservation(landing.file,settings),r=result.receipt;
  assert.equal(r.cutCertified,false);assert.equal(r.archiveValidated,true);if(scale)assert(r.fileBytes>=141000000);
  const file=path.join(result.directory,'observed.backup');
  assert.equal(hash(await fs.readFile(file)),r.fileSha256);
  assert.equal(hash(await fs.readFile(landing.file)),r.captureFile.sha256);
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
  assert.equal((await target.db.prepare('SELECT COUNT(*) AS n FROM state_backups').first()).n,standing?9:4);
  if(standing){
    await verifyMixed(target,r);await verifyLegacy(target);
    for(const document of wide.values()){
      const stored=await target.bucket.get('state-records/v1/'+hash(document)+'.json');
      assert(stored);assert.equal(await stored.text(),document);
    }
  }
  if(standing&&!batches)t.diagnostic(JSON.stringify({transferChecks:landing.transferChecks,changedIdentityRefusals:landing.denials,expiredSessionRefusals:landing.expired,
    crossed70MinutesOfServerClockDuringDownload:landing.advanced,verifiedBlankRestore:!!r.archiveValidated,cutCertified:r.cutCertified}));
  t.diagnostic(JSON.stringify({sourceObjects:r.sourceObjects,assetIndexEntries:r.assetIndexEntries,history:r.rows.state_backups,calls:landing.calls,maxFrameBytes:landing.largestFrame,heap:landing.heap,encryptedBytes:r.captureFile.bytes,cipherSHA:r.captureFile.sha256,
    chain:landing.chain,v2Bytes:r.fileBytes,v2SHA:r.fileSha256,media:r.attachments,sourceWrites:0,manual}));
  if(manual){await fs.unlink(landing.file);if(batches)for(const part of landing.files)await fs.unlink(part);}
}
await test('encrypted owner observation, bounded cipher landing and independent empty restore',t=>exercise(t,false));
await test('standing owner export, session boundaries, ciphertext landing and exact blank restore',t=>exercise(t,true));

await test('low-quota standing capture, disk acknowledgements and verified single-file blank restore',t=>exercise(t,true,true));
