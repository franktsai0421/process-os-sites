import test from 'node:test';
import assert from 'node:assert/strict';
import {moldMasterProjection,moldHeader} from '../lib/mold-inspection-projection.mjs';

test('active reads omit private master drafts; selected Reset retains prior baseline and only matching pending before/after',()=>{
 const version=(id,status)=>({id,status,snapshot:{marker:id},privateOther:'no'});
 const active=version('active','approved'),prior=version('prior','superseded'),unrelated=version('unrelated','superseded'),pending=version('pending','pending');
 const flow={pendingId:'pending',working:{private:'no'},cases:[
  {id:'pending',status:'pending',before:{marker:'before'},content:{marker:'after'},privateOther:'no'},
  {id:'unrelated',status:'approved',before:{private:'no'},content:{private:'no'}},
 ]};
 const control={schemaVersion:1,activeVersionId:'active',versions:[active,prior,unrelated,pending],workflow:flow};
 const plan=(id,piece,version)=>({id,pieces:[{id:piece,baseline:{version}}]});
 const ledger={plans:[plan('a','target','prior'),plan('x','other','unrelated'),plan('b','target','active')]};
 const activeProjection=JSON.parse(moldMasterProjection(JSON.stringify(control),ledger,'active'));
 assert.deepEqual(activeProjection.versions,[{id:'active',status:'approved',snapshot:{marker:'active'}}]);
 assert.equal(Object.hasOwn(activeProjection,'workflow'),false);
 const reset=JSON.parse(moldMasterProjection(JSON.stringify(control),ledger,'reset','b'));
 assert.deepEqual(reset.versions.map(v=>v.id),['active','prior','pending']);
 assert.deepEqual(reset.workflow,{pendingId:'pending',cases:[{id:'pending',status:'pending',before:{marker:'before'},content:{marker:'after'}}]});
 assert.equal(JSON.stringify(reset).includes('private'),false);
});

test('list does not deliver photo IDs, comments or historical event payload from a report',()=>{
 const dto=moldHeader({id:'report',kind:'initial',rows:[{photos:['never-send-in-list']}],reason:'private-note',events:[{internal:'event'}]});
 assert.deepEqual(dto,{id:'report',kind:'initial',photoCount:1});
});

import {moldReadProjection} from '../lib/mold-inspection-projection.mjs';
import {allMoldEvidencePresent} from '../lib/mold-evidence.mjs';

test('routine bundled read is identical to list and selected detail only, including its parent plan header',()=>{
 const today='2026-12-01',master={id:'M',equipment:[]};
 const selected={id:'report',plan:'round',status:'draft',kind:'initial',ids:['one'],rows:[{id:'one',photos:['selected-photo']}]};
 const parent={id:'round',plan:'round',status:'approved',kind:'plan',ids:['one'],rows:[]};
 const other={id:'else',plan:'other',status:'pending',kind:'initial',ids:[],rows:[{id:'elsewhere',photos:['other-private-photo']}],reason:'other-private-reason'};
 const ledger={plans:[],retired:[],docs:[parent,selected,other]};
 const plain=moldReadProjection(ledger,master,today,{view:'list'});
 const detail=moldReadProjection(ledger,master,today,{view:'list',document:selected.id});
 const {focus,...sameList}=moldReadProjection(ledger,master,today,{view:'list',focus:selected.id});
 assert.deepEqual(sameList,plain);
 assert.deepEqual(focus.document,detail.document);
 assert.deepEqual([...focus.docs,focus.document],detail.docs);
 assert.doesNotMatch(JSON.stringify({focus,...sameList}),/other-private/);
 assert.equal(moldReadProjection(ledger,master,today,{view:'list',focus:'no-such-doc'}),null);
 assert.equal(moldReadProjection(ledger,master,today,{view:'review',focus:selected.id}),null);
});

test('evidence HEADs deduplicate, stay bounded, reject revoked/missing/error, and never accept partially checked evidence',async()=>{
 const ids=Array.from({length:12},(_,i)=>String(i)),rows=[{photos:ids},{photos:ids}];
 let inFlight=0,peak=0,calls=[];
 const head=async id=>{calls.push(id);peak=Math.max(peak,++inFlight);await new Promise(resolve=>setImmediate(resolve));--inFlight;return {};};
 assert.equal(await allMoldEvidencePresent(rows,[],head),true);
 assert.deepEqual(calls,ids);assert.equal(peak,4);
 calls=[];assert.equal(await allMoldEvidencePresent(rows,['10'],head),false);assert.deepEqual(calls,[]);
 assert.equal(await allMoldEvidencePresent(rows,[],async id=>id!=='8'),false);
 await assert.rejects(()=>allMoldEvidencePresent(rows,[],async()=>{throw Error('backend unavailable');}),/backend unavailable/);
 assert.equal(await allMoldEvidencePresent([],[],()=>assert.fail('no photos')),true);
});
