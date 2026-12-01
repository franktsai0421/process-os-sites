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
