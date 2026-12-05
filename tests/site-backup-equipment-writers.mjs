import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionCatalog} from './site-backup-generation.mjs';

export async function equipmentWriters(t,{isolated,ok}){
  const site=await isolated(t,'equipmentwriters',{PIECE_CALIBRATION_ENABLED:'1'},null,false,true,{routeFiles:['piece-calibration'],rowProbe:()=>new Response(null)});
  await provisionCatalog(site);
  const password=randomUUID(),users=[{id:'frank',role:'admin',name:'Owner',enabled:true,authEpoch:1,password}];
  const equipment=['source','target'].map(id=>({id,assetCode:id,pieceMark:'01',enabled:true,quantity:1,unit:'pcs',name:id,owner:'operator',calibrationMethod:'internal',calibrationCycle:'yearly',calibratedAt:'2025-12-01',expiresAt:'2026-12-01'}));
  const item={id:'fqc-1',checkNo:'01',name:'測量',equipmentId:'source',equipmentSnapshot:{id:'source'},isEnabled:true};
  const version={id:'fqc-active',number:1,status:'approved',revision:1,snapshot:{errors:[],items:[item]},history:[]};
  const values={platformUsers:JSON.stringify(users),qualityMasterControl:JSON.stringify({schemaVersion:1,libraries:{fqc:{activeVersionId:version.id,versions:[version]}}}),
    routineEquipmentControl:JSON.stringify({schemaVersion:1,activeVersionId:'equipment-active',versions:[{id:'equipment-active',status:'approved',equipment,groups:[]}]})};
  const encoded=await(await ok(await site.send('/synthetic/encode',{method:'POST',body:values}))).text();
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(encoded,'synthetic').run();
  const owner=await site.cookie('frank',password);
  const post=(url,body)=>site.send(url,{method:'POST',cookie:owner,body});
  const call=async body=>(await ok(await post('/synthetic/cut',body))).json();
  const current=()=>site.db.prepare('SELECT * FROM shared_state').first();
  for(const [route,command] of [
    ['quality-equipment-replacement',{action:'apply',moduleId:'fqc',itemIds:['fqc-1'],baseRevision:1,sourceEquipmentId:'source',targetEquipmentId:'target'}],
    ['piece-calibration',{action:'newPlan',ids:['source'],revision:2}],
  ]){
    const before=randomUUID(),prior=await call({action:'pin',job:before});
    const row=await current(),url='/api/'+route;
    const result=await post(url,command);assert.equal(result.status,200,route+' '+(await result.clone().text()).slice(0,200));
    const after=randomUUID(),cut=await call({action:'pin',job:after});assert.equal(cut.seq,prior.seq+1);
    const entries=(await call({action:'page',job:after})).rows,shared=entries.find(e=>e.path==='row/shared_state/1');
    assert.equal(shared.value.revision,row.revision+1);
    const key=route==='piece-calibration'?'pieceCalibrationLedger':'qualityMasterControl';
    const path=JSON.parse(shared.value.values).__processRecords.values[key].key;
    const text=await(await ok(await post('/synthetic/cut',{action:'read',job:after,path}))).text();
    if(route==='piece-calibration')assert(JSON.parse(text).docs.some(d=>d.kind==='plan'&&d.ids.includes('source')));
    else{
      const completed=JSON.parse(text).libraries.fqc.versions.find(v=>v.status==='draft');
      const pointer=completed.snapshot.__immutableBody;
      const draft=pointer?JSON.parse(await(await ok(await post('/synthetic/cut',{action:'read',job:after,path:pointer.key}))).text()):completed.snapshot;
      assert.equal(draft.items.find(i=>i.id==='fqc-1').equipmentId,'target');
    }
    assert.equal((await post(url,command)).status,409);
    await call({action:'cancel',job:after});await call({action:'cancel',job:before});
  }
}

