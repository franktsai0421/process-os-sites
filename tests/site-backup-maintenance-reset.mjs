import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionCatalog} from './site-backup-generation.mjs';
import {readLedger,transition} from '../lib/piece-calibration.mjs';
import {recoverResetCheckpoint} from '../lib/piece-calibration-checkpoint.mjs';
import {sha} from '../lib/site-backup-format.mjs';

export async function maintenanceReset(t,{isolated,ok}){
  const prefix='piece-calibration/recovery/v1/';let intercept=null;
  const site=await isolated(t,'calresetcut',{PIECE_CALIBRATION_RESET_ENABLED:'1'},null,false,true,{routeFiles:['piece-calibration'],rowProbe:async req=>{
    const accept=await intercept?.(await req.text());return new Response(null,{status:accept===false?503:204});
  }});
  await provisionCatalog(site);
  const active={id:'master',status:'approved',equipment:[{id:'a',assetCode:'A',pieceMark:'1',enabled:true,quantity:1,calibrationCycle:'monthly',calibrationMethod:'internal',calibratedAt:'2025-11-01',expiresAt:'2027-01-01'}]};
  const master={schemaVersion:1,activeVersionId:active.id,versions:[active]},today='2026-11-01';
  const photos=[1,2].map(n=>Buffer.from([255,216,255,224,n,255,217])),ids=photos.map(sha);
  let ledger=readLedger(),serial=0;
  function apply(cmd){ledger=transition(ledger,active,cmd,{actor:{id:cmd.action==='approve'?'reviewer':'operator',name:'Synthetic',role:'staff'},now:today,today,uid:()=>String(++serial)});}
  apply({action:'newPlan',ids:['a']});const plan=ledger.docs[0].id;apply({action:'save',doc:plan,start:today,end:today});apply({action:'submit',doc:plan});apply({action:'approve',doc:plan});
  apply({action:'save',doc:ledger.docs.at(-1).id,rows:[{id:'a',date:today,outcome:'fail',photos:ids}]});
  const password=randomUUID(),values={platformUsers:JSON.stringify([{id:'frank',role:'admin',primary:true,enabled:true,authEpoch:1,password}]),pieceCalibrationLedger:JSON.stringify(ledger),routineEquipmentControl:JSON.stringify(master)};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),today).run();
  const owner=await site.cookie('frank',password),route='/api/piece-calibration';
  const post=(url,body)=>site.send(url,{cookie:owner,method:'POST',body});
  const cut=async body=>(await ok(await post('/synthetic/cut',body))).json();
  const pin=async()=>{const job=randomUUID();return {job,...await cut({action:'pin',job})};};
  const seq=async()=>(await site.db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM backup_cut_commit').first()).n;
  for(const [i,id] of ids.entries())await cut({action:'photo',operation:randomUUID(),expectedSequence:await seq(),path:'piece-calibration/photos/'+id,type:'image/jpeg',raw:[...photos[i]],metadata:{createdBy:'synthetic-uploader'}});
  const mutation={action:'inline-shared',baseRevision:1,row:{id:1,revision:2,values:JSON.stringify(values),updated_at:today}};
  await cut(mutation);
  const before=await pin(),preview=await(await ok(await post(route,{action:'resetPreview',id:null,revision:2}))).json();
  const command={action:'reset',id:null,revision:2,confirm:'RESET all',token:preview.token};
  const current=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first(),prior=await current();
  const members=async cutId=>(await cut({action:'page',job:cutId.job})).rows;
  const second=prefix+'media/piece-calibration/photos/'+ids.toSorted()[1];
  intercept=key=>key!==second;
  assert(!(await post(route,command)).ok);
  assert.deepEqual(await current(),prior);assert.equal(await seq(),before.seq);
  assert(!(await members(before)).some(e=>e.path.startsWith(prefix)));
  const privateSecond='versions/'+site.project+'/'+ids.toSorted()[1];let privateHit=false;
  intercept=key=>{if(key===privateSecond){privateHit=true;return false;}};
  assert(!(await post(route,command)).ok);assert(privateHit);assert.equal(await seq(),before.seq);assert.deepEqual(await current(),prior);
  intercept=null;
  await site.db.prepare("CREATE TRIGGER fail_reset BEFORE UPDATE ON shared_state BEGIN SELECT RAISE(ABORT,'reset failure'); END").run();
  assert(!(await post(route,command)).ok);assert.deepEqual(await current(),prior);assert.equal(await seq(),before.seq);
  await site.db.prepare('DROP TRIGGER fail_reset').run();
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  intercept=async key=>{if(key===second){entered.resolve();await release.promise;}};
  const running=post(route,command);let middle;
  try{await Promise.race([entered.promise,running.then(async r=>{throw Error('second upload not reached '+r.status+' '+await r.text());})]);middle=await pin();}
  finally{intercept=null;release.resolve();}
  await ok(await running);const after=await pin();assert.equal(after.seq,before.seq+1);assert.equal(middle.seq,before.seq);
  assert(!(await members(middle)).some(e=>e.path.startsWith(prefix)));
  const all=await members(after),shared=all.find(e=>e.path==='row/shared_state/1').value;
  const view=JSON.parse(shared.values),afterLedger=JSON.parse(view.pieceCalibrationLedger),afterMaster=JSON.parse(view.routineEquipmentControl),id=afterLedger.audit.at(-1).checkpoint;
  assert.equal(all.filter(e=>e.path.startsWith(prefix)).length,3);
  const map=new Map(all.map(e=>[e.path,e.value]));
  const get=async path=>{
    const d=map.get(path);if(!d)return null;
    const r=await ok(await post('/synthetic/cut',{action:'read',job:after.job,path}));
    return {body:r.body,etag:d.sha256,version:String(after.seq),size:d.size,httpMetadata:{contentType:d.type}};
  };
  const recovered=await recoverResetCheckpoint({bucket:{get,head:async path=>{const d=map.get(path);return d&&{etag:d.sha256,version:String(after.seq),size:d.size,httpMetadata:{contentType:d.type}};}},id,ledger:afterLedger,master:afterMaster});
  for(const k of ['plans','docs','retired'])assert.deepEqual(recovered.ledger[k],ledger[k]);
  assert.deepEqual(recovered.master,master);
  for(const [i,digest] of ids.entries()){
    const r=await get(prefix+'media/piece-calibration/photos/'+digest);assert.deepEqual(Buffer.from(await new Response(r.body).arrayBuffer()),photos[i]);
  }
  assert.equal((await(await ok(await post(route,command))).json()).resetAppliedAtRevision,3);assert.equal(await seq(),after.seq);
  for(const digest of ids)await cut({action:'retire',path:'piece-calibration/photos/'+digest,operation:randomUUID(),expectedSequence:await seq()});
  const gone=await pin(),inverse={action:'recover-calibration',checkpoint:id,revision:3};
  await site.db.prepare("CREATE TRIGGER stop_inverse BEFORE UPDATE ON shared_state BEGIN SELECT RAISE(ABORT,'inverse failure'); END").run();
  assert(!(await post('/synthetic/cut',inverse)).ok);assert.equal(await seq(),gone.seq);assert.equal((await current()).revision,3);
  await site.db.prepare('DROP TRIGGER stop_inverse').run();
  assert.deepEqual(await cut(inverse),{revision:4,replayed:false});assert.deepEqual(await cut(inverse),{revision:4,replayed:true});assert.equal(await seq(),gone.seq+1);
  await cut({action:'cancel',job:before.job});
  const restored=await pin(),repaired=await members(restored),restoredRow=JSON.parse((await current()).values);
  for(const k of ['plans','docs','retired'])assert.deepEqual(JSON.parse(restoredRow.pieceCalibrationLedger)[k],ledger[k]);
  assert.deepEqual(JSON.parse(restoredRow.routineEquipmentControl),master);
  for(const digest of ids){
    const path='piece-calibration/photos/'+digest;
    assert(!(await members(gone)).some(e=>e.path===path));
    assert.equal(repaired.find(e=>e.path===path).value.metadata.createdBy,'synthetic-uploader');
  }
  const nextPreview=await(await ok(await post(route,{action:'resetPreview',id:null,revision:4}))).json();
  await ok(await post(route,{...command,revision:4,token:nextPreview.token}));
  const nextId=JSON.parse(JSON.parse((await current()).values).pieceCalibrationLedger).audit.at(-1).checkpoint;
  const path='piece-calibration/photos/'+ids[0];
  await cut({action:'photo',operation:randomUUID(),expectedSequence:await seq(),path,type:'image/jpeg',raw:[...photos[0]],metadata:{createdBy:'new-writer'}});
  const presentSeq=await seq(),rebound=await post('/synthetic/cut',{action:'recover-calibration',checkpoint:nextId,revision:5});
  assert(!rebound.ok);assert.match(await rebound.text(),/CUT_RECOVERY_LINEAGE/);assert.equal(await seq(),presentSeq);
  await cut({action:'retire',operation:randomUUID(),expectedSequence:await seq(),path});
  const last=await seq(),refused=await post('/synthetic/cut',{action:'recover-calibration',checkpoint:nextId,revision:5});
  assert(!refused.ok);assert.match(await refused.text(),/CUT_RECOVERY_LINEAGE/);
  assert.equal((await current()).revision,5);assert.equal(await seq(),last);

  const large=JSON.stringify({...JSON.parse(prior.values),syntheticPadding:'x'.repeat(128*1024)});
  await site.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(large).run();
  const oversize=await(await ok(await post(route,{action:'resetPreview',id:null,revision:5}))).json();
  assert(!(await post(route,{...command,revision:5,token:oversize.token})).ok);
  assert.equal(await seq(),last);assert.equal((await current()).values,large);

}
