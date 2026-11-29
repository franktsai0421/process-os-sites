import test from 'node:test';
import assert from 'node:assert/strict';
import {expires,readLedger,stateFor,transition} from '../lib/piece-calibration.mjs';
import {resetIntent,applyReset} from '../lib/piece-calibration-reset.mjs';

function model(){
 const rows=['a','b'].map(id=>({id,assetCode:id,pieceMark:id,enabled:true,calibrationCycle:'monthly',calibrationMethod:'internal',calibratedAt:'2025-12-12',expiresAt:'2030-12-12'}));
 const active={id:'v1',status:'approved',equipment:rows},master={activeVersionId:'v1',versions:[active]},today='2026-11-26';
 let revision=0,uid=0,ledger=readLedger();
 const send=(cmd)=>{ledger=transition(ledger,active,cmd,{actor:{id:cmd.action==='approve'?'reviewer':'operator',role:'staff'},now:today+'T00:00:00Z',today,uid:()=>String(++uid)});revision++;};
 const round=(ids,date,outcome='pass')=>{
  send({action:'newPlan',ids});const plan=ledger.docs.at(-1);
  send({action:'save',doc:plan.id,start:date,end:date});send({action:'submit',doc:plan.id});send({action:'approve',doc:plan.id});
  const report=ledger.docs.at(-1);send({action:'save',doc:report.id,rows:ids.map(id=>({id,date,outcome,photos:['a'.repeat(64)]}))});
  send({action:'submit',doc:report.id});send({action:'approve',doc:report.id});return plan.plan;
 };
 const preview=plan=>resetIntent({ledger,master,revision},plan?undefined:null,today,plan);
 return {round,preview,master,get ledger(){return ledger;},apply(plan){ledger=applyReset(preview(plan),{actorId:'owner',at:today,token:'preview-token'});revision++;},facts:id=>stateFor(ledger,rows.find(r=>r.id===id),today)};
}
test('shared round is indivisible and must be latest for every participant',()=>{
 const m=model(),shared=m.round(['a','b'],'2026-09-25'),later=m.round(['b'],'2026-10-26');
 assert.throws(()=>m.preview(shared),/NEWER_ROUND/);
 assert.deepEqual(m.preview(later).preview.pieces[0].restore,{calibratedAt:'2026-09-25',expiresAt:'2026-10-25'});
 m.apply(later);assert(m.facts('b').locked);assert.equal(m.preview(shared).preview.pieces.length,2);
 m.apply(shared);assert.equal(m.ledger.docs.length,0);assert.equal(m.ledger.plans.length,0);assert(!m.facts('a').locked);
 assert.deepEqual(m.facts('a').dates,{calibratedAt:'2025-12-12',expiresAt:'2030-12-12'});
});
test('full reset retains master versions and removes actual histories',()=>{
 const m=model(),prior=structuredClone(m.master);m.round(['a','b'],'2026-09-25','fail');assert.equal(m.facts('a').status,'failed');m.apply();assert.deepEqual(m.master,prior);assert.equal(m.ledger.docs.length,0);assert.deepEqual(m.facts('a').history,[]);assert(!m.facts('a').locked);
});
test('unverifiable baseline rejects reset without changing the ledger',()=>{
 const m=model();m.round(['a'],'2026-09-25');
 delete m.ledger.plans[0].pieces[0].baseline;const before=structuredClone(m.ledger);
 assert.throws(()=>m.preview(),/BASELINE_UNVERIFIED/);assert.deepEqual(before,m.ledger);
});

test('a pending master date amendment fences both Reset scopes for the same piece only',()=>{
 const m=model(),plan=m.round(['a'],'2026-09-25');
 const before=m.master.versions[0].equipment;
 before[1].assetCode=before[0].assetCode;
 const proposed=structuredClone(before);
 const pending={id:'case',status:'pending',equipment:proposed};
 m.master.versions.push(pending);
 for(const shared of [false,true]){
  if(shared)m.master.workflow={pendingId:pending.id,cases:[{id:pending.id,status:'pending',before:{equipment:before},content:{equipment:proposed}}]};
  proposed[0].expiresAt='2030-12-13';
  for(const scope of [undefined,plan])assert.throws(()=>m.preview(scope),/DATE_AMENDMENT_PENDING/);
  proposed[0].expiresAt=before[0].expiresAt;proposed[0].notes='Other field';proposed[1].expiresAt='2030-12-13';
  for(const scope of [undefined,plan])assert.equal(m.preview(scope).preview.pieces[0].id,'a');
 }
 m.master.workflow.cases[0].content={equipment:[]};
 assert.throws(()=>m.preview(plan),/BASELINE_UNVERIFIED/);
 m.master.workflow.pendingId=null;m.master.workflow.cases[0].status=pending.status='withdrawn';
 assert.equal(m.preview(plan).preview.pieces[0].id,'a');
});

test('approved cycles use exact labels and trim matching bilingual values only',()=>{
 const m=model(),row=m.master.versions[0].equipment[0];
 for(const [raw,code] of [
  [' 每週一次／Hằng tuần ','weekly'],[' Hàng tháng ','monthly'],['每季','quarterly'],
  ['每半年一次 / Mỗi nửa năm','halfyear'],['每年一次 / Hằng năm','yearly'],[' yearly ','yearly'],
 ]){
  row.calibrationCycle=raw;
  assert(m.facts('a').selectable,raw);
  assert.equal(expires('2024-02-29',raw),expires('2024-02-29',code));
  assert.equal(row.calibrationCycle,raw);
 }
 assert.equal(expires('2024-02-29','每年一次'),'2025-02-28');
 for(const raw of ['', '  ', undefined,null,{}, 'custom','自訂','Tùy chỉnh','每年兩次','每年一次（視需要）',
  '每年一次 / Hằng tháng','每年 /','custom / Hằng năm','每年/每年/每年']){
  row.calibrationCycle=raw;
  assert(!m.facts('a').selectable);assert(m.facts('a').missing.includes('cycle'));
  assert.throws(()=>expires('2024-02-29',raw),/CYCLE/);
 }
});
