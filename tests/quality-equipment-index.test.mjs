import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activeEquipmentIndex, firstEquipmentRowsById} from '../lib/equipment-catalog.mjs';

const raw = JSON.stringify({
  activeVersionId:'live',
  versions:[
    {id:'old',status:'superseded',equipment:[{id:'obsolete',enabled:true}]},
    {id:'draft',status:'draft',equipment:[{id:'draft-only',enabled:true}]},
    {id:'live',status:'approved',equipment:[
      {id:'ok',enabled:true,photoId:'approved-photo'},
      {id:'unavailable',enabled:true},
      {id:'disabled',enabled:false},
    ]},
  ],
  calibrationUnavailable:['unavailable'],
  calibrationApprovedDates:{ok:{calibratedAt:'2026-11-30',expiresAt:'2027-06-01'}},
});

test('four workflows can keep an existing snapshot without building a validation index', () => {
  let calls=0;
  const index=activeEquipmentIndex(raw,(value)=>{calls++;return JSON.parse(value);});
  assert.equal(calls,0);
  assert.equal(index.get('ok').photoId,'approved-photo');
  assert.equal(index.get('ok').expiresAt,'2027-06-01');
  assert.equal(index.get('unavailable').enabled,false);
  assert.equal(index.get('disabled').enabled,false);
  assert.equal(index.has('obsolete'),false);
  assert.equal(index.has('draft-only'),false);
  assert.equal(calls,1);
});

test('an isolated later request cannot inherit an earlier availability decision', () => {
  const earlier=activeEquipmentIndex(raw,JSON.parse);
  const changed=JSON.parse(raw);
  changed.calibrationUnavailable.push('ok');
  const current=activeEquipmentIndex(JSON.stringify(changed),JSON.parse);
  assert.equal(current.get('ok').enabled,false);
  assert.equal(earlier.get('ok').enabled,true);
});

test('malformed calibration availability is not accepted on lookup', () => {
  const bad={...JSON.parse(raw),calibrationUnavailable:'invalid'};
  assert.throws(()=>activeEquipmentIndex(JSON.stringify(bad),JSON.parse).has('ok'),/EQUIPMENT_CATALOG_INVALID/);
});

test('picker hierarchy keeps first-match semantics and row identities', () => {
  const first={id:'a',label:'first'};
  const rows=[first,{id:'a',label:'duplicate'},{id:'b'}];
  const index=firstEquipmentRowsById(rows);
  for(const id of ['a','b','missing'])assert.equal(index.get(id),rows.find(row=>row.id===id));
});
