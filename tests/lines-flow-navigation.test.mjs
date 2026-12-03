import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
import {setup,until} from './master-page-approved-history-ui-fixture.mjs';
void test('LINES committed departure cancels an unsent conflict dialog; reentry cannot revive old RAM or a pending action',async t=>{
 const x=await setup(t,'LINES');await x.click('開始修改草稿');x.fill('工段名稱','Unsent mine');const current=(await x.send('LINES')).body.control,path=['AB','lines',{id:'line-A'},'stages',{id:'stage-A'},'name'];
 const peer=await x.send('LINES',{command:x.save(current,[{patches:[{op:'set',path,value:'Saved peer'}],guards:[{path,value:current.workflow.working.AB.lines[0].stages[0].name}]}])},'reviewer');assert.equal(peer.status,200,JSON.stringify(peer.body));const row=x.snapshot().row,posts=x.posts().length;
 x.button('存取草稿').click();await until(()=>x.doc.querySelector('dialog'));x.c.ProcessMasterPages.leave();x.root.dataset.activeTab='users';await until(()=>!x.api.busy());assert.equal(x.doc.querySelector('dialog'),null);assert.equal(x.posts().length,posts);assert.deepEqual(x.snapshot().row,row);
 x.root.dataset.activeTab='line-admin';const next=x.c.ProcessMasterPages.mount(x.root,{page:'LINES'});await until(()=>!next.busy()&&x.field('工段名稱')?.value==='Saved peer');assert.equal(next.dirty(),false);assert.equal(x.posts().length,posts);
});
void test('LINES no-conflict Save performs one comparison read and one CAS without polling or redundant confirmation read',async t=>{
 const x=await setup(t,'LINES');await x.click('開始修改草稿');x.fill('工段名稱','One LINES Save');const start=x.calls.length;await x.click('存取草稿');const calls=x.calls.slice(start),post=calls.findIndex(row=>row.method==='POST');assert.equal(calls.slice(0,post).filter(row=>row.method==='GET').length,1);assert.equal(calls.filter(row=>row.method==='POST').length,1);assert(Number.isSafeInteger(calls[post].body.command.expectedRevision));assert.equal((await x.readRoot()).workflowScopes.LINES.saved.content.AB.lines[0].stages[0].name,'One LINES Save');
});

void test('LINES dirty submit requires explicit confirmation and discard restores the saved base without a write',async t=>{
 const x=await setup(t,'LINES');
 await x.click('開始修改草稿');x.fill('工段名稱','Saved baseline');await x.click('存取草稿');
 const posts=x.posts().length,submit=()=>x.button('送出審核'),discard=()=>x.button('取消本機修改');
 assert.equal(submit().disabled,false);assert.equal(discard().disabled,true);
 x.fill('工段名稱','Unsent edit');assert.equal(discard().disabled,false);assert.equal(submit().disabled,false);
 let confirmations=0;x.c.prompt=prompt=>{assert.match(prompt,/先存取.*再送出審核/);confirmations++;return null;};
 await x.click('送出審核');assert.equal(confirmations,1);assert.equal(x.posts().length,posts);
 assert.equal(x.field('工段名稱').value,'Unsent edit');assert.equal(x.api.dirty(),true);
 await x.click('取消本機修改');assert.equal(x.field('工段名稱').value,'Saved baseline');
 assert.equal(discard().disabled,true);assert.equal(submit().disabled,false);assert.equal(x.posts().length,posts);
});

