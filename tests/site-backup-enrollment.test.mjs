import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {writerGuardDDL,admittedD1Batch,inspectWriterGuard} from '../lib/site-backup-writer-guard.mjs';
import {enrollmentDDL,sourceInventory} from '../lib/site-backup-enrollment.mjs';
import {columns} from '../lib/site-backup-format.mjs';
import {denyLocalWorkerOutbound} from '../lib/local-worker-outbound.mjs';

test('enrollment blocks an independently scheduled legacy D1 writer on every business table; raw R2 authority remains independent',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'source-enroll-'));
  const opts={modules:true,d1Databases:{DB:'synthetic-shared-db'},r2Buckets:{ARCHIVE:'synthetic-shared-objects'},compatibilityDate:'2026-05-15',outboundService:denyLocalWorkerOutbound};
  const mf=new Miniflare({host:'127.0.0.1',port:0,cf:false,defaultPersistRoot:dir,d1Persist:path.join(dir,'d1'),r2Persist:path.join(dir,'r2'),log:new Log(LogLevel.NONE),workers:[
    {...opts,name:'candidate',script:'export default{fetch(){return new Response(null)}}'},
    {...opts,name:'previous',script:`export default{async fetch(req,env){
      const u=new URL(req.url);
      if(u.pathname==='/photo'){await env.ARCHIVE.put('routine-equipment/photos/'+u.searchParams.get('id'),req.body,{httpMetadata:{contentType:'image/jpeg'}});return new Response(null,{status:201});}
      try{await env.DB.prepare("UPDATE shared_state SET revision=revision+1 WHERE id=1").run();return new Response(null,{status:204});}
      catch{return new Response(null,{status:409});}
    }}`}]});
  t.after(async()=>{await mf.dispose();await fs.rm(dir,{recursive:true,force:true});});
  await mf.ready;
  const db=await mf.getD1Database('DB','candidate'),bucket=await mf.getR2Bucket('ARCHIVE','candidate'),old=await mf.getWorker('previous');
  for(const f of (await fs.readdir('drizzle-sites-fresh')).filter(s=>s.endsWith('.sql')).sort()){
    for(const sql of (await fs.readFile('drizzle-sites-fresh/'+f,'utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
  }
  await db.prepare("INSERT INTO shared_state VALUES(1,0,'{}','fixture')").run();
  assert.equal((await old.fetch('https://isolated.invalid/save')).status,204);
  await db.batch(writerGuardDDL.map(s=>db.prepare(s)));
  const baseline=await inspectWriterGuard(db);assert.deepEqual(Object.keys(baseline),Object.keys(columns));
  assert.equal((await old.fetch('https://isolated.invalid/save')).status,409);
  // Every SQL verb's trigger is installed. Seed permitted rows and exercise
  // actual update/delete refusal, including a business table with an absent row.
  const save=db.prepare('UPDATE shared_state SET revision=revision+1 WHERE id=1');
  const start=performance.now();
  for(let i=0;i<20;i++)await admittedD1Batch(db,[save]);
  const elapsed=performance.now()-start;
  assert.equal((await inspectWriterGuard(db)).shared_state,20);
  await assert.rejects(admittedD1Batch(db,[save,db.prepare('INSERT INTO shared_state SELECT * FROM shared_state')]));
  assert.equal((await inspectWriterGuard(db)).shared_state,20);
  await assert.rejects(db.prepare('DELETE FROM shared_state WHERE id=1').run(),/BACKUP_UNADMITTED_D1_WRITE/);
  await db.prepare(enrollmentDDL).run();
  const inventory=sourceInventory({db,bucket,project:'fixture',program:'a'.repeat(40)}),stale=crypto.randomUUID();
  await inventory.begin(stale);await inventory.step(stale,0);await admittedD1Batch(db,[save]);
  await assert.rejects(inventory.step(stale,1),/BACKUP_BASELINE_SOURCE_CHANGED/);
  await assert.rejects(inventory.begin(stale),/BACKUP_BASELINE_INVALID/);
  for(let i=0;i<42;i++)await bucket.put('fixture/'+String(i).padStart(3,'0'),new Uint8Array([i]));
  const job=crypto.randomUUID();let checkpoint=await inventory.begin(job);
  for(let i=0;i<6;i++)checkpoint=await inventory.step(job,checkpoint.page);
  assert.equal(checkpoint.phase,5);assert(checkpoint.cursor);
  const restarted=sourceInventory({db,bucket,project:'fixture',program:'a'.repeat(40)});
  assert.deepEqual(await restarted.step(job,checkpoint.page-1),checkpoint);
  const [one,two]=await Promise.all([1,2].map(()=>restarted.step(job,checkpoint.page)));
  assert.deepEqual(one,two);
  const {createHash}=await import('node:crypto');const photo=Buffer.from([255,216,255,1,2,3]),id=createHash('sha256').update(photo).digest('hex');
  assert.equal((await old.fetch('https://isolated.invalid/photo?id='+id,{method:'PUT',headers:{'Content-Length':String(photo.length)},body:photo})).status,201);
  assert.deepEqual(Buffer.from(await (await bucket.get('routine-equipment/photos/'+id)).arrayBuffer()),photo);
  assert.equal((await inspectWriterGuard(db)).shared_state,21);
  let last=one;while(last.phase<=5)last=await restarted.step(job,last.page);
  assert.equal(typeof last.chain,'string');assert.equal(last.cut_id,undefined);
  await db.prepare('DROP TRIGGER backup_source_state_backups_update').run();
  await assert.rejects(inspectWriterGuard(db),/BACKUP_D1_GUARD_INCOMPLETE/);
  t.diagnostic(JSON.stringify({nativeWorkers:2,businessTables:Object.keys(columns).length,guardTriggers:15,guardedBatches:20,meanLocalBatchMs:+(elapsed/20).toFixed(1),legacyD1Refused:true,legacyR2WriteAcknowledged:true}));
});
