import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {currentAuthorityKeys,sha} from '../lib/site-backup-format.mjs';
import {createGraph} from '../lib/site-backup-graph.mjs';

// This disposable fixture has one business row, one JPEG and record documents.
// Build its reachable V2 input independently, then restore the packer's actual
// parts through the normal preview/restore routes. No ready receipt is installed.
export async function restoreRetainedFixture(t,{site,cut,request,ok,isolated,pin,manifest,stageHeader,photo,image}){
  assert.equal(manifest.tables.shared_state.length,1);
  assert.deepEqual(manifest.media.map(file=>file.key),[photo]);
  const {dst,file}=await restorePinnedFixture(t,{site,cut,request,ok,isolated,pin,manifest,stageHeader,required:[photo]});
  const restored=await dst.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
  const actual=JSON.parse(restored.values).__processRecords,expected=JSON.parse(manifest.tables.shared_state[0].values).__processRecords;
  for(const group of ['values','allocations','legacySources'])for(const slot of ['qualityMasterControl','routineFqcControl','routineIqcControl']){
    assert.deepEqual(actual[group]?.[slot],expected[group]?.[slot]);
  }
  for(const frame of manifest.frames){
    const obj=await dst.bucket.get(frame.key);assert(obj);
    const raw=Buffer.from(await obj.arrayBuffer());assert.equal(sha(raw),frame.key.split('/').at(-1).slice(0,-5));
    assert(!raw.includes('discard-this-synthetic-secret'));
  }
  assert.deepEqual(Buffer.from(await(await dst.bucket.get(photo)).arrayBuffer()),image);
  t.diagnostic(JSON.stringify({portableBytes:file.length,restoredFrames:manifest.frames.length,restoredPhotos:manifest.media.length,revision:manifest.tables.shared_state[0].revision}));
}

export async function restorePinnedFixture(t,{site,cut,request,ok,isolated,pin,manifest,stageHeader,required=[]}){
  const recipe=new Map(),keys=new Set([...manifest.frames,...manifest.media].map(f=>f.key));
  const graph=createGraph({keys,read:async path=>{
    const r=await ok(await request('/synthetic/cut',{action:'read',job:pin.job,path}));
    return new Uint8Array(await r.arrayBuffer());
  },records:{portableStrings:true,save(path,text){recipe.set(path,text);}}});
  for(const [table,rows] of Object.entries(manifest.tables)){
    for(const row of rows)assert.equal(JSON.stringify(await graph.visit(row,'',table,2)),JSON.stringify(row));
  }
  for(const path of required)assert(graph.required.has(path));
  const authority=currentAuthorityKeys(manifest.tables);
  for(const key of authority){assert(recipe.has(key));manifest.documents[key]=recipe.get(key);}
  manifest.frames=[...recipe].reverse().filter(([key])=>!authority.has(key)).map(([key,text])=>({key,size:Buffer.byteLength(text)}));
  let state=await cut(await stageHeader(pin,manifest));
  while(state.indexed<state.members)state=await cut({action:'pack-index',job:pin.job,offset:state.indexed});
  while(!state.fileSha)state=await cut({action:'pack-advance',job:pin.job,part:state.part});
  const packed=await cut({action:'packed',job:pin.job}),parts=[];
  for(const part of packed.parts){
    const obj=await site.privateVersions.get('deliveries/'+site.project+'/'+pin.job+'/'+part.sha);
    const raw=Buffer.from(await obj.arrayBuffer());assert.equal(sha(raw),part.sha);parts.push(raw);
  }
  const file=Buffer.concat(parts);assert.equal(sha(file),packed.fileSha);
  const project='appgprj_synthetic_fqcrestore',origin='https://fqcrestore.synthetic.invalid',secret=sha(randomUUID()),pw=randomUUID(),fingerprint=sha(randomUUID());
  const dst=await isolated(t,'fqcrestore',{PROCESS_BACKUP_FRESH_PROJECT_ID:project,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,PROCESS_IMPORT_MANIFEST_SHA256:packed.manifestSha,PROCESS_IMPORT_TARGET_FINGERPRINT:fingerprint,
    PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:secret,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:project,targetFingerprint:fingerprint,checkedAt:new Date().toISOString(),reference:'synthetic',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await dst.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:secret,password:pw,confirmation:pw}}));
  await dst.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const cookie=await dst.cookie('frank',pw),headers={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh'};
  const post=action=>dst.send('/api/site-backup?action='+action,{method:'POST',cookie,headers,body:file});
  const preview=await(await ok(await post('preview'))).json();
  assert.equal((await dst.bucket.list()).objects.length,0);
  headers['X-Backup-Confirmation']=preview.confirmation;headers['X-Backup-Confirm-Site']=origin;
  assert((await(await ok(await post('restore'))).json()).restored);
  return {dst,file};
}
