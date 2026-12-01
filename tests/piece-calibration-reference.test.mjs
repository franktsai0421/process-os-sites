import test from 'node:test';
import assert from 'node:assert/strict';
import {addEquipmentReferences,pinEquipmentReferences} from '../lib/piece-calibration-reference.mjs';
import {listLedger,listDocuments} from '../lib/piece-calibration-list.mjs';
import {effective} from '../lib/piece-calibration.mjs';
const hash=n=>n.repeat(64);
function master(){const approved={id:'v1',status:'approved',equipment:[{id:'one',assetCode:'same',photoId:hash('a')},{id:'two',assetCode:'same',photoId:hash('b')},{id:'three',photoHidden:true,photoId:hash('a')},{id:'four',photoSource:{webSha256:hash('c')}},{id:'five',photoSource:{webPath:'https://invalid.example'}}],groups:[{photoId:hash('d')}]};
 return effective(JSON.stringify({schemaVersion:1,activeVersionId:'v1',versions:[approved,{...approved,status:'draft',equipment:[{id:'one',photoId:hash('f')}]}]}),x=>x);}
test('approved equipment record only: never asset/family/draft or unverified URL',()=>{
 const m=master(),v={items:m.equipment.map(({id})=>({id})),archive:[{id:'gone'}]};addEquipmentReferences(v,m);
 assert.deepEqual([...v.items,...v.archive].map(r=>r.equipmentReference.photoId),[hash('a'),hash('b'),null,hash('c'),null,null]);
 const scoped={items:[{id:'one'},{id:'two'}],archive:[]};addEquipmentReferences(scoped,m,new Set(['one']));assert(!Object.hasOwn(scoped.items[1],'equipmentReference'));
});
for(const kind of ['initial','retest'])test(kind+' approval freezes its own reference independently from evidence or future master changes',()=>{
 const m=master(),d={id:'report',plan:'plan',kind,status:'approved',ids:['one','two','three'],rows:['one','two','three'].map(id=>({id,photos:[hash('e')]}))};
 pinEquipmentReferences(d,m);m.equipment[0].photoId=hash('c');const l={schema:1,docs:[d],plans:[],audit:[],retired:[]};
 const direct=JSON.parse(listLedger(JSON.stringify(l),'report',null)).docs;
 const projected=listDocuments(direct,{document:'report',verify:new Set()})[0];
 assert.deepEqual(projected.rows.map(r=>r.equipmentReference.photoId),[hash('a'),hash('b'),null]);assert(projected.rows.every(r=>r.photos[0]===hash('e')));
 const scoped=JSON.parse(listLedger(JSON.stringify(l),null,'two')).docs[0];assert.equal(scoped.rows[1].equipmentReference.photoId,hash('b'));assert(!scoped.rows[0].equipmentReference);
 const legacy=structuredClone(d);delete legacy.rows[0].equipmentReference;assert(!listDocuments([legacy],{document:'report',verify:new Set()})[0].rows[0].equipmentReference);
});
