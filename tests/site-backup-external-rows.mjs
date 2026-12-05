import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionCatalog} from './site-backup-generation.mjs';

export async function runExternalRows(t,{isolated,seed,hash,jpeg,ok}){
  let intercept=null;
  const rowProbe=async req=>{await intercept?.(await req.text());return new Response(null,{status:204});};
  const releaseToken=randomUUID();
  const site=await isolated(t,'externalrows',{WEB_FEEDBACK_ENABLED:'1',PROCESS_RELEASE_DISABLED:'false',PROCESS_RELEASE_TOKEN:releaseToken},null,false,true,{rowProbe});
  const data=await seed(site),owner=await site.cookie('frank',data.password),manager=await site.cookie('manager',data.password);
  await provisionCatalog(site);
  const post=b=>site.send('/synthetic/cut',{method:'POST',cookie:owner,body:b});
  const call=async b=>(await ok(await post(b))).json();
  const pin=async()=>{const job=randomUUID();return {job,...await call({action:'pin',job})};};
  const page=async cut=>(await call({action:'page',job:cut.job})).rows;
  const read=async(cut,key)=>Buffer.from(await (await ok(await post({action:'read',job:cut.job,path:key}))).arrayBuffer());
  const close=cut=>call({action:'cancel',job:cut.job});
  const encode=async(route,v)=>(await ok(await site.send(route,{method:'POST',body:v}))).text();
  const current=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first();
  const sequence=async()=>(await site.db.prepare('SELECT MAX(seq) AS s FROM backup_cut_commit').first()).s||0;
  function stopAt(key){
    const hit=Promise.withResolvers(),release=Promise.withResolvers();
    intercept=async k=>{if(k===key){hit.resolve();await release.promise;}};
    return {entered:hit.promise,resume(){intercept=null;release.resolve();}};
  }
  const now='2026-12-02T00:00:00Z';
  const values={platformUsers:data.values.platformUsers,draft:JSON.stringify({actor:'employee',text:'歷史 Việt'.repeat(4500),passwordHash:'never-retain'}),processAccessControl:data.values.processAccessControl};
  const records=JSON.parse(await encode('/synthetic/encode',values)),ref=records.__processRecords.values.draft;
  const allocation=JSON.stringify({version:1,errors:[],items:[],equipment:[],categories:[]}),allocKey='state-records/v1/'+hash(allocation)+'.json';
  await site.bucket.put(allocKey,allocation);
  records.__processRecords.legacySources={draft:ref};
  records.__processRecords.allocations={routineEquipmentControl:{key:allocKey,sha256:hash(allocation)}};
  const good=JSON.stringify(records);
  const chunked=await encode('/synthetic/chunked',values),manifest=JSON.parse(chunked).__processChunks;
  const pack=Object.values(JSON.parse(await (await site.bucket.get(manifest.key)).text()).blocks)[0].pack;
  const monolith=JSON.stringify(values),snap='snapshots/'+hash(monolith)+'.json';
  await site.bucket.put(snap,monolith);
  let row=await current();
  const nextRow=(values)=>({id:1,revision:row.revision+1,values,updated_at:now});
  const denied=async b=>assert.equal((await post(b)).status,409);
  for(const [layout,raw] of [['record',good],['chunk',chunked],['snapshot',JSON.stringify({__processR2:{key:snap,sha256:hash(monolith)},platformUsers:values.platformUsers})]]){
    const next=nextRow(raw);
    const block=stopAt(layout==='record'?ref.key:layout==='chunk'?'state-chunks/v1/packs/'+pack:snap);
    const publication=post({action:'inline-shared',baseRevision:row.revision,row:next});
    let before;try{await Promise.race([block.entered,publication.then(()=>{throw Error('source read missing');})]);before=await pin();}finally{block.resume();}
    await ok(await publication);
    const after=await pin();assert.equal(after.seq,before.seq+1);
    const stored=(await page(after)).find(v=>v.path==='row/shared_state/1').value;
    assert.equal(stored.revision,next.revision);assert(!stored.values.includes('never-retain'));assert(!stored.values.includes(data.password));
    const projected=JSON.parse(stored.values);
    if(layout==='record'){
      assert.equal(projected.__processRecords.values.draft.key,projected.__processRecords.legacySources.draft.key);
      assert.equal((await read(after,projected.__processRecords.allocations.routineEquipmentControl.key)).toString(),allocation);
    }
    if(layout==='chunk')assert.equal(JSON.parse(projected.draft).text,JSON.parse(values.draft).text);
    else{
      const path=layout==='record'?projected.__processRecords.values.draft.key:projected.__processR2.key;
      const body=(await read(after,path)).toString();assert(!body.includes('never-retain')&&!body.includes(data.password));
      assert.equal(layout==='record'?JSON.parse(body).text:JSON.parse(JSON.parse(body).draft).text,JSON.parse(values.draft).text);
    }
    const h={id:randomUUID(),revision:next.revision,values:raw,reason:'retained',actor:'employee',created_at:now};
    await call({action:'inline-history',row:h});
    const history=await pin(),saved=(await page(history)).find(v=>v.path==='row/state_backups/'+h.id);
    assert(saved);assert.equal(saved.value.actor,'employee');assert.equal(saved.value.values,stored.values);
    assert(!(await page(after)).some(v=>v.path===saved.path));
    await close(before);await close(after);await close(history);row=await current();
    if(layout!=='snapshot'){
      const userWrite=await site.send('/api/shared-state',{method:'POST',cookie:owner,body:{baseRevision:row.revision,updates:{dispatchBoard:JSON.stringify({layout})}}});
      await ok(userWrite);row=await current();assert.equal(row.revision,next.revision+1);
      assert(Object.hasOwn(JSON.parse(row.values),layout==='record'?'__processRecords':'__processChunks'));
      const capture={action:'capture',values:{dispatchBoard:JSON.stringify({layout,origin:'capture'})}};
      assert.equal((await site.send('/api/release-state',{method:'POST',body:capture})).status,403);
      const r=await ok(await site.send('/api/release-state',{method:'POST',headers:{'X-Process-Release-Token':releaseToken},body:capture}));
      const result=await r.json(),at=await pin();
      const captured=await site.db.prepare('SELECT * FROM state_backups WHERE id=?').bind(result.id??result.backupId).first();
      assert(captured);const entries=await page(at);
      assert.equal(entries.find(e=>e.path==='row/shared_state/1').value.revision,row.revision);
      assert.equal(entries.find(e=>e.path==='row/state_backups/'+captured.id).value.reason,captured.reason);
      const deletedField=await site.send('/api/shared-state',{method:'POST',cookie:owner,body:{baseRevision:row.revision,updates:{dispatchBoard:null}}});
      await ok(deletedField);row=await current();
      const removed=await pin(),past=JSON.parse(entries.find(e=>e.path==='row/shared_state/1').value.values),
        present=JSON.parse((await page(removed)).find(e=>e.path==='row/shared_state/1').value.values);
      const field=layout==='record'?o=>o.__processRecords.values.dispatchBoard:o=>o.dispatchBoard;
      assert(field(past));assert(!field(present));assert.equal((await page(at)).find(e=>e.path==='row/shared_state/1').value.revision,row.revision-1);
      await close(removed);await close(at);
    }
  }
  const oversized=JSON.stringify({text:'x'.repeat(1024*1024)}),oversizePath='snapshots/'+hash(oversized)+'.json';
  await site.bucket.put(oversizePath,oversized);
  await denied({action:'inline-shared',baseRevision:row.revision,row:nextRow(JSON.stringify({__processR2:{key:oversizePath,sha256:hash(oversized)}}))});
  const expanded=JSON.parse(await (await site.bucket.get(manifest.key)).text());
  expanded.values.draft.bytes=1024*1024+1;
  const manifestText=JSON.stringify(expanded),badManifest='state-chunks/v1/manifests/'+hash(manifestText)+'.json';
  await site.bucket.put(badManifest,manifestText);
  await denied({action:'inline-shared',baseRevision:row.revision,row:nextRow(JSON.stringify({__processChunks:{version:1,key:badManifest,sha256:hash(manifestText)}}))});
  const snapshot=await sequence(),source=await site.bucket.get(ref.key),raw=await source.text();
  await site.bucket.put(ref.key,'{}');
  await denied({action:'inline-shared',baseRevision:row.revision,row:nextRow(good)});
  await site.bucket.put(ref.key,raw);
  // Stale authority mirror, missing pack, malformed JSON, and rolled-back SQL.
  await denied({action:'inline-shared',baseRevision:row.revision,row:nextRow(JSON.stringify({...JSON.parse(good),platformUsers:'[]'}))});
  const pk='state-chunks/v1/packs/'+pack,savedPack=await (await site.bucket.get(pk)).text();
  await site.bucket.delete(pk);await denied({action:'inline-shared',baseRevision:row.revision,row:nextRow(chunked)});await site.bucket.put(pk,savedPack);
  await denied({action:'inline-shared',baseRevision:row.revision,row:nextRow(good),expected:{...nextRow(good),updated_at:'different'}});
  assert.equal(await sequence(),snapshot);assert.equal((await current()).revision,row.revision);

  // The calibration recovery primitive is conditional, including conflicts on
  // an already enrolled missing original while archived media is being read.
  const id=hash(jpeg),key='piece-calibration/photos/'+id,archived='piece-calibration/recovery/v1/media/'+key;
  const photoOp=()=>({action:'photo',operation:randomUUID(),path:key,raw:[...jpeg],type:'image/jpeg'});
  await call({...photoOp(),expectedSequence:await sequence()});
  const retire=async()=>call({action:'retire',operation:randomUUID(),expectedSequence:await sequence(),path:key});
  await retire();await site.bucket.put(archived,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  const repair={action:'inline-shared',baseRevision:row.revision,row:nextRow(good),checkpointMedia:[{key,size:jpeg.length,mime:'image/jpeg'}]};
  const barrier=stopAt(archived),inFlight=post(repair);
  try{await Promise.race([barrier.entered,inFlight.then(()=>{throw Error('archive read missing');})]);await call({...photoOp(),expectedSequence:await sequence(),metadata:{uploadId:'newer'}});}finally{barrier.resume();}
  assert.equal((await inFlight).status,409);assert.equal((await current()).revision,row.revision);
  await retire();
  const other=Buffer.concat([jpeg,Buffer.from('second original')]),otherKey='routine-equipment/photos/'+hash(other);
  await call({action:'photo',operation:randomUUID(),path:otherKey,raw:[...other],type:'image/jpeg',expectedSequence:await sequence()});
  await call({action:'retire',operation:randomUUID(),path:otherKey,expectedSequence:await sequence()});
  const archivedOther='piece-calibration/recovery/v1/media/'+otherKey;
  repair.checkpointMedia.push({key:otherKey,size:other.length,mime:'image/jpeg'});
  const missing=await pin(),seq=await sequence();
  const objects=async()=>(await site.privateVersions.list()).objects.map(o=>o.key);
  const oldObjects=await objects();
  // The first repair was staged in the request's private overlay when the
  // second archive read failed. It must leave no durable body or visible path.
  await denied(repair);assert.deepEqual(await objects(),oldObjects);
  assert.equal(await sequence(),seq);assert.equal((await current()).revision,row.revision);
  await site.bucket.put(archivedOther,other,{httpMetadata:{contentType:'image/jpeg'}});
  await denied({...repair,expected:{...repair.row,updated_at:'rollback'}});assert.equal(await sequence(),seq);
  await call(repair);const healed=await pin();assert.deepEqual(await read(healed,key),jpeg);
  assert.deepEqual(await read(healed,otherKey),other);
  for(const path of [key,otherKey])assert(!(await page(missing)).some(v=>v.path===path));
  assert.equal((await current()).revision,row.revision+1);
  await denied(repair);assert.equal(await sequence(),seq+1);
  await close(missing);await close(healed);

  // Actual owner delete retains issue, notes, historical attribution and media.
  const fkey='ATT-'+id,issueId='FB-'+randomUUID(),issue={id:issueId,attachments:[fkey],history:[],notes:[{author:'staff',text:'retain'}],version:1};
  const feedback={issues:[issue],batches:[],attachments:[{id:fkey,type:'image/jpeg',sha256:id,size:jpeg.length}],handoffs:[]};
  await site.db.prepare('INSERT OR REPLACE INTO web_feedback_store(id,revision,payload) VALUES(1,1,?)').bind(JSON.stringify(feedback)).run();
  const fpath='web-feedback/v1/'+fkey;await site.bucket.put(fpath,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  const remove=cookie=>site.send('/api/web-feedback?action=delete',{method:'POST',cookie,body:{id:issueId,version:1}});
  assert.equal((await remove(manager)).status,403);
  const beforeFailure=await sequence();await site.bucket.put(fpath,Buffer.alloc(jpeg.length),{httpMetadata:{contentType:'image/jpeg'}});
  assert((await remove(owner)).status>=400);
  assert.equal((await site.db.prepare('SELECT revision FROM web_feedback_store WHERE id=1').first()).revision,1);
  assert.equal(await sequence(),beforeFailure);
  await site.bucket.put(fpath,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  const fb=stopAt(fpath),del=remove(owner);
  let before;try{await Promise.race([fb.entered,del.then(async r=>{throw Error('delete stopped '+r.status+' '+JSON.stringify(await r.json()));})]);before=await pin();}finally{fb.resume();}
  await ok(await del);const deleted=await pin();assert.equal(deleted.seq,before.seq+1);
  const dest=JSON.parse((await page(deleted)).find(v=>v.path==='row/web_feedback_store/1').value.payload);
  assert(dest.issues[0].deletedAt);assert.equal(dest.issues[0].deletedBy,'frank');assert.deepEqual(dest.issues[0].notes,issue.notes);
  assert.deepEqual(await read(deleted,fpath),jpeg);
  await ok(await remove(owner));assert.equal(await sequence(),deleted.seq);
  await close(before);await close(deleted);
  const publicExport=await site.send('/api/site-backup?action=export',{method:'POST',cookie:owner});
  assert.equal(publicExport.status,409);assert.equal((await publicExport.json()).error,'BACKUP_SOURCE_CUT_UNAVAILABLE');
}
