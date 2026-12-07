import test from 'node:test';
import assert from 'node:assert/strict';
import {observeProcessV10Intake} from '../public/process/rebuild-process-v10-intake.mjs';

test('private intake retrieves the original receipt before unlocking new saves',async()=>{
 const saved={receipt:{savedId:'qa-saved'},control:{workflow:{saved:{content:{'A-QA':[]}}}}};
 const previous={document:globalThis.document,MutationObserver:globalThis.MutationObserver};
 let permitted=true,unknown=true,receiptMissing=false,receiptConfirmed=false,tries=0,saves=0,removed=0,repaints=0,seals=0;
 const html=new Map();class Element{
  constructor(tag){this.tag=tag;this.children=[];this.value='';this.isConnected=true;this.textContent='';}
  append(...children){this.children.push(...children);}
  remove(){this.isConnected=false;for(const x of this.children)x.remove();if(this.id)html.delete(this.id);}
  setAttribute(){}
  after(box){for(const e of [box,...box.children,...box.children.flatMap(x=>x.children)])if(e.id)html.set(e.id,e);}
 }
 const footer=new Element('section');
 globalThis.document={documentElement:{lang:'zh'},querySelector:()=>({closest:()=>footer}),getElementById:id=>html.get(id),createElement:tag=>new Element(tag),body:new Element('body')};
 globalThis.MutationObserver=class{constructor(fn){this.fn=fn;}observe(){}disconnect(){removed++;}};
 try{
  const ui=observeProcessV10Intake({eligible:()=>permitted,pending:()=>unknown,save:async()=>{saves++;return saved;},
   recover:async()=>{tries++;if(receiptMissing)throw Object.assign(Error('OPERATION_NOT_FOUND'),{status:404});if(receiptConfirmed){unknown=false;return saved;}return null;},
   seal:async()=>{seals++;unknown=false;return {abandoned:true};},
   repaint:()=>{repaints++;html.get('process-v10-stage-intake')?.remove();},message:e=>e.message});
  assert.equal(html.get('process-v10-stage-save').disabled,true);assert.equal(html.get('process-v10-save-recover').hidden,false);
  const next=html.get('process-v10-stage-json');next.value='{}';
  await html.get('process-v10-stage-save').onclick();assert.equal(saves,0);
  await html.get('process-v10-save-recover').onclick();assert.equal(tries,1);assert.equal(html.get('process-v10-stage-save').disabled,true);
  assert.equal(next.value,'{}');assert.equal(repaints,0);
  assert.equal(html.get('process-v10-seal-uncommitted').hidden,true);
  await html.get('process-v10-seal-uncommitted').onclick();assert.equal(seals,0);
  receiptMissing=true;
  await html.get('process-v10-save-recover').onclick();assert.equal(tries,2);
  assert.equal(html.get('process-v10-seal-uncommitted').hidden,false);
  await html.get('process-v10-seal-uncommitted').onclick();assert.equal(seals,1);assert.equal(html.get('process-v10-stage-save').disabled,false);
  assert.equal(html.get('process-v10-save-recover').hidden,true);assert.equal(repaints,1);assert.equal(html.get('process-v10-stage-json').value,'');
  html.get('process-v10-stage-json').value=JSON.stringify({format:'process-rebuild-photos-v1',photos:[{stage:'A-QA'},{stage:'A-QA'}]});
  await html.get('process-v10-stage-save').onclick();
  assert.equal(saves,1);assert.equal(html.get('process-v10-stage-status').textContent,'已儲存照片：2');
  permitted=false;ui.sync();assert.equal(html.has('process-v10-stage-intake'),false);ui.stop();assert.equal(removed,1);
 }finally{globalThis.document=previous.document;globalThis.MutationObserver=previous.MutationObserver;}
});
