import test from 'node:test';import assert from 'node:assert/strict';
import {destinationPlan,destinationValues} from '../lib/destination-delivery.mjs';
import {runtimeCatalog} from '../lib/process-bootstrap.mjs';
import {deliveryCandidate,destinationURL} from '../public/process/delivery-purpose.mjs';
const owner=()=>true,only=cell=>permission=>permission===cell;
void test('owner destination changes select only screen dependencies, not all owner aggregates',async()=>{
 const q=await destinationPlan('?view=data&dataTab=quality-iqc',owner);
 assert.deepEqual(q.deliveryKeys,[]);assert.deepEqual(q.catalog.scopes,[]);assert(!q.keys.includes('masterDataControl'));
 const home=await destinationPlan('?view=dashboard',owner);assert(!home.keys.includes('iqcMasterControl'));assert(!home.keys.includes('bomOverrides'));assert.equal(home.catalog.includeBom,false);assert(!home.keys.includes('processMasterData'));assert(home.keys.includes('dispatchBoard'));
 const users=await destinationPlan('?view=data&dataTab=users',owner);assert.deepEqual(users.deliveryKeys,['backupSettings']);assert.deepEqual(users.catalog.scopes,[]);
 const identity=destinationValues({revision:1,values:{processCustomRoles:'[]',processRoleTemplateOverrides:'{}',unrelated:'{}'}},users);assert.deepEqual(Object.keys(identity.values),['processCustomRoles','processRoleTemplateOverrides']);
 const routine=await destinationPlan('?view=quality-inspections',only('routine.view'));assert.deepEqual(routine.deliveryKeys,[]);
 await assert.rejects(()=>destinationPlan('?view=quality-inspections',()=>false),/DESTINATION_FORBIDDEN/);
 const placeholder=await destinationPlan('?view=quality-dashboard',owner);assert.deepEqual(placeholder.deliveryKeys,[]);
});
void test('normal staff fallback, explicit denial, invalid intent and player display intent do not grant access',async()=>{
 const staff=await destinationPlan('',only('iqc.view'));assert.equal(staff.destination.key,'data:quality-iqc');
 const player=await destinationPlan('?view=player&line=C&stage=C-CUT',only('player.view'));assert.equal(player.destination.key,'player');assert.deepEqual(player.catalog.scopes,['AB','C']);
 await assert.rejects(()=>destinationPlan('?view=data&dataTab=quality-iqc',only('player.view')),/DESTINATION_FORBIDDEN/);
 await assert.rejects(()=>destinationPlan('?view=data&dataTab=users',only('iqc.view')),/DESTINATION_FORBIDDEN/);
 await assert.rejects(()=>destinationPlan('',()=>false),/DESTINATION_FORBIDDEN/);
 for(const query of ['?view=evil','?view=player&view=editor','?view=data&dataTab=evil'])assert.throws(()=>deliveryCandidate(query),/INVALID_DESTINATION/);
 const url=destinationURL('https://fixture.invalid/process/index.html?view=player&line=C&stage=C-CUT',{view:'data',dataTab:'quality-iqc',system:'quality'});assert.equal(url.pathname,'/process/index.html');assert(!url.searchParams.has('line'));assert(!url.searchParams.has('stage'));
});
void test('purpose field projection cannot expose another approved master scope or quality subsection',async()=>{
 const ab=await destinationPlan('?view=data&dataTab=AB',owner),iqc=await destinationPlan('?view=data&dataTab=quality-iqc',owner);
 const input={revision:7,values:{platformUsers:'[]',masterDataControl:JSON.stringify({active:{AB:{marker:'allowed'},C:{marker:'other'},PROCESS:{marker:'templates'}},versions:[{scope:'AB'},{scope:'C'}]}),iqcMasterControl:'{}',canonicalQuality:'{"iqc":{"visible":true},"fqc":{"other":true},"ipqc":{"other":true}}',dispatchBoard:'{}'}};
 const a=destinationValues(input,ab);assert.deepEqual(Object.keys(a.values),['platformUsers','masterDataControl']);assert.deepEqual(Object.keys(JSON.parse(a.values.masterDataControl).active),['AB']);assert.equal(JSON.parse(a.values.masterDataControl).versions.length,1);
 const q=destinationValues(input,iqc);assert(!q.values.canonicalQuality);assert(!q.values.iqcMasterControl);assert(!q.values.masterDataControl);
 assert.equal(Object.keys(JSON.parse(input.values.masterDataControl).active).length,3,'no mutation of original');
 let reads=0;const catalog=await runtimeCatalog({},owner,()=>{reads++;throw Error('unexpected BOM');},iqc.catalog);assert.deepEqual(catalog.loadedScopes,[]);assert.equal(reads,0);
});

