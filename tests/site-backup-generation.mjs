import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';

export async function provisionCatalog(site){
  for(const sql of (await fs.readFile('lib/site-backup-cut-schema.sql','utf8')).split('--> statement-breakpoint'))await site.db.prepare(sql.trim()).run();
  await site.db.prepare('INSERT INTO backup_cut_site VALUES(1,?,?)').bind(site.project,site.values.PROCESS_PROGRAM_COMMIT).run();
}

export async function generationCase(t,{isolated,seed,jpeg,hash,ok}){
  let hold=false;
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  const oldBarrier=async()=>{if(hold){entered.resolve();await release.promise;}return new Response(null,{status:204});};
  const site=await isolated(t,'generation',{},null,false,true,{oldBarrier});
  const sample=await seed(site),{password}=sample;
  // Self-contained auth fixture so the new worker does not need an account or
  // state read binding to the legacy bucket.
  await site.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(JSON.stringify(sample.values)).run();
  const employee=await site.cookie('employee',password),owner=await site.cookie('frank',password);
  await provisionCatalog(site);
  const route='/api/routine-equipment/photo',logical=id=>'routine-equipment/photos/'+id;
  const send=(body)=>site.send('/synthetic/cut',{method:'POST',cookie:owner,body,worker:'next'});
  const call=async body=>(await ok(await send(body))).json();
  const upload=async(worker,raw)=>{const r=await site.send(route,{method:'PUT',cookie:employee,worker,headers:{'content-type':'image/jpeg'},body:raw});if(r.status!==200)assert.fail('synthetic route '+r.status+' '+(await r.text()).slice(0,96));assert.equal((await r.json()).id,hash(raw));};
  const a=Buffer.concat([jpeg,Buffer.from('old copied')]),b=Buffer.concat([jpeg,Buffer.from('new generation')]),late=Buffer.concat([jpeg,Buffer.from('old in flight')]);
  const id=hash(a),aKey=logical(id);
  await upload('old',a);
  const pin=await site.bucket.head(aKey);
  const copy={action:'enroll-equipment',operation:randomUUID(),id,etag:pin.etag,version:pin.version};
  assert.equal((await (await send({...copy,version:'stale'})).json()).error,'CUT_LEGACY_CHANGED');
  assert.equal(await call(copy),1);assert.equal(await call(copy),1);
  await upload('next',b);
  assert.equal((await site.send('/synthetic/old-write',{method:'PUT',worker:'next'})).status,405);
  assert.equal(await site.bucket.head(logical(hash(b))),null);
  hold=true;const latePut=upload('old',late);
  let cut,job=randomUUID();
  try{
    await entered.promise;
    assert.equal(await site.bucket.head(logical(hash(late))),null);
    cut=await call({action:'pin',job});assert.equal(cut.seq,2);
  }finally{release.resolve();}
  await latePut;hold=false;
  assert(await site.bucket.head(logical(hash(late))));
  // Existing older code uploads to its own namespace, even when the same new
  // photo already exists. Administrative replacement/deletion also stay there.
  await upload('old',b);
  await site.bucket.put(aKey,Buffer.from('invalid replacement'),{httpMetadata:{contentType:'image/jpeg'}});
  assert.equal((await (await send(copy)).json()).error,'CUT_LEGACY_CHANGED');
  await site.bucket.delete(logical(hash(b)));
  const collision=await site.bucket.head(aKey);
  const invalid=await send({...copy,operation:randomUUID(),etag:collision.etag,version:collision.version});
  assert.equal(invalid.status,409);
  const fetchPhoto=async key=>Buffer.from(await (await ok(await site.send(route+'?id='+key,{cookie:employee,worker:'next'}))).arrayBuffer());
  assert.deepEqual(await fetchPhoto(id),a);assert.deepEqual(await fetchPhoto(hash(b)),b);
  for(const raw of [a,b])assert.deepEqual(Buffer.from(await (await ok(await send({action:'read',job,path:logical(hash(raw))}))).arrayBuffer()),raw);
  assert.equal((await site.send(route+'?id='+hash(late),{cookie:employee,worker:'next'})).status,404);
  assert.deepEqual(await call({action:'pin',job}),cut);
  assert.deepEqual((await call({action:'page',job})).rows.map(v=>v.path).sort(),[aKey,logical(hash(b))].sort());
  const refused=await site.send('/api/site-backup?action=export',{method:'POST',cookie:owner});
  assert.equal(refused.status,409);assert.equal((await refused.json()).error,'BACKUP_SOURCE_CUT_UNAVAILABLE');
  assert.equal((await site.db.prepare('SELECT COUNT(*) AS n FROM backup_cut_ready').first()).n,0);
  t.diagnostic(JSON.stringify({distinctMediaBuckets:2,verifiedCopies:1,oldUploadAfterPin:true,unchangedPinnedPhotos:2,wholeSiteReady:false}));
}

