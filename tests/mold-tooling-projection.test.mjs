import assert from 'node:assert/strict';
import test from 'node:test';
import {projectMolds} from '../lib/mold-tooling-projection.mjs';

const piece=(i,expires='2026-12-20',inactive=false)=>({pieceId:'legacy-'+i,pieceCode:'MOLD-'+i,inboundDate:'2025-01-01',lastCalibrationDate:'2026-10-12',validUntil:expires,inactive});
const loc=(kind,holderId='shared')=>({kind,holderId});
const tool=(id,pieces,opts={})=>({id,code:'SYN-'+id,nameZh:'模具測試',nameVi:'Khuôn mẫu',categoryId:'c',location:loc('internal'),enabled:true,archived:false,quantity:pieces?.filter(p=>!p.inactive).length??1,unit:'PCS',inspectionFrequency:'monthly',frequencyMonths:1,...(pieces&&{pieces}),...opts});
const holder='  Kho Kiểm thử · NV  ';
const master=(tools,more={})=>({tools,categories:[{id:'c',nameVi:'Đồ mẫu',nameZh:'樣品類別'}],custodians:[{id:'shared',nameVi:holder,nameZh:'不可用中文值'}],suppliers:[{id:'shared',nameVi:'Bên ngoài'}],transfers:[],...more});
const move=(id,to,correctionOf)=>({id,toolId:'a',to,...(correctionOf&&{correctionOf})});

test('replicas are deterministic, dates and status are per-piece, frequency is inherited, data is never rewritten',()=>{
 const s=master([tool('a',[piece(1),piece(2,''),piece(3,'2027-01-01',true)]),tool('legacy',undefined),tool('none',[piece(1)],{inspectionFrequency:null,frequencyMonths:null}),tool('weekly',undefined,{inspectionFrequency:'weekly',frequencyMonths:null})]);
 const snapshot=structuredClone(s),r=projectMolds(s);
 assert.deepEqual(r.map(x=>[x.id,x.calibrationCycle,x.expiresAt,x.enabled,x.manualInactive]),[
  ['a:legacy-1','monthly','2026-12-20',true,false],['a:legacy-2','monthly','',true,false],['a:legacy-3','monthly','2027-01-01',false,true],
  ['legacy:legacy-1','monthly','',true,false],['none:legacy-1','','2026-12-20',true,false],['weekly:legacy-1','weekly','',true,false],
 ]);
 assert.deepEqual([r[0].categoryId,r[0].category,r[0].categoryVi],['c','樣品類別','Đồ mẫu']);
 assert.deepEqual(s,snapshot);
 assert.deepEqual(projectMolds(s),r);
});

test('invalid unsupported groups are isolated, never alter verified neighbors or manufacture dates',()=>{
 const s=master([tool('ok',[piece(1)]),tool('bad-count',undefined,{quantity:600}),tool('bad-shape',[{...piece(1),pieceId:[]}]),tool('xs',undefined,{pieces:{opaque:'retained'}}),tool('duplicate',undefined),tool('duplicate',undefined),tool('dup-key',[piece(1),piece(1)]),tool('retired',[piece(1,'2027-12-20',true)])]);
 const before=JSON.stringify(s);
 const r=projectMolds(s);
 assert.deepEqual(r.map(x=>x.id),['ok:legacy-1','retired:legacy-1']);
 assert.equal(r[1].enabled,false);
 assert.equal(before,JSON.stringify(s));
});

test('typed owner IDs, exact Vietnamese text in both languages, approved corrections and unresolved external holder',()=>{
 const s=master([tool('a',[piece(1)]),tool('b',[piece(1)],{location:loc('external')})],{transfers:[move('older',loc('external')),move('newer',loc('internal')),move('corr-old',loc('external'),'older'),move('unknown',loc('external','missing'))]});
 assert.deepEqual(projectMolds(s).map(r=>r.custodyUnit),[holder,'Bên ngoài']);
 s.suppliers=[];
 assert.deepEqual(projectMolds(s).map(r=>r.custodyUnit),[holder,'']);
 assert.equal(Object.hasOwn(projectMolds(s)[0],'owner'),false);
});