void test('dedicated quality loaders avoid duplicate bootstrap business hydration without widening admission',async()=>{
 for(const [tab,module] of [['quality-iqc','iqc'],['quality-ipqc-ab','ipqc-ab'],['quality-ipqc-c','ipqc-c'],['quality-mold-equipment','tooling'],['quality-routine-equipment','equipment']]){
  const plan=await destinationPlan('?view=data&dataTab='+tab,only(module+'.view'));
  assert.deepEqual(plan.deliveryKeys,[]);assert.deepEqual(plan.catalog,{scopes:[],includeBom:false});
  assert.equal(plan.destination.module,module);
  await assert.rejects(()=>destinationPlan('?view=data&dataTab='+tab,()=>false),/DESTINATION_FORBIDDEN/);
 }
 const fqc=await destinationPlan('?view=data&dataTab=quality-fqc',owner);
 assert.deepEqual(fqc.deliveryKeys,['qualityMasterControl','canonicalQuality'],'FQC notice/bootstrap compatibility remains unchanged');
});
void test('shared approval preserves explicit source system without changing approval permissions',async()=>{
 for(const system of ['quality','process']){const p=await destinationPlan('?view=approval&system='+system,only('approval.view'));assert.equal(p.destination.system,system);assert.equal(p.destination.view,'approval');}
 assert.equal((await destinationPlan('?view=approval',owner)).destination.system,'process');
 await assert.rejects(()=>destinationPlan('?view=approval&system=quality',()=>false),/DESTINATION_FORBIDDEN/);
});
void test('routine tabs survive cold entry and approval return; switching systems clears source context',()=>{
 for(const tab of ['sources','jobs','plans','reports','failed','cases']){const start='https://fixture.invalid/process/?system=quality&view=quality-inspections&rfTab='+tab;const current=destinationURL(start,{view:'quality-inspections',system:'quality'});assert.equal(current.searchParams.get('rfTab'),tab);const approval=destinationURL(start,{view:'approval',system:'quality'});assert.equal(approval.searchParams.get('rfTab'),tab);const back=destinationURL(approval,{view:'quality-inspections',system:'quality'});assert.equal(back.searchParams.get('rfTab'),tab);assert.equal(deliveryCandidate(approval.search).preferredSystem,'quality');assert.equal(deliveryCandidate(back.search).view,'quality-inspections');const process=destinationURL(approval,{view:'approval',system:'process'});assert.equal(process.searchParams.has('rfTab'),false);assert.equal(destinationURL(process,{view:'quality-inspections',system:'quality'}).searchParams.has('rfTab'),false);}
 for(const current of ['?system=quality&view=quality-dashboard&rfTab=plans','?system=process&view=approval&rfTab=plans','?system=quality&view=approval&rfTab=invalid'])assert.equal(destinationURL('https://fixture.invalid/'+current,{view:'quality-inspections',system:'quality'}).searchParams.has('rfTab'),false);
});

void test('approval loads BOM through its review endpoint while the BOM workspace retains its own bootstrap',async()=>{
 const keys=['masterDataControl','bomMasterControl','bomOverrides'];
 const approval=await destinationPlan('?view=approval',owner,keys);
 assert.ok(!approval.keys.includes('bomMasterControl'));
 assert.ok(!(await destinationPlan('?view=approval',only('approval.view'),keys)).deliveryKeys.includes('bomMasterControl'));
 assert.ok((await destinationPlan('?view=data&dataTab=bom',owner,keys)).keys.includes('bomMasterControl'));
});