void test('LINES dirty submit pins the acknowledged native Save in its subsequent Submit',async t=>{
 const x=await setup(t,'LINES');await x.click('開始修改草稿');x.fill('工段名稱','Save and submit this edit');
 const start=x.posts().length;let confirmations=0;x.c.prompt=()=>{confirmations++;return 'Verified change';};
 await x.click('送出審核');assert.equal(x.api.inspect().error,'');assert.equal(confirmations,1);
 const posts=x.posts().slice(start).map(row=>row.body.command),flow=(await x.readRoot()).workflowScopes.LINES;
 assert.deepEqual(posts.map(cmd=>cmd.action),['save','submit']);assert.equal(posts[0].generation,posts[1].generation);
 assert.equal(posts[1].savedId,flow.saved.id);assert.equal(posts[1].expectedRevision,flow.receipts[posts[0].operationId].result.revision);
 assert.equal(flow.saved.content.AB.lines[0].stages[0].name,'Save and submit this edit');assert.equal(flow.cases.find(c=>c.id===flow.pendingId).savedId,flow.saved.id);
});

void test('LINES actual approve button reloads its independent owner and refreshes production canvas routing without PROCESS approval',async t=>{
 const x=await setup(t,'LINES'),original=await x.readRoot(),control={pageDraftLayout:original.pageDraftLayout,active:{},versions:[]},runtime={routing:{lines:[...original.active.LINES.AB.lines,...original.active.LINES.C.lines],productRoutes:{}},categoryGroups:[]};
 Object.assign(x.c,{control,clone:value=>JSON.parse(JSON.stringify(value)),data:{products:[],categories:[]},routing:{productRoutes:{},lines:[]},lines:[],reconcileEditorMaster(){}});x.c.ProcessSync.deliveryProjection=true;x.c.ProcessSync.catalog=runtime;
 vm.runInContext(fs.readFileSync('public/process/master-shared-client.js','utf8'),x.c);const bridge=x.c.createMasterSharedBridge({control});x.c.shared=bridge;
 const source=ts.createSourceFile('master-data.js',fs.readFileSync('public/process/master-data.js','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);let actual,projection;const find=node=>{if(ts.isFunctionDeclaration(node)&&node.name?.text==='applyActive')actual=node.getText(source);if(ts.isVariableDeclaration(node)&&node.name?.text==='projected')projection=node.getText(source);ts.forEachChild(node,find);};find(source);assert(actual&&projection);vm.runInContext('const '+projection+';\n'+actual,x.c);
 x.c.MasterDataWorkflow={shared:bridge,loadScope:scope=>{assert.equal(scope,'LINES');return bridge.load(scope);},applyActive:()=>x.c.applyActive()};
 const first=original.active.LINES.AB.lines[0].stages[0];
 const toggle=async action=>{
  const stage=x.root.querySelectorAll('[data-lines-stage-id]').find(row=>row.dataset.linesStageId===first.id);
  const button=stage.querySelector('[data-lines-action="'+action+'"]');assert(button&&!button.disabled);button.click();await x.idle();
 };
 await x.click('開始修改草稿');x.fill('工段名稱','Approved canvas refresh');await toggle('disable');
 await x.click('存取草稿');await x.click('送出審核');assert(x.c.ProcessSync.catalog.routing.lines[0].stages.some(row=>row.id===first.id));
 await x.click('核准');assert.equal(x.api.inspect().error,'');assert.equal((await x.readRoot()).active.LINES.AB.lines[0].stages[0].name,'Approved canvas refresh');
 assert.equal(x.c.routing.lines[0].stages.some(row=>row.id===first.id),false);
 assert.equal(control.active.AB.products,undefined,'owner remains independent topology; fallback is read-only composition');
 assert.equal(control.active.PROCESS,undefined);assert.deepEqual((await x.readRoot()).active.PROCESS,original.active.PROCESS);assert.equal(x.posts().length,4);
 await x.click('開始修改草稿');await toggle('restore');await x.click('存取草稿');await x.click('送出審核');
 assert.equal(x.c.routing.lines[0].stages.some(row=>row.id===first.id),false);
 await x.click('核准');assert.equal(x.api.inspect().error,'');const restored=x.c.routing.lines[0].stages.find(row=>row.id===first.id);assert.equal(restored.code,first.code);assert.equal(restored.name,'Approved canvas refresh');
 assert.deepEqual((await x.readRoot()).active.PROCESS,original.active.PROCESS);assert.equal(x.posts().length,8);
});
