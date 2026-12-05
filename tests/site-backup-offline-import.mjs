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
import {sha} from '../lib/site-backup-format.mjs';
import {provisionCatalog} from './site-backup-generation.mjs';

export async function offlineImport(t,{isolated,ok}){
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
  let intercept=null;
  const privateBucket={get:(...args)=>site.privateVersions.get(...args),put:async(key,...args)=>{
    const result=await site.privateVersions.put(key,...args);
    await intercept?.(key);
    return result;
  }};
  const catalog=cutCatalog({db:site.db,privateBucket,project:site.project,program:site.values.PROCESS_PROGRAM_COMMIT,getAuthority:()=>{throw Error('not an owner route');}});
  const context={db:site.db,bucket:site.bucket,catalog,proxy:{dispose:async()=>{}}};
  const open=async()=>context;
  const pw=randomUUID(),values={platformUsers:JSON.stringify([{id:'frank',name:'Owner',role:'admin',enabled:true,authEpoch:1,password:pw}]),bomOverrides:JSON.stringify({synthetic:[{itemCode:'testpart',itemName:'Part',unit:'pc',specification:'fixture'}]}),canonicalQuality:'{"fqc":[],"iqc":[],"ipqc":[]}'};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),'synthetic').run();
  const cookie=await site.cookie('frank',pw);
  const cut=async body=>(await ok(await site.send('/synthetic/cut',{method:'POST',cookie,body}))).json();
  const pin=async()=>{const job=randomUUID();return {job,...await cut({action:'pin',job})};};
  await cut({action:'inline-shared',baseRevision:1,row:{id:1,revision:2,values:JSON.stringify(values),updated_at:'synthetic'}});
  const before=await pin(),getRow=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first(),initial=await getRow();
  const domains=project(root,values,{}),manifest=writePackage(root,domains);
  recordBase(root,{domains,manifest});const initialBase=await fs.readFile(baseFile(root),'utf8');
  const images=await Promise.all(['blue','red'].map(async color=>{
    const raw=await sharp({create:{width:2,height:2,channels:3,background:color}}).webp().toBuffer(),digest=sha(raw),id=sha(color);
    const record={id:'asset:'+id,sha256:id,bytes:raw.length,mime:'image/webp',web:{version:digest,sha256:digest,path:'assets/web/'+digest+'.webp',mime:'image/webp',bytes:raw.length,width:2,height:2}};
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
  const last=await seq(),large=JSON.stringify({...JSON.parse(current.values),syntheticPadding:'x'.repeat(128*1024)});
  await site.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(large).run();
  await assert.rejects(syncData(root,{open}),/LOCAL_COORDINATED_INLINE_LIMIT/);
  assert.equal(await seq(),last);

}