export async function projectedRowsCase(t,{isolated,seed,ok}){
  const site=await isolated(t,'rowwriters',{ACCESS_EVENTS_ENABLED:'1'},null,false,true);
  const sample=await seed(site),owner=await site.cookie('frank',sample.password);
  await provisionCatalog(site);
  const send=body=>site.send('/synthetic/cut',{method:'POST',cookie:owner,body});
  const call=async body=>(await ok(await send(body))).json();
  const event=await site.db.prepare('SELECT * FROM access_events LIMIT 1').first();
  const update={id:event.id,version:event.version,status:'handled',operationId:randomUUID(),note:'check again'};
  const route='/api/access-events?action=update',updateEvent=(cookie,body)=>site.send(route,{method:'POST',cookie,body});
  const earlier=randomUUID();await call({action:'pin',job:earlier});
  // The real handler authenticates before the injected store runs.
  assert.equal((await updateEvent('',update)).status,401);
  await ok(await updateEvent(owner,update));assert((await (await ok(await updateEvent(owner,update))).json()).replayed);
  assert.equal((await updateEvent(owner,{...update,note:'changed'})).status,409);
  assert.equal((await updateEvent(owner,{...update,operationId:randomUUID(),note:'stale version'})).status,409);
  const stored=await site.db.prepare('SELECT * FROM access_events WHERE id=?').bind(event.id).first();
  const isolatedJob=randomUUID();assert.equal((await call({action:'pin',job:isolatedJob})).seq,1);
  assert.deepEqual((await call({action:'page',job:isolatedJob})).rows[0].value,stored);
  assert.equal((await call({action:'page',job:earlier})).rows.length,0);
  const now=new Date().toISOString(),sensitive=randomUUID(),before=await site.db.prepare('SELECT revision FROM shared_state WHERE id=1').first();
  const values=JSON.stringify({platformUsers:sample.values.platformUsers,processCustomRoles:'[]',processRoleTemplateOverrides:'{}',draft:JSON.stringify({author:'employee',value:'one',oldPassword:sensitive})});
  const row={id:1,revision:before.revision+1,values,updated_at:now};
  assert.equal(await call({action:'inline-shared',row,baseRevision:before.revision}),2);
  const history={id:randomUUID(),revision:row.revision,values,created_at:now,reason:'snapshot',actor:'employee'};
  assert.equal(await call({action:'inline-history',row:history}),3);
  const pin=randomUUID();await call({action:'pin',job:pin});
  const rows=(await call({action:'page',job:pin})).rows;
  for(const [name,src] of [['shared_state',row],['state_backups',history]]){
    const captured=rows.find(v=>v.path==='row/'+name+'/'+src.id).value;
    assert(!JSON.stringify(captured).includes(sample.password));assert(!JSON.stringify(captured).includes(sensitive));
    const parsed=JSON.parse(captured.values);assert.equal(JSON.parse(parsed.draft).author,'employee');
    assert(JSON.parse(parsed.platformUsers).some(u=>u.id==='inactive'&&u.enabled===false));
  }
  const next={...row,revision:row.revision+1};
  for(const blocked of [
    {row,baseRevision:before.revision},
    {row:next,baseRevision:before.revision},
    {row:next,baseRevision:row.revision,expected:{...next,updated_at:'wrong'}},
    {row:{...next,values:JSON.stringify({__processR2:{key:'snapshots/'+'0'.repeat(64)+'.json',sha256:'0'.repeat(64)}})},baseRevision:row.revision}
  ])assert.equal((await send({action:'inline-shared',...blocked})).status,409);
  assert.equal((await site.db.prepare('SELECT revision FROM shared_state WHERE id=1').first()).revision,row.revision);
  assert.equal((await site.db.prepare('SELECT MAX(seq) AS seq FROM backup_cut_commit').first()).seq,3);
  assert.deepEqual((await call({action:'page',job:pin})).rows,rows);
}