export async function toolingHandoff(t,{isolated,ok},projected=true){
  const {default:harness}=await import('../scripts/ipqc-ab-import-harness.cjs');
  const load=harness(),{createSharedDraft,stableDraftJSON}=load('lib/shared-draft.ts'),{emptyTooling}=load('lib/tooling.ts');
  const {sha}=await import('../lib/site-backup-format.mjs');
  const site=await isolated(t,'toolinghandoff'+projected,{PROCESS_LOCAL_IMAGES:'true'},null,false,true,{routeFiles:['tooling/local-handoff'],rowProbe:()=>new Response(null),projectWrites:projected});
  await provisionCatalog(site);
  const password=randomUUID(),values={platformUsers:JSON.stringify([{id:'frank',role:'admin',name:'Owner',enabled:true,authEpoch:1,password}])};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),'synthetic').run();
  const owner=await site.cookie('frank',password),snapshot=emptyTooling();
  const control={schemaVersion:1,activeVersionId:'v1',versions:[{id:'v1',number:1,status:'approved',snapshot}],reservedCodes:{},workflow:createSharedDraft('tooling',snapshot,'v1','synthetic')};
  const command={control,sourceDigest:sha(stableDraftJSON(control)),targetRevision:1,operationId:randomUUID()};
  const endpoint='/api/tooling/local-handoff';
  const handoff=()=>site.send(endpoint,{localHandoff:true,cookie:owner,method:'POST',body:command});
  assert.equal((await site.send(endpoint,{cookie:owner,method:'POST',body:command})).status,403);
  const cut=async body=>(await ok(await site.send('/synthetic/cut',{cookie:owner,method:'POST',body}))).json();
  const before=randomUUID(),after=randomUUID(),earlier=await cut({action:'pin',job:before});
  await site.db.prepare("CREATE TRIGGER reject_handoff BEFORE UPDATE ON shared_state BEGIN SELECT RAISE(ABORT,'injected second statement failure'); END").run();
  assert.equal((await handoff()).status,422);
  assert.equal((await site.db.prepare('SELECT COUNT(*) AS n FROM state_backups').first()).n,projected?0:1);
  assert.equal((await site.db.prepare('SELECT revision FROM shared_state').first()).revision,1);
  await site.db.prepare('DROP TRIGGER reject_handoff').run();
  const result=await(await ok(await handoff())).json();assert.equal(result.revision,2);
  if(projected){
    const later=await cut({action:'pin',job:after});assert.equal(later.seq,earlier.seq+1);
    assert.equal((await cut({action:'page',job:before})).rows.length,0);
    const {rows}=await cut({action:'page',job:after});
    assert.equal(rows.find(r=>r.path==='row/state_backups/'+result.backupId).value.actor,'frank');
    assert.equal(rows.find(r=>r.path==='row/shared_state/1').value.revision,2);
  }
  assert((await(await ok(await handoff())).json()).unchanged);
  assert.equal((await site.db.prepare('SELECT COUNT(*) AS n FROM state_backups').first()).n,projected?1:2);
}

export async function moldWriter(t,{isolated,ok}){
  const {toolingIsolatedSnapshot}=await import('../scripts/tooling-isolated-fixture.mjs');
  const {origin,move}=await import('./mold-inspection-native-fixture.mjs');
  const site=await isolated(t,'moldwriter',{MOLD_INSPECTION_ENABLED:'1'},null,false,true,{moldFixture:origin,routeFiles:['mold-inspection'],rowProbe:()=>new Response(null)});
  await provisionCatalog(site);
  const password=randomUUID(),snapshot=toolingIsolatedSnapshot(1);
  const tool=snapshot.tools[0],current=new Date().toISOString().slice(0,10);
  Object.assign(tool,{enabled:true,archived:false,frequencyMonths:1,inspectionFrequency:'monthly',quantity:1,pieces:[{pieceId:'legacy-1',inactive:false,pieceCode:'SYN-CUT',inboundDate:move(current,-90),lastCalibrationDate:move(current,-30),validUntil:current}]});
  const users=[{id:'frank',role:'admin',name:'Owner',enabled:true,authEpoch:1,password}];
  const values={platformUsers:JSON.stringify(users),toolingMasterControl:JSON.stringify({schemaVersion:1,activeVersionId:'approved',reservedCodes:{},versions:[{id:'approved',status:'approved',number:1,snapshot,at:current+'T00:00:00Z'}]})};
  const encoded=await(await ok(await site.send('/synthetic/encode',{method:'POST',body:values}))).text();
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(encoded,'synthetic').run();
  const cookie=await site.cookie('frank',password),endpoint='/api/mold-inspection';
  const post=body=>site.send(endpoint,{moldFixture:true,cookie,method:'POST',body});
  assert.equal((await site.send(endpoint,{cookie})).status,404);
  const view=await(await ok(await site.send(endpoint+'?view=list',{moldFixture:true,cookie}))).json();
  const chosen=view.items.find(p=>p.mark==='SYN-CUT'&&p.selectable);assert(chosen,JSON.stringify(view.items));
  const cmd={action:'newPlan',ids:[chosen.id],revision:view.revision};
  const call=async body=>(await ok(await site.send('/synthetic/cut',{method:'POST',cookie,body}))).json();
  const old=randomUUID(),fresh=randomUUID(),before=await call({action:'pin',job:old});
  await site.db.prepare('CREATE TRIGGER ignore_mold BEFORE UPDATE ON shared_state BEGIN SELECT RAISE(IGNORE); END').run();
  assert.equal((await post(cmd)).status,409);assert.equal((await site.db.prepare('SELECT revision FROM shared_state').first()).revision,view.revision);
  await site.db.prepare('DROP TRIGGER ignore_mold').run();
  const receipt=await(await ok(await post(cmd))).json();assert(receipt.doc);
  const after=await call({action:'pin',job:fresh});assert.equal(after.seq,before.seq+1);
  assert.equal((await call({action:'page',job:old})).rows.length,0);
  const pinned=(await call({action:'page',job:fresh})).rows.find(r=>r.path==='row/shared_state/1');
  const path=JSON.parse(pinned.value.values).__processRecords.values.moldInspectionLedger.key;
  const ledger=await(await ok(await site.send('/synthetic/cut',{method:'POST',cookie,body:{action:'read',job:fresh,path}}))).json();
  assert(ledger.docs.some(d=>d.id===receipt.doc));assert.equal((await post(cmd)).status,409);
}
