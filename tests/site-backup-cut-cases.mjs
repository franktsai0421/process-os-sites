import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

export async function runCutCases(t,{isolated,seed,jpeg,hash,ok}){
  const site=await isolated(t,'cuts',{},null,false,true),sample=await seed(site);
  const owner=await site.cookie('frank',sample.password),employee=await site.cookie('employee',sample.password),admin=await site.cookie('manager',sample.password);
  const request=(body,cookie=owner)=>site.send('/synthetic/cut',{method:'POST',cookie,body});
  const call=async b=>(await ok(await request(b))).json();
  const expect=async(r,code)=>{r=await r;assert.equal(r.status,409);assert.equal((await r.json()).error,code);};
  const write=(raw,cookie=employee)=>site.send('/api/routine-equipment/photo',{method:'PUT',cookie,headers:{'content-type':'image/jpeg'},body:raw});
  const photoKey=raw=>'routine-equipment/photos/'+hash(raw);
  const job=randomUUID(),emptyJob=randomUUID();
  await expect(request({action:'pin',job}),'TEST_REFUSED'); // no schema or automatic DDL
  for(const sql of (await fs.readFile('lib/site-backup-cut-schema.sql','utf8')).split('--> statement-breakpoint'))await site.db.prepare(sql.trim()).run();
  await site.db.prepare('INSERT INTO backup_cut_site VALUES(1,?,?)').bind(site.project,site.values.PROCESS_PROGRAM_COMMIT).run();
  const pre=await call({action:'pin',job:emptyJob});assert.equal(pre.seq,0);
  await expect(request({action:'pin',job},employee),'CUT_OWNER');
  await expect(request({action:'pin',job},admin),'CUT_OWNER');
  const raw=Buffer.concat([jpeg,Buffer.from('standalone')]),key=photoKey(raw);
  assert.equal((await (await ok(await write(raw))).json()).id,hash(raw));
  const before=await call({action:'pin',job}),cutTime=Date.parse(before.cut_at);assert.equal(before.seq,1);assert(Number.isFinite(cutTime));
  assert.deepEqual(await call({action:'pin',job}),before);
  assert.deepEqual((await call({action:'page',job:emptyJob})).rows,[]);
  // An upload and a pin arrive concurrently. Its DB commit assigns the
  // operation to exactly one side even when its R2 body already exists.
  const raceJob=randomUUID(),racing=Buffer.concat([jpeg,Buffer.from('racing')]);
  const [raced]=await Promise.all([call({action:'pin',job:raceJob}),write(racing).then(ok)]);
  const seen=(await call({action:'page',job:raceJob})).rows.some(x=>x.path===photoKey(racing));
  assert.equal(seen,raced.seq===2);assert.equal(await site.bucket.head(key),null);
  const fresh=await site.send('/api/routine-equipment/photo?id='+hash(raw),{cookie:employee});
  assert.equal(hash(Buffer.from(await (await ok(fresh)).arrayBuffer())),hash(raw));
  const replace={action:'photo',operation:randomUUID(),expectedSequence:2,path:key,type:'image/jpeg',metadata:{uploadId:'v2'},raw:Array.from(raw)};
  const competing={...replace,operation:randomUUID(),metadata:{uploadId:'loser'}};
  const received=await Promise.all([request(replace),request(competing)]);
  assert.deepEqual(received.map(r=>r.status).sort(),[200,409]);const winner=received[0].status===200?replace:competing;
  assert.equal(await call(winner),3);
  await expect(request({...winner,metadata:{uploadId:'different'}}),'CUT_REPLAY_CONFLICT');
  await expect(request({...winner,metadata:{sessionToken:'forbidden'}}),'TEST_REFUSED');
  const row=await call({action:'page',job});assert.deepEqual(row.rows[0].value.metadata,{});
  await call({action:'cancel',job:emptyJob});await call({action:'cancel',job:raceJob});
  const replacement=randomUUID();await call({action:'pin',job:replacement});
  assert.deepEqual((await call({action:'page',job:replacement})).rows.find(r=>r.path===key).value.metadata,winner.metadata);
  const gone={action:'retire',operation:randomUUID(),expectedSequence:3,path:key};
  assert.equal(await call(gone),4);assert.equal(await call(gone),4);
  assert.deepEqual(Buffer.from(await (await ok(await request({action:'read',job,path:key}))).arrayBuffer()),raw);
  assert.equal((await site.send('/api/routine-equipment/photo?id='+hash(raw),{cookie:employee})).status,404);
  await call({action:'cancel',job:replacement});await expect(request({action:'pin',job:replacement}),'CUT_NOT_ACTIVE');

  const event='event-'+randomUUID(),z=await call({action:'report-bytes',event});
  const receipt={id:'AE-'+randomUUID(),actor_id:'employee',operation_id:randomUUID(),digest:z.sha256,generated_at:z.generatedAt,
    modules:'["equipment"]',ids:JSON.stringify([event]),count:1,size:z.raw.length,sha256:z.sha256};
  const publish={action:'report',operation:randomUUID(),expectedSequence:4,row:receipt,sourceRevision:7,raw:z.raw};
  await expect(request({...publish,sourceRevision:8}),'TEST_REFUSED');
  assert.equal(await site.db.prepare('SELECT 1 FROM access_event_exports WHERE id=?').bind(receipt.id).first(),null);
  assert.equal(await call(publish),5);assert.equal(await call(publish),5);
  await expect(request({...publish,operation:randomUUID(),expectedSequence:5}),'TEST_REFUSED'); // native uniqueness rolls back sequence and entries
  const reportJob=randomUUID(),reportCut=await call({action:'pin',job:reportJob});assert.equal(reportCut.seq,5);
  const reportPath='access-events/v1/exports/'+receipt.id+'.zip';
  assert.deepEqual((await call({action:'page',job:reportJob})).rows.find(r=>r.path==='row/access_event_exports/'+receipt.id).value,receipt);
  await call({action:'retire',operation:randomUUID(),expectedSequence:5,path:reportPath});
  assert.equal(await site.db.prepare('SELECT 1 FROM access_event_exports WHERE id=?').bind(receipt.id).first(),null);
  assert.equal(hash(Buffer.from(await (await ok(await request({action:'read',job:reportJob,path:reportPath}))).arrayBuffer())),z.sha256);
  await expect(request({action:'page',job:reportJob},admin),'CUT_OWNER');
  const priv='versions/'+site.project+'/'+z.sha256;
  await site.privateVersions.put(priv,Buffer.alloc(z.raw.length,2));await expect(request({action:'read',job:reportJob,path:reportPath}),'CUT_BLOB_HASH');
  await site.privateVersions.put(priv,Buffer.alloc(1));await expect(request({action:'read',job:reportJob,path:reportPath}),'CUT_BLOB_MISSING');
  await site.privateVersions.delete(priv);await expect(request({action:'read',job:reportJob,path:reportPath}),'CUT_BLOB_MISSING');
  await call({action:'cancel',job:reportJob});
  const indexJob=randomUUID(),newIndexJob=randomUUID();
  const indexPhoto=async(raw,expectedSequence)=>{
    const digest=hash(raw),asset={path:'/process/iqc-media/fixture.jpg',sha256:digest,key:'company-assets/objects/'+digest,bytes:raw.length,permissions:['equipment.view'],contentType:'image/jpeg'};
    const index={format:'PROCESS_OS_COMPANY_ASSETS_V1',assets:[asset]};
    await call({action:'image-index',operation:randomUUID(),expectedSequence,index,images:[Array.from(raw)]});return index;
  };
  const first=await indexPhoto(raw,6);await call({action:'pin',job:indexJob});
  const second=await indexPhoto(racing,7);await call({action:'pin',job:newIndexJob});
  for(const [j,expected,image] of [[indexJob,first,raw],[newIndexJob,second,racing]]){
    const body=await ok(await request({action:'read',job:j,path:'company-assets/index.json'}));assert.deepEqual(await body.json(),expected);
    const file=await ok(await request({action:'read',job:j,path:expected.assets[0].key}));assert.equal(hash(Buffer.from(await file.arrayBuffer())),hash(image));
  }
  await call({action:'cancel',job:indexJob});await call({action:'cancel',job:newIndexJob});
  // Independent employee operations may share the same observed sequence.
  const writes=['left','right'].map(v=>{const input=Buffer.concat([jpeg,Buffer.from(v)]);return {action:'photo',operation:randomUUID(),expectedSequence:8,path:photoKey(input),raw:Array.from(input),type:'image/jpeg'};});
  assert.deepEqual((await Promise.all(writes.map(call))).sort((a,b)=>a-b),[9,10]);
  const costs=[];
  for(let i=0;i<66;i++){
    const input=Buffer.concat([jpeg,Buffer.from('census '+i)]),start=performance.now();
    await call({action:'photo',operation:randomUUID(),expectedSequence:10,path:photoKey(input),raw:Array.from(input),type:'image/jpeg'});
    costs.push(performance.now()-start);
  }
  const resume=randomUUID();await call({action:'pin',job:resume});
  await expect(request({action:'advance',job:resume,page:2}),'CUT_PAGE_ORDER');
  const a=await call({action:'advance',job:resume,page:1});
  assert(a.next);assert(a.rows.length<=32);
  await site.config({}); // recreate worker; persisted D1 and private R2 survive a lost response
  assert.deepEqual(await call({action:'progress',job:resume}),{cut:a.cut,pages:1,done:false});
  assert.deepEqual(await call({action:'advance',job:resume,page:1}),a);
  assert.equal((await call({action:'pin',job:resume})).cut_id,a.cut.cut_id);
  const concurrentInput=Buffer.concat([jpeg,Buffer.from('after resumed page')]);
  await ok(await write(concurrentInput));
  const [b,duplicate]=await Promise.all([1,2].map(()=>call({action:'advance',job:resume,page:2})));
  assert.deepEqual(b,duplicate);const last=await call({action:'advance',job:resume,page:3});assert.equal(last.next,null);
  const rows=[...a.rows,...b.rows,...last.rows];assert.equal(new Set(rows.map(r=>r.path)).size,rows.length);assert(!rows.some(r=>r.path===photoKey(concurrentInput)));
  assert.deepEqual(await call({action:'progress',job:resume}),{cut:a.cut,pages:3,done:true});
  await expect(request({action:'advance',job:resume,page:4}),'CUT_PAGE_ORDER');
  const other=randomUUID(),fourth=randomUUID();await call({action:'pin',job:other});await call({action:'pin',job:fourth});
  await expect(request({action:'pin',job:randomUUID()}),'CUT_NOT_ACTIVE');
  await site.db.prepare('UPDATE backup_cut_pin SET expires_at=unixepoch()-1 WHERE job=?').bind(other).run();
  await expect(request({action:'pin',job:other}),'CUT_NOT_ACTIVE');
  const released=randomUUID();await call({action:'pin',job:released});await call({action:'cancel',job:released});
  costs.sort((a,b)=>a-b);t.diagnostic(JSON.stringify({privatePhotoCommits:costs.length,localRequestMedianMs:+costs[33].toFixed(1),localRequestP95Ms:+costs[62].toFixed(1),resumedPages:3,duplicatePageVerified:true}));
  // All restoration-relevant photo namespaces, including media written by a
  // read. Both receipt-bearing modules bind the producer receipt and body.
  let observed=(await site.db.prepare('SELECT MAX(seq) AS n FROM backup_cut_commit').first()).n;
  const roots=['iqc/photos','ipqc-ab/photos','ipqc-c/photos','tooling/photos','routine-fqc/photos','routine-iqc/photos','mold-inspection/photos','piece-calibration/photos','process-authoring/photos/line_A','piece-calibration/recovery/v1/media/piece-calibration/photos','piece-calibration/recovery/v1/media/routine-equipment/photos','delivery/media'];
  const paths=[];
  for(const root of roots){
    const data=Buffer.concat([jpeg,Buffer.from('isolated '+root)]),id=hash(data),type='image/jpeg';
    const mediaId=root==='delivery/media'?hash('data:'+type+';base64,'+data.toString('base64')):id;
    const path=root+'/'+mediaId,operation=randomUUID(),body={action:'photo',operation,expectedSequence:observed,path,raw:Array.from(data),type};
    if(root==='ipqc-ab/photos')body.upload={actorId:'worker',uploadId:operation,receipt:{actorId:'worker',uploadId:operation,id}};
    if(root==='routine-fqc/photos')body.upload={actorId:'worker',uploadId:id,receipt:{scope:'routine-fqc:page',inputHash:id,photoId:id,contentType:type,bytes:data.length}};
    const seq=await call(body);assert(seq>observed);observed=seq;paths.push(path);
    if(body.upload){
      const rows=(await site.db.prepare('SELECT path FROM backup_cut_entry WHERE seq=?').bind(seq).all()).results;
      assert.equal(rows.length,2);assert(rows.some(r=>r.path===path));assert(rows.some(r=>r.path.includes('uploads/')));
    }
  }
  await call({action:'cancel',job:resume});await call({action:'cancel',job:fourth});
  const mediaJob=randomUUID();await call({action:'pin',job:mediaJob});
  for(const path of paths)assert((await request({action:'read',job:mediaJob,path})).ok);
  const partBody=Buffer.from('synthetic staged bytes'),stage=()=>site.send('/synthetic/stage?job='+mediaJob,{method:'POST',cookie:owner,body:partBody});
  const staged=await (await ok(await stage())).json();assert.deepEqual(await (await ok(await stage())).json(),staged);
  await expect(request({action:'sweep',job:mediaJob}),'CUT_RETENTION');
  const cap=await site.db.prepare('SELECT SUM(size) AS b FROM backup_delivery_object WHERE job=?').bind(mediaJob).first();assert.equal(cap.b,partBody.length);
  // Unresolved provider acknowledgement keeps its object/charge after expiry.
  await site.db.prepare('INSERT INTO backup_delivery_attempt VALUES(?,?,?)').bind(mediaJob,staged.sha,randomUUID()).run();
  await call({action:'cancel',job:mediaJob});assert.equal((await call({action:'sweep',job:mediaJob})).pending,1);
  assert(await site.privateVersions.head('deliveries/'+site.project+'/'+mediaJob+'/'+staged.sha));
  const quotaJob=randomUUID();await call({action:'pin',job:quotaJob});
  await site.db.prepare(`WITH RECURSIVE nums(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM nums WHERE n<127)
    INSERT INTO backup_delivery_object(job,sha,size) SELECT ?,printf('%064x',n),4194304-CASE WHEN n=0 THEN 4 ELSE 0 END FROM nums`).bind(quotaJob).run();
  const lastSlot=await Promise.all(['abcd','efgh'].map(s=>site.send('/synthetic/stage?job='+quotaJob,{method:'POST',cookie:owner,body:Buffer.from(s)})));
  assert.deepEqual(lastSlot.map(r=>r.status).sort(),[200,409]);assert.equal((await lastSlot.find(r=>r.status===409).json()).error,'CUT_STAGE_QUOTA');
  const reserved=await site.db.prepare('SELECT SUM(size) AS bytes FROM backup_delivery_object WHERE job=?').bind(quotaJob).first();
  assert.equal(reserved.bytes,512*1024**2);await call({action:'cancel',job:quotaJob});
  await site.config({PROCESS_IMPORT_OWNER_ID:'manager'});await expect(request({action:'page',job}),'CUT_OWNER');
  await site.config({PROCESS_IMPORT_OWNER_ID:'frank',CUT_PROJECT:'appgprj_wrong'});await expect(request({action:'page',job}),'CUT_SITE');
}
