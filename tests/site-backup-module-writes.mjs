import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {columns,format,schema,sha} from '../lib/site-backup-format.mjs';
import {provisionCatalog} from './site-backup-generation.mjs';

export async function moduleWrites(t,{isolated,ok,jpeg,assembleForTest}){
  const token=randomUUID(),password=randomUUID(),now=new Date().toISOString();
  let notify=()=>new Response(null);
  const site=await isolated(t,'modulewrites',{PROCESS_RELEASE_TOKEN:token,PROCESS_RELEASE_DISABLED:'false'},null,false,true,{rowProbe:async req=>notify(await req.text())});
  await provisionCatalog(site);
  const users=['frank','admin','staff'].map(id=>({id,name:id,role:id==='staff'?'staff':'admin',enabled:true,password,authEpoch:1}));
  const raw=Buffer.concat([jpeg,Buffer.alloc(3200,65)]),data='data:image/jpeg;base64,'+raw.toString('base64');
  const second=Buffer.concat([raw,Buffer.from('2')]),secondData='data:image/jpeg;base64,'+second.toString('base64');
  const mediaPath='delivery/media/'+sha(data),secondPath='delivery/media/'+sha(secondData);
  const values={platformUsers:JSON.stringify(users),approvalVersions:'[]',masterDataControl:JSON.stringify({active:{AB:{lines:[{code:'A',stages:[]}],products:[],categoryGroups:[{line:'A',name:'test'}]}}}),publishedProcess:JSON.stringify({photo:data,second:secondData})};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),now).run();
  const owner=await site.cookie('frank',password);
  const post=(route,body,other={})=>site.send(route,{method:'POST',cookie:owner,body,...other});
  const call=async body=>(await ok(await post('/synthetic/cut',body))).json();
  const pin=async()=>{const job=randomUUID();return {job,...await call({action:'pin',job})};};
  const rows=async cut=>(await call({action:'page',job:cut.job})).rows;
  const sequence=async()=>(await site.db.prepare('SELECT COALESCE(MAX(seq),0) AS s FROM backup_cut_commit').first()).s;
  const count=async()=>(await site.db.prepare('SELECT COUNT(*) AS n FROM state_backups').first()).n;
  const current=()=>site.db.prepare('SELECT * FROM shared_state').first();
  const shared=async cut=>(await rows(cut)).find(r=>r.path==='row/shared_state/1')?.value;
  const cancel=cut=>call({action:'cancel',job:cut.job});
  let rev=1;
  for(const route of ['routine-equipment','iqc','ipqc-c','ipqc-ab']){
    const prior=await pin(),payload={action:'begin',baseRevision:rev,...(route==='ipqc-ab'?{line:'A',group:'test'}:{})};
    assert.equal((await post('/api/'+route,payload,{cookie:''})).status,401);
    const response=await post('/api/'+route,payload,{headers:{'X-Process-Expected-Actor':'frank'}});assert.equal(response.status,200,route+' '+(await response.clone().text()).slice(0,150));
    assert.equal((await response.json()).revision,++rev);
    const after=await pin();assert.equal(after.seq,prior.seq+1);
    assert.equal((await shared(after)).revision,rev);assert(!JSON.stringify(await shared(after)).includes(password));
    assert.equal((await shared(prior))?.revision,rev===2?undefined:rev-1);
    assert.equal((await post('/api/'+route,payload,{headers:{'X-Process-Expected-Actor':'frank'}})).status,409);assert.equal(await sequence(),after.seq);
    await cancel(prior);await cancel(after);
  }
  const beforeMedia=await pin();
  const getMedia=()=>site.send('/api/shared-state',{cookie:owner,headers:{'X-Process-Media':'deferred-v1'}});
  const staged='versions/'+site.project+'/';
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  notify=async key=>{
    if(key===staged+sha(raw)){entered.resolve();await release.promise;}
    return new Response(null,{status:key===staged+sha(second)?503:204});
  };
  const interrupted=getMedia();
  try{
    await Promise.race([entered.promise,interrupted.then(()=>{throw Error('missing staged image');})]);
    const inFlight=await pin();
    assert.equal(inFlight.seq,beforeMedia.seq);assert(!(await rows(inFlight)).some(r=>r.path===mediaPath||r.path===secondPath));
    await cancel(inFlight);
  }finally{release.resolve();}
  assert((await interrupted).status>=500);assert.equal(await sequence(),beforeMedia.seq);
  notify=()=>new Response(null);
  const delivered=await (await ok(await getMedia())).json();
  assert(JSON.stringify(delivered).includes('/api/state-media?id='+sha(data)));
  const afterMedia=await pin();
  assert.equal(afterMedia.seq,beforeMedia.seq+1);
  assert(!(await rows(beforeMedia)).some(r=>r.path===mediaPath));
  assert((await rows(afterMedia)).some(r=>r.path===mediaPath));
  assert.equal((await site.bucket.list({prefix:'delivery/'})).objects.length,0);
  const requestPhoto=()=>site.send('/api/state-media?id='+sha(data),{cookie:owner});
  assert.deepEqual(Buffer.from(await (await ok(await requestPhoto())).arrayBuffer()),raw);
  await ok(await getMedia());assert.equal(await sequence(),afterMedia.seq);
  const blobKey='versions/'+site.project+'/'+sha(raw);
  await site.privateVersions.put(blobKey,Buffer.alloc(raw.length));
  assert.equal((await requestPhoto()).status,503);
  assert((await getMedia()).status>=500);assert.equal(await sequence(),afterMedia.seq);
  await site.privateVersions.delete(blobKey); // simulate a lost private object
  await ok(await getMedia()); // the real authorized read regenerates from the retained data URI
  assert.deepEqual(Buffer.from(await (await ok(await requestPhoto())).arrayBuffer()),raw);
  assert.deepEqual(Buffer.from(await (await ok(await post('/synthetic/cut',{action:'read',job:afterMedia.job,path:mediaPath}))).arrayBuffer()),raw);
  await cancel(beforeMedia);await cancel(afterMedia);

  // The two historical copies and the current version must share a single cut.
  const previous=await current();
  const priorValues=JSON.parse(previous.values);
  const command={action:'replace',baseRevision:rev,confirm:'REPLACE_WITH_LOCAL_SNAPSHOT',values:{...values,dispatchBoard:'{"stage":"after"}'}};
  const sendRelease=(headers={'X-Process-Release-Token':token})=>post('/api/release-state',command,{headers});
  assert.equal((await sendRelease({})).status,403);
  const prior=await pin(),priorCount=await count();
  await site.db.prepare("CREATE TRIGGER reject_last BEFORE INSERT ON state_backups WHEN NEW.reason='發布後新資料庫完整備份' BEGIN SELECT RAISE(ABORT,'isolated final history failure'); END").run();
  assert((await sendRelease()).status>=500);
  assert.deepEqual(await current(),previous);assert.equal(await count(),priorCount);assert.equal(await sequence(),prior.seq);
  await site.db.prepare('DROP TRIGGER reject_last').run();
  await site.db.prepare("CREATE TRIGGER skip_last BEFORE INSERT ON state_backups WHEN NEW.reason='發布後新資料庫完整備份' BEGIN SELECT RAISE(IGNORE); END").run();
  assert.equal((await sendRelease()).status,409);
  assert.deepEqual(await current(),previous);assert.equal(await count(),priorCount);assert.equal(await sequence(),prior.seq);
  await site.db.prepare('DROP TRIGGER skip_last').run();
  // A later statement's trigger can invalidate an earlier acknowledged row.
  await site.db.prepare("CREATE TRIGGER alter_earlier AFTER INSERT ON state_backups WHEN NEW.reason='發布後新資料庫完整備份' BEGIN UPDATE shared_state SET updated_at='changed' WHERE id=1; END").run();
  assert((await sendRelease()).status>=500);
  assert.deepEqual(await current(),previous);assert.equal(await count(),priorCount);assert.equal(await sequence(),prior.seq);
  await site.db.prepare('DROP TRIGGER alter_earlier').run();
  const competing=await Promise.all([sendRelease(),sendRelease()]);
  assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  const result=await competing.find(r=>r.status===200).json();
  const after=await pin(),members=await rows(after);
  assert.equal(result.revision,++rev);assert.equal(after.seq,prior.seq+1);
  assert.equal(await count(),priorCount+2);assert.equal((await shared(prior)).revision,rev-1);
  assert(!(await rows(prior)).some(r=>r.path.startsWith('row/state_backups/')));
  assert.equal((await sendRelease()).status,409);assert.equal(await count(),priorCount+2);assert.equal(await sequence(),after.seq);
  const beforeHistory=members.find(r=>r.path==='row/state_backups/'+result.oldBackupId).value;
  const afterHistory=members.find(r=>r.path==='row/state_backups/'+result.newBackupId).value;
  assert.equal(beforeHistory.revision,rev-1);assert.equal(afterHistory.revision,rev);
  assert.deepEqual(JSON.parse(beforeHistory.values).routineEquipmentControl,priorValues.routineEquipmentControl);
  assert.equal(afterHistory.values,(await shared(after)).values);
  assert(!JSON.stringify(members).includes(password));

  // This fixture's complete input consists of one shared row, the two history
  // rows and the two generated JPEGs. Never publish ready or call the source guard
  // with a substitute verifier. Restore this known dataset into a blank store.
  assert.equal(members.length,5);
  const tables=Object.fromEntries(Object.keys(columns).map(k=>[k,[]]));
  for(const {path,value} of members.filter(v=>v.path.startsWith('row/')))tables[path.split('/')[1]].push(value);
  const media=[],parts=[];
  for(const path of [mediaPath,secondPath].sort()){
    const d=members.find(v=>v.path===path).value;
    parts.push(Buffer.from(await (await ok(await post('/synthetic/cut',{action:'read',job:after.job,path}))).arrayBuffer()));
    media.push({key:path,type:d.type,size:d.size,sha256:d.sha256,customMetadata:d.metadata});
  }
  const manifest={format,schema,site:{project:site.project,origin:site.origin},program:site.values.PROCESS_PROGRAM_COMMIT,createdAt:after.cut_at,
    tables,documents:{},frames:[],media};
  const file=assembleForTest(manifest,parts);
  const name='modulefresh',project='appgprj_synthetic_'+name,origin='https://'+name+'.synthetic.invalid',key=sha(randomUUID()),pw=randomUUID(),fingerprint=sha(randomUUID());
  const dst=await isolated(t,name,{PROCESS_BACKUP_FRESH_PROJECT_ID:project,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,PROCESS_IMPORT_MANIFEST_SHA256:sha(JSON.stringify(manifest)),PROCESS_IMPORT_TARGET_FINGERPRINT:fingerprint,
    PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:key,PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:project,targetFingerprint:fingerprint,checkedAt:new Date().toISOString(),reference:'synthetic',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await dst.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:key,password:pw,confirmation:pw}}));
  await dst.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const cookie=await dst.cookie('frank',pw),headers={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh'};
  const restore=action=>dst.send('/api/site-backup?action='+action,{method:'POST',cookie,headers,body:file});
  const preview=await (await ok(await restore('preview'))).json();
  headers['X-Backup-Confirmation']=preview.confirmation;headers['X-Backup-Confirm-Site']=origin;
  assert((await (await ok(await restore('restore'))).json()).restored);
  for(const history of [beforeHistory,afterHistory]){
    const row=await dst.db.prepare('SELECT * FROM state_backups WHERE id=?').bind(history.id).first();
    assert.equal(row.values,history.values);assert.equal(row.actor,'release');
  }
  assert.deepEqual(Buffer.from(await (await dst.bucket.get(mediaPath)).arrayBuffer()),raw);
  assert.deepEqual(Buffer.from(await (await dst.bucket.get(secondPath)).arrayBuffer()),second);
  assert.equal((await dst.login('staff',password)).status,401);
  const newPassword=sha(randomUUID());
  const change={action:'password',id:'staff',baseRevision:rev,password:newPassword,confirmation:newPassword};
  await ok(await post('/api/user-access',change));assert.equal((await site.login('staff',password)).status,401);
  await ok(await site.login('staff',newPassword));const newCut=await pin();
  const sanitized=JSON.parse((await shared(newCut)).values).platformUsers;
  assert(!sanitized.includes(password)&&!sanitized.includes(newPassword)&&!sanitized.includes('passwordHash'));
  assert.equal((await shared(after)).revision,rev);
  assert.equal((await post('/api/user-access',change)).status,409);
  assert.equal((await post('/api/site-backup?action=export',{})).status,409);
}
