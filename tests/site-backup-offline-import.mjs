import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import sharp from 'sharp';
import {project,recordBase,baseFile,syncData} from '../lib/data-collaboration.mjs';
import {writePackage} from '../lib/canonical-data.mjs';
import {imageKey} from '../lib/canonical-images.mjs';
import {archivePrefix,format,schema,columns,sha} from '../lib/site-backup-format.mjs';
import {restorePinnedFixture} from './site-backup-retained-restore.mjs';
import {provisionCatalog} from './site-backup-generation.mjs';

export async function offlineImport(t,{isolated,ok},large=false,codec=null){
  const site=await isolated(t,'localimport',{},null,false,true,{routeFiles:['canonical-assets']});
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'cut-local-import-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await provisionCatalog(site);
  for(const dir of ['public/process/data','lib','data/canonical/assets/web'])await fs.mkdir(path.join(root,dir),{recursive:true});
  for(const f of ['lib/user-access.ts','public/process/access-policy.mjs','public/process/account-review-preview.mjs','public/process/draft-review-policy.mjs'])await fs.copyFile(f,path.join(root,f));
  await fs.symlink(path.resolve('node_modules'),path.join(root,'node_modules'),'dir');
  for(const f of ['imported-data.js','line-c-master.js','line-process-data.js'])await fs.writeFile(path.join(root,'public/process/data',f),'window.IMPORTED_DATA={bom:{}};');
  const outfile=path.join(root,'storage.mjs');
  await build({entryPoints:['lib/site-backup-cut.mjs'],platform:'node',format:'esm',bundle:true,outfile,logLevel:'silent'});
  const {cutCatalog}=await import(pathToFileURL(outfile));
  let intercept=null,readHook=null;
  const privateBucket={delete:(...a)=>site.privateVersions.delete(...a),get:async(key,...a)=>{await readHook?.(key);return site.privateVersions.get(key,...a);},put:async(key,...args)=>{
    const result=await site.privateVersions.put(key,...args);
    await intercept?.(key);
    return result;
  }};
  const catalog=cutCatalog({db:site.db,privateBucket,project:site.project,program:site.values.PROCESS_PROGRAM_COMMIT,getAuthority:()=>{throw Error('not an owner route');}});
  let beforeCommit=null;
  const localCatalog={...catalog,async prepareMaintenance(...args){
    const job=await catalog.prepareMaintenance(...args);
    return {...job,async commit(...inputs){await beforeCommit?.(job.id);return job.commit(...inputs);}};
  }};
  const context={db:site.db,bucket:site.bucket,catalog:localCatalog,proxy:{dispose:async()=>{}}};
  const open=async()=>context;
  const pw=randomUUID(),values={platformUsers:JSON.stringify([{id:'frank',name:'Owner',role:'admin',enabled:true,authEpoch:1,password:pw}]),bomOverrides:JSON.stringify({synthetic:[{itemCode:'testpart',itemName:'Part',unit:'pc',specification:'fixture'}]}),canonicalQuality:'{"fqc":[],"iqc":[],"ipqc":[]}'};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),'synthetic').run();
  const cookie=await site.cookie('frank',pw);
  const cut=async body=>(await ok(await site.send('/synthetic/cut',{method:'POST',cookie,body}))).json();
  const pin=async()=>{const job=randomUUID();return {job,...await cut({action:'pin',job})};};
  if(codec)values.syntheticHistory=JSON.stringify({versions:[{id:'previous',snapshot:{approved:'historical member',memo:'x'.repeat(32768)}}]});
  const encoded=codec?await(await ok(await site.send('/synthetic/'+codec,{method:'POST',body:values}))).text():JSON.stringify(values);
  await cut({action:'inline-shared',baseRevision:1,row:{id:1,revision:2,values:encoded,updated_at:'synthetic'}});
  if(codec)await cut({action:'inline-history',row:{id:'maintenance-before',revision:2,values:encoded,reason:'fixture',actor:'frank',created_at:new Date().toISOString()}});

  const before=await pin(),getRow=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first(),initial=await getRow();
  const domains=project(root,values,{}),manifest=writePackage(root,domains);
  recordBase(root,{domains,manifest});const initialBase=await fs.readFile(baseFile(root),'utf8');
  const colors=large?Array.from({length:10},(_,i)=>'asset'+i):['blue','red'];
  const noise=Buffer.alloc(256*256*3);let n=1;for(let i=0;i<noise.length;i++){n=(Math.imul(n,1664525)+1013904223)>>>0;noise[i]=n>>>24;}
  const images=await Promise.all(colors.map(async(color,i)=>{
    const source=Buffer.from(noise);source[0]=i===1?0:i;
    const raw=large?await sharp(source,{raw:{width:256,height:256,channels:3}}).webp({lossless:true}).toBuffer():
      await sharp({create:{width:2,height:2,channels:3,background:color}}).webp().toBuffer();
    const digest=sha(raw),id=sha(color);
    const record={id:'asset:'+id,sha256:id,bytes:raw.length,mime:'image/webp',web:{version:digest,sha256:digest,path:'assets/web/'+digest+'.webp',mime:'image/webp',bytes:raw.length,width:large?256:2,height:large?256:2}};
    await fs.writeFile(path.join(root,'data/canonical',record.web.path),raw);return {raw,record};
  }));
  const next=structuredClone(domains);next.assets=images.map(i=>i.record).sort((a,b)=>a.id.localeCompare(b.id,'en'));
  next.fqc=[{id:'synthetic-record',partId:'part:testpart',photos:next.assets.map(r=>r.id)}];
  writePackage(root,next,{previousManifest:manifest});
  const imagePaths=next.assets.map(imageKey);
  const members=async p=>(await cut({action:'page',job:p.job})).rows;
  const seq=async()=>(await site.db.prepare('SELECT MAX(seq) AS n FROM backup_cut_commit').first()).n;
  const receipt=()=>site.db.prepare('SELECT * FROM backup_cut_local_import').first();
  async function unchanged(){assert.deepEqual(await getRow(),initial);assert.equal(await seq(),before.seq);assert.equal(await receipt(),null);assert.equal(await fs.readFile(baseFile(root),'utf8'),initialBase);}
  await assert.rejects(syncData(root,{open:async()=>({...context,catalog:null})}),/LOCAL_COORDINATED_BINDING_REQUIRED/);
  if(codec){
    const original=JSON.parse(encoded),records=codec==='encode';
    const getJson=async key=>JSON.parse(await(await site.bucket.get(key)).text());
    let historyPath;
    if(records){
      const aggregate=await getJson(original.__processRecords.values.syntheticHistory.key);
      historyPath=aggregate.versions[0].snapshot.__immutableBody.key;
    }else{
      const m=await getJson(original.__processChunks.key);
      historyPath='state-chunks/v1/packs/'+m.blocks[m.values.syntheticHistory.chunks[0]].pack;
    }
    // Two independent intents can share the exact source and media. Canceling
    // one after a private PUT must not reclaim the other job's versions.
    if(records){
      // Two histories have the same decoded content but distinct verified
      // physical bytes. Reordering stable IDs while editing their parent
      // must preserve each member's own reference.
      const putRecord=async raw=>{
        const sha256=sha(raw),key='state-records/v1/'+sha256+'.json';
        await site.bucket.put(key,raw);return {key,sha256};
      };
      const refs=await Promise.all(['{ "approved" : true }','{ "approved": true }'].map(putRecord));
      const e=structuredClone(original);
      e.__processRecords.values.syntheticHistory=await putRecord(JSON.stringify({versions:refs.map((ref,i)=>({id:String(i),snapshot:{__immutableBody:ref}}))}));
      const state=await catalog.maintenanceState(JSON.stringify(e),site.bucket),h=JSON.parse(state.values.syntheticHistory);
      h.versions.reverse();h.note='edit in same aggregate';
      const written=JSON.parse(await state.encode({...state.values,syntheticHistory:JSON.stringify(h)}));
      const currentAggregate=await getJson(written.__processRecords.values.syntheticHistory.key);
      assert.deepEqual(currentAggregate.versions.map(v=>v.snapshot.__immutableBody),refs.toReversed());
      const m=structuredClone(original);m.__processRecords.legacySources.syntheticHistory={key:historyPath,sha256:'0'.repeat(64)};
      await assert.rejects(catalog.maintenanceState(JSON.stringify(m),site.bucket),/PREP_SOURCE_REF/);
      const tooMany=structuredClone(original);
      for(let i=0;i<33;i++){
        const value=JSON.stringify({i}),h=sha(value),key='state-records/v1/'+h+'.json';
        await site.bucket.put(key,value);tooMany.__processRecords.legacySources['bounded'+i]={key,sha256:h};
      }
      await assert.rejects(catalog.maintenanceState(JSON.stringify(tooMany),site.bucket),/PREP_DOCUMENT_LIMIT/);
    }else{
      const m=await getJson(original.__processChunks.key),entry=m.values.syntheticHistory;
      const invalid=async expected=>{
        const raw=JSON.stringify(m),h=sha(raw),key='state-chunks/v1/manifests/'+h+'.json';
        await site.bucket.put(key,raw);
        await assert.rejects(catalog.maintenanceState(JSON.stringify({...original,__processChunks:{version:1,key,sha256:h}}),site.bucket),expected);
      };
      const len=entry.bytes;entry.bytes=1024*1024;await invalid(/PREP_DOCUMENT_LIMIT/);entry.bytes=len;
      m.blocks[entry.chunks[0]].index=-1;await invalid(/PREP_SOURCE_REF/);
    }
    await assert.rejects(catalog.maintenanceState(JSON.stringify({...original,platformUsers:'[]'}),site.bucket),/PREP_ACCOUNT_MIRROR/);
    const competitor=await catalog.prepareMaintenance({intent:sha('second independently canceled intent'),revision:2,stored:encoded,items:images.map(({record,raw})=>({
      path:imageKey(record),descriptor:{size:raw.length,type:'image/webp',metadata:{sourceSha256:record.sha256,webSha256:record.web.sha256},sha256:sha(raw)},load:()=>raw}))},site.db);
    await competitor.advance();
    let erased;

    // Lose a historical member after private preparation. A stale verified
    // source read must not authorize publishing the new state.
    intercept=async key=>{
      if(!erased&&key.startsWith('maintenance/')){
        erased=await(await site.bucket.get(historyPath)).arrayBuffer();
        await site.bucket.put(historyPath,new Uint8Array(erased.byteLength));
      }
    };
    await assert.rejects(syncData(root,{open}),/PREP_SOURCE_CHANGED/);
    await unchanged();assert(erased);await site.bucket.put(historyPath,erased);
    intercept=null;
    let collision;
    const businessBucket={get:key=>site.bucket.get(key),async put(key,raw,options){
      assert.deepEqual(options.onlyIf,{etagDoesNotMatch:'*'});
      if(!collision&&!await site.bucket.head(key)){
        collision={key,raw};await site.bucket.put(key,'corrupt competing write');
      }
      return site.bucket.put(key,raw,options);
    }};
    await assert.rejects(syncData(root,{open:async()=>({...context,bucket:businessBucket})}),/PREP_SOURCE_CHANGED/);
    assert(collision);assert.equal(await(await site.bucket.get(collision.key)).text(),'corrupt competing write');
    await unchanged();await site.bucket.put(collision.key,collision.raw);
    const entered=Promise.withResolvers(),release=Promise.withResolvers();
    beforeCommit=async id=>{entered.resolve(id);await release.promise;};
    const racing=syncData(root,{open});
    try{
      const id=await Promise.race([entered.promise,racing.then(()=>{throw Error('premature publication');})]);
      assert.notEqual(id,competitor.id);
      while((await catalog.sweepMaintenance(competitor.id,true)).remaining){}
      await cut({action:'inline-shared',baseRevision:2,row:{...initial,revision:3,updated_at:'racing-writer'}});
    }finally{release.resolve();}
    await assert.rejects(racing);assert.equal((await getRow()).revision,3);assert.equal((await getRow()).values,encoded);
    assert.equal(await receipt(),null);
    beforeCommit=null;
    await assert.rejects(syncData(root,{open,afterWrite(){throw Error('lost local receipt');}}),/lost local receipt/);
    assert((await syncData(root,{open})).replayed);
    const current=await getRow(),storage=JSON.parse(current.values);
    if(records){
      assert.deepEqual(storage.__processRecords.legacySources,original.__processRecords.legacySources);
      assert.deepEqual(storage.__processRecords.values.syntheticHistory,original.__processRecords.values.syntheticHistory);
    }else{
      const m=await getJson(storage.__processChunks.key),old=await getJson(original.__processChunks.key);
      assert.deepEqual(m.values.syntheticHistory,old.values.syntheticHistory);
      for(const id of old.values.syntheticHistory.chunks)assert.deepEqual(m.blocks[id],old.blocks[id]);
    }
    const after=await pin(),manifest={format,schema,site:{project:site.project,origin:site.origin},program:site.values.PROCESS_PROGRAM_COMMIT,tables:Object.fromEntries(Object.keys(columns).map(k=>[k,[]])),documents:{},media:[],frames:[]};
    let cursor;
    do{
      const page=await cut({action:'page',job:after.job,after:cursor});
      for(const {path,value} of page.rows){
        if(path.startsWith('row/'))manifest.tables[path.split('/')[1]].push(value);
        else if(path.startsWith('state-records/'))manifest.frames.push({key:path,size:value.size});
        else manifest.media.push({key:path,type:value.type,size:value.size,sha256:value.sha256,customMetadata:value.metadata});
      }
      cursor=page.next;
    }while(cursor);
    assert.equal(manifest.tables.state_backups.length,1);assert.equal(manifest.media.length,images.length);
    const stageHeader=async(pin,m)=>{
      const h=Buffer.from(JSON.stringify({...m,createdAt:pin.cut_at})),raw=Buffer.concat([archivePrefix(h.length),h]),digest=sha(raw);
      await site.privateVersions.put('versions/'+site.project+'/'+digest,raw);return {action:'pack-begin',job:pin.job,digest};
    };
    const request=(url,body)=>site.send(url,{method:'POST',cookie,body});
    const {dst,file}=await restorePinnedFixture(t,{site,cut,request,ok,isolated,pin:after,manifest,stageHeader});
    assert(!file.includes(pw));
    for(const table of ['shared_state','state_backups']){
      const target=await dst.db.prepare('SELECT * FROM '+table).first(),source=table==='shared_state'?current:initial;
      assert.equal(target.revision,source.revision);
      const a=(await catalog.maintenanceState(target.values,dst.bucket)).values,b=(await catalog.maintenanceState(source.values,site.bucket)).values;
      for(const k of Object.keys(b).filter(k=>k!=='platformUsers'))assert.deepEqual(JSON.parse(a[k]),JSON.parse(b[k]));
      assert.equal(JSON.parse(a.platformUsers)[0].id,'frank');assert(!a.platformUsers.includes(pw));
    }
    for(const {record,raw} of images)assert.deepEqual(Buffer.from(await(await dst.bucket.get(imageKey(record))).arrayBuffer()),raw);
    assert((await catalog.maintenanceState(encoded,site.bucket)).values.syntheticHistory===values.syntheticHistory);
    t.diagnostic(JSON.stringify({codec,verifiedBytes:file.length,frames:manifest.frames.length,historyRows:1,attachments:images.length}));return;
  }
  if(large){
    assert(images.reduce((n,i)=>n+i.raw.length,0)>1024*1024);assert.equal(images[0].record.web.sha256,images[1].record.web.sha256);
    const job=()=>site.db.prepare('SELECT * FROM backup_prepare_job ORDER BY rowid DESC LIMIT 1').first();
    const hits=[];readHook=k=>{if(k.startsWith('maintenance/')){hits.push(k);if(k.endsWith('/9'))throw Error('last member verification lost');}};
    await assert.rejects(syncData(root,{open}),/last member/);await unchanged();const interrupted=await job();assert.equal(interrupted.cursor,9);
    const oldCut=await pin();assert(!(await members(oldCut)).some(e=>imagePaths.includes(e.path)));
    assert.equal((await catalog.sweepMaintenance(interrupted.id,true)).remaining,9);
    while((await catalog.sweepMaintenance(interrupted.id)).remaining){}
    assert.equal((await site.privateVersions.list({prefix:'maintenance/'})).objects.length,0);
    await assert.rejects(syncData(root,{open}),/PREP_STALE_OR_CLOSED/);
    const employee=await site.send('/api/shared-state',{method:'POST',cookie,body:{baseRevision:initial.revision,updates:{dispatchBoard:'{}'}}});await ok(employee);
    const externalValues={...JSON.parse((await getRow()).values),syntheticHistory:JSON.stringify('z'.repeat(150*1024))};
    const text=JSON.stringify(externalValues),digest=sha(text),key='snapshots/'+digest+'.json';await site.bucket.put(key,text);
    const small=JSON.stringify({__processR2:{key,sha256:digest},platformUsers:values.platformUsers});
    const revision=(await getRow()).revision+1;
    await cut({action:'inline-shared',baseRevision:revision-1,row:{id:1,revision,values:small,updated_at:'fixture'}});
    readHook=k=>{if(k.startsWith('maintenance/')&&k.endsWith('/9'))throw Error('last member');};
    await assert.rejects(syncData(root,{open}),/last member/);
    let openJob=await job();assert.notEqual(openJob.id,interrupted.id);assert.equal(openJob.cursor,9);
    readHook=k=>{if(k.startsWith('maintenance/')&&!k.endsWith('/9'))throw Error('repeated completed member');};
    await site.db.prepare("CREATE TRIGGER final_prepare BEFORE INSERT ON backup_cut_local_import BEGIN SELECT RAISE(ABORT,'last SQL'); END").run();
    await assert.rejects(syncData(root,{open}),/last SQL/);assert.equal((await getRow()).values,small);assert.equal((await job()).cursor,10);
    await site.db.prepare('DROP TRIGGER final_prepare').run();readHook=null;
    await site.db.prepare("CREATE TRIGGER ignored_alias BEFORE INSERT ON backup_prepare_body BEGIN SELECT RAISE(IGNORE); END").run();
    await assert.rejects(syncData(root,{open}));assert.equal((await getRow()).values,small);assert.equal((await job()).state,'open');
    await site.db.prepare('DROP TRIGGER ignored_alias').run();
    const prepared=await site.db.prepare('SELECT descriptor FROM backup_prepare_member WHERE job=? AND ordinal=0').bind(openJob.id).first();
    const tampered={...JSON.parse(prepared.descriptor),metadata:{}};
    await site.db.prepare('UPDATE backup_prepare_member SET descriptor=? WHERE job=? AND ordinal=0').bind(JSON.stringify(tampered),openJob.id).run();
    await assert.rejects(syncData(root,{open}));assert.equal((await getRow()).values,small);
    await site.db.prepare('UPDATE backup_prepare_member SET descriptor=? WHERE job=? AND ordinal=0').bind(prepared.descriptor,openJob.id).run();
    const priorSeq=await seq();
    beforeCommit=async()=>{await site.db.prepare('UPDATE backup_prepare_generation SET epoch=lower(hex(randomblob(16))) WHERE id=1').run();};
    await assert.rejects(syncData(root,{open}));assert.equal(await seq(),priorSeq);assert.equal((await getRow()).values,small);
    beforeCommit=null;
    await assert.rejects(syncData(root,{open,afterWrite(){throw Error('lost commit acknowledgement');}}),/lost commit/);
    assert((await syncData(root,{open})).replayed);
    const oldJob=openJob;openJob=await job();assert.notEqual(oldJob.id,openJob.id);assert.equal(openJob.state,'published');
    while((await catalog.sweepMaintenance(oldJob.id,true)).remaining){}

    while((await catalog.sweepMaintenance(openJob.id)).remaining){}
    assert.equal((await site.privateVersions.list({prefix:'maintenance/'})).objects.length,9);
    const after=await pin(),entries=await members(after);assert.equal(entries.filter(e=>imagePaths.includes(e.path)).length,10);
    assert.equal(JSON.parse((await getRow()).values).syntheticHistory,externalValues.syntheticHistory);
    assert.equal(JSON.parse((await getRow()).values).dispatchBoard,externalValues.dispatchBoard);
    for(const {raw,record} of images){
      const url='/api/canonical-assets?id='+record.sha256+'&version='+record.web.sha256;
      assert.equal((await site.send(url)).status,401);assert.deepEqual(Buffer.from(await(await ok(await site.send(url,{cookie}))).arrayBuffer()),raw);
    }
    const published=await getRow();
    await ok(await site.send('/api/shared-state',{method:'POST',cookie,body:{baseRevision:published.revision,updates:{dispatchBoard:null}}}));
    assert.equal((await getRow()).revision,published.revision+1);
    assert.deepEqual(await members(after),entries);assert(!(await members(oldCut)).some(e=>imagePaths.includes(e.path)));

    // A close while an R2 PUT is in flight cannot reclaim its key. Another job can never reuse that key.
    const current=await getRow(),record=images[0].record,bytes=images[0].raw;
    const synthetic=sha('separate logical alias'),path='canonical-images/'+synthetic+'/'+record.web.sha256+'.webp';
    const item={path,descriptor:{size:bytes.length,type:'image/webp',metadata:{sourceSha256:synthetic,webSha256:record.web.sha256},sha256:record.web.sha256},load:()=>bytes};
    const start=label=>catalog.prepareMaintenance({intent:sha(label),revision:current.revision,stored:current.values,items:[item]},site.db);
    const inFlight=await start('cancel-in-flight'),entered=Promise.withResolvers(),release=Promise.withResolvers();
    intercept=async key=>{if(key.includes(inFlight.id)){entered.resolve();await release.promise;}};
    const running=inFlight.advance();try{
      await Promise.race([entered.promise,running.then(()=>{throw Error('unexpected stage completion');})]);
      assert.deepEqual(await catalog.sweepMaintenance(inFlight.id,true),{remaining:1,pending:true});
    }finally{release.resolve();}
    await assert.rejects(running,/PREP_STALE_OR_CLOSED/);intercept=null;
    assert.equal((await catalog.sweepMaintenance(inFlight.id)).remaining,0);
    const uncertain=await start('lost physical PUT acknowledgement');
    intercept=()=>{throw Error('uncertain PUT');};await assert.rejects(uncertain.advance(),/uncertain PUT/);intercept=null;
    assert.deepEqual(await catalog.sweepMaintenance(uncertain.id,true),{remaining:1,pending:true});
    assert((await site.privateVersions.list({prefix:'maintenance/'+site.project+'/'+uncertain.id+'/'})).objects.length===1);
    const occupied=await Promise.all(['a','b','c','d'].map(start));
    await assert.rejects(start('quota'),/PREP_STALE_OR_CLOSED/);
    await site.db.prepare('UPDATE backup_prepare_job SET expires=0 WHERE id=?').bind(occupied[0].id).run();
    await assert.rejects(occupied[0].advance(),/PREP_STALE_OR_CLOSED/);
    const replacement=await start('quota');await catalog.sweepMaintenance(replacement.id,true);
    return;
  }
  const second='versions/'+site.project+'/'+next.assets[1].web.sha256;
  intercept=k=>{if(k===second)throw Error('isolated second PUT acknowledgement lost');};
  await assert.rejects(syncData(root,{open}),/second PUT/);await unchanged();
  const held=await site.db.prepare('SELECT COUNT(*) AS n FROM backup_version_hold').first();
  intercept=null;
  await site.db.prepare("CREATE TRIGGER stop_final BEFORE INSERT ON backup_cut_local_import BEGIN SELECT RAISE(ABORT,'isolated final SQL'); END").run();
  await assert.rejects(syncData(root,{open}),/isolated final SQL/);await unchanged();
  await site.db.prepare('DROP TRIGGER stop_final').run();
  await site.db.prepare("CREATE TRIGGER ignore_receipt BEFORE INSERT ON backup_cut_local_import BEGIN SELECT RAISE(IGNORE); END").run();
  await assert.rejects(syncData(root,{open}));await unchanged();
  await site.db.prepare('DROP TRIGGER ignore_receipt').run();
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  intercept=async k=>{if(k===second){entered.resolve();await release.promise;}};
  const pending=syncData(root,{open,afterWrite:()=>{throw Error('isolated committed acknowledgement lost');}});let middle;
  try{await Promise.race([entered.promise,pending.then(()=>{throw Error('missing barrier');})]);middle=await pin();await unchanged();}
  finally{intercept=null;release.resolve();}
  await assert.rejects(pending,/committed acknowledgement lost/);
  const fresh=await pin();assert.equal(fresh.seq,before.seq+1);
  assert.equal((await receipt()).seq,fresh.seq);assert.equal(await fs.readFile(baseFile(root),'utf8'),initialBase);
  const retry=await syncData(root,{open});assert(retry.replayed);assert.equal(retry.images.present,2);
  assert.equal(await seq(),fresh.seq);assert.equal((await getRow()).revision,initial.revision+1);
  assert.notEqual(await fs.readFile(baseFile(root),'utf8'),initialBase);
  await fs.unlink(baseFile(root));assert((await syncData(root,{open})).replayed);assert.equal(await seq(),fresh.seq);
  assert.deepEqual(await site.db.prepare('SELECT COUNT(*) AS n FROM backup_version_hold').first(),held);
  const oldEntries=await members(middle),freshEntries=await members(fresh);
  assert.deepEqual(await members(before),oldEntries);
  assert(!oldEntries.some(e=>imagePaths.includes(e.path)));
  for(const {record,raw} of images){
    const key=imageKey(record),entry=freshEntries.find(e=>e.path===key);
    assert.equal(entry.value.sha256,record.web.sha256);assert.equal(entry.value.metadata.sourceSha256,record.sha256);
    assert.deepEqual(Buffer.from(await(await ok(await site.send('/synthetic/cut',{cookie,method:'POST',body:{action:'read',job:fresh.job,path:key}}))).arrayBuffer()),raw);
    assert.equal(await site.bucket.head(key),null);
    const url='/api/canonical-assets?id='+record.sha256+'&version='+record.web.sha256;
    assert.equal((await site.send(url)).status,401);
    assert.deepEqual(Buffer.from(await(await ok(await site.send(url,{cookie}))).arrayBuffer()),raw);
  }
  const row=freshEntries.find(e=>e.path==='row/shared_state/1').value;
  assert(!row.values.includes(pw));assert.equal(JSON.parse((await getRow()).values).platformUsers,values.platformUsers);
  for(const r of next.assets)assert(row.values.includes('/api/canonical-assets?id='+r.sha256+'&version='+r.web.sha256));
  const current=await getRow(),baseAfter=await fs.readFile(baseFile(root),'utf8');
  await cut({action:'inline-shared',baseRevision:current.revision,row:{...current,revision:current.revision+1}});
  await assert.rejects(syncData(root,{open}),/LOCAL_IMPORT_HEAD_CHANGED/);
  assert.equal(await fs.readFile(baseFile(root),'utf8'),baseAfter);
  const last=await seq(),oversized=JSON.stringify({...JSON.parse(current.values),syntheticPadding:'x'.repeat(400*1024)});
  await site.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(oversized).run();
  await assert.rejects(syncData(root,{open}),/LOCAL_COORDINATED_INLINE_LIMIT/);
  assert.equal(await seq(),last);

}
