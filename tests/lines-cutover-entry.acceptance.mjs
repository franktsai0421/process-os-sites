// Compiled SPA, original platform login and independent sessions on disposable D1/R2.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createLinesFixture} from './lines-native-fixture.mjs';
import {nativeUI,catalogChoices,processChoices,letters} from './lines-cutover-owners.acceptance.mjs';

const plan=[[1365,'zh',false],[1365,'zh',true],[390,'vi','lines-only']];
for(const [width,lang,adopted] of plan){
  const layout=adopted===true?'page-v1':adopted||'legacy';
  void test('signed original line-admin '+layout+' '+width+' '+lang,async t=>{
    const {fixture,password}=await createLinesFixture({adopted,stagesPerLine:2,historyVersions:1,linesV7:true});
    t.after(()=>fixture.close());
    const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
    t.after(()=>browser.close());
    const ui=nativeUI({fixture,password,browser,width,lang}),{login,idle,owner,operation,stage,navigate,queue,select}=ui;
    const w=await login('staff',adopted?'AB':'line-admin');
    if(!adopted){
      await w.locator('[data-lines-readonly]').waitFor();
      assert.equal(await ui.button(w,'begin').count(),0);
      assert.equal((await ui.get(w,'master/pages?scope=LINES',409)).error,'MASTER_PAGE_CUTOVER_REQUIRED');
      return;
    }
    const mixed=adopted==='lines-only';
    if(mixed)await w.locator('#master-product-search').waitFor();else await idle(w,'AB');
    await w.locator('.master-tabs [data-tab="line-admin"]').click();await idle(w);
    const r=await login('reviewer','line-admin'),viewer=await login('reader','line-admin'),limited=await login('lines-only','line-admin');
    await idle(r);
    const restricted=viewer.locator('[data-lines-readonly], [data-master-page="LINES"]');await restricted.first().waitFor();
    if(await ui.button(viewer,'begin').count())assert.equal(await ui.button(viewer,'begin').isEnabled(),false);
    await idle(limited);
    const old=(await ui.get(r,'master/workflow?scope=AB&legacyVersionId=legacy-AB-0')).legacyVersion;
    const selection=w.locator('[data-lines-select]');
    assert.deepEqual(await selection.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),letters);
    const pointer=()=>fixture.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
    const init=await pointer(),readCount=ui.reads.length;
    for(const l of letters){
      const row=await stage(limited,l,l+'-CUT');
      const detailRequest=limited.waitForResponse(res=>{const url=new URL(res.url());return url.pathname==='/api/master/stage-usage'&&url.searchParams.has('stageId');});
      await row.locator('[data-lines-action=references]').click();
      const res=await detailRequest;assert.equal(res.status(),200);const proof=await res.json();
      assert.equal(proof.inUse,true);assert.equal(proof.details.hidden,true);assert.deepEqual(proof.details.references,[]);
      const warning=limited.locator('[data-lines-references][data-stage-in-use]');await warning.waitFor();
      assert.equal(await warning.locator('a').count(),0);
      assert.equal(await row.locator('[data-lines-action=delete]').isEnabled(),false);
      assert(!/無引用|Không có tham chiếu/.test(await warning.innerText()));
    }
    for(const l of letters){await select(w,l);assert.equal(await ui.rows(w).count(),2);}
    ui.assertNoHistory(readCount,'staff','changing active line');
    assert.deepEqual(await pointer(),init);
    await operation(w,'begin');
    assert.equal(await w.getByRole('button',{name:/^(新增線別|Thêm chuyền)$/}).count(),0);

    const retainedLinks=[];
    for(const l of letters){
      const cut=await stage(w,l,l+'-CUT');
      await cut.locator('[data-lines-action=references]').click();
      const warning=w.locator('[data-lines-references][data-stage-in-use]');
      const link=warning.locator('a').first();await link.waitFor();
      retainedLinks.push(await link.getAttribute('href'));
      assert.equal(await cut.locator('[data-lines-action=delete]').isEnabled(),false);
      if(l==='B'){
        const empty=await stage(w,'B','B-S1');
        const proof=w.waitForResponse(res=>{const u=new URL(res.url());return u.pathname==='/api/master/stage-usage'&&u.searchParams.get('code')==='B-S1';});
        await empty.locator('[data-lines-action=references]').click();
        const response=await proof;assert.equal(response.status(),200);const detail=await response.json();
        assert.ok(detail.inUse);assert.ok(detail.details.references.some(row=>row.kind==='process-stage'&&row.stage==='B-S1'));
        await warning.getByText(lang==='vi'?/chưa có mẫu/:/尚無範本/).first().waitFor();
        assert.equal(await empty.locator('[data-lines-action=delete]').isEnabled(),false);
      }
      await cut.locator('[data-lines-stage-name]').fill('Native '+l+' renamed');
      const hidden=await stage(w,l,l+'-S1');
      await hidden.locator('[data-lines-action=disable]').click();
      await w.locator('[data-lines-action=add]').click();
      const add=w.locator('[data-lines-add]');
      await add.locator('[data-lines-add-field=code]').fill(l+'-NEW');
      await add.locator('[data-lines-add-field=name]').fill('Native '+l+' new');
      await add.locator('[data-lines-action=confirm-add]').click();await add.waitFor({state:'detached'});
      await idle(w);
    }
    await operation(w,'save');
    const saved=await owner(w);assert.ok(saved.workflow.saved.id);
    await w.reload();await idle(w);
    for(const l of letters){
      const part=l==='C'?'C':'AB', content=saved.workflow.saved.content[part].lines.find(row=>row.code===l);
      const chosen=await stage(w,l,l+'-CUT');
      assert.equal(await chosen.locator('[data-lines-stage-name]').inputValue(),'Native '+l+' renamed');
      assert.equal(await chosen.getAttribute('data-lines-stage-id'),content.stages.find(s=>s.code===l+'-CUT').id);
      assert.equal(await (await stage(w,l,l+'-S1')).locator('[data-lines-action=restore]').count(),1);
    }
    // Use another holder of existing catalog edit rights to open the real
    // product forms; ordinary form opening and cancelling must not save them.
    const consumer=await login('staff','AB');
    await catalogChoices(ui,consumer,mixed,l=>[l+'-S1']);
    await processChoices(ui,consumer);
    await operation(w,'submit');
    const initial=await owner(r),id=initial.workflow.pendingId;assert.ok(id);
    assert.equal(await ui.button(w,'save').count(),0);
    assert.equal(await ui.button(w,'approve').count(),0);
    await queue(r,id); // Fixed payload and history are requested only after explicit queue detail.
    for(const l of letters){
      const diff=r.locator('.master-diff-scroll');
      await diff.getByText(l+'-NEW',{exact:false}).first().waitFor();
      const disable=diff.locator('tr').filter({hasText:l+'-S1'});
      assert.equal(await disable.count(),1);assert.match(await disable.innerText(),lang==='vi'?/Ngừng sử dụng|Đã ngừng|Đã tắt/:/已停用/);
    }
    await catalogChoices(ui,consumer,mixed,l=>[l+'-S1']);
    await queue(w,id,'withdraw');
    await navigate(w,'line-admin');await idle(w);await operation(w,'submit');
    const submitted=await owner(r);assert.notEqual(submitted.workflow.pendingId,id);
    await queue(r,submitted.workflow.pendingId,'approve');
    const after=await owner(w),approved=after.versions.find(v=>v.id===after.activeVersionId);
    assert.equal(after.workflow.pendingId,null);
    for(const l of letters){
      const data=approved.snapshot[l==='C'?'C':'AB'].lines.find(row=>row.code===l).stages;
      assert.equal(data.find(s=>s.code===l+'-S1').active,false);
      assert.equal(data.find(s=>s.code===l+'-CUT').name,'Native '+l+' renamed');
      assert.ok(data.find(s=>s.code===l+'-NEW'));
    }
    const approvedCase=(await ui.get(r,'master/pages?scope=LINES&caseId='+encodeURIComponent(submitted.workflow.pendingId))).reviewCase;
    assert.equal(approvedCase.actor.id,'staff');assert.equal(approvedCase.result.actor.id,'reviewer');
    assert.equal(approvedCase.result.selfReview,false);
    await catalogChoices(ui,consumer,mixed,l=>[l+'-NEW']);
    await processChoices(ui,consumer,{changed:true,create:true});
    const original=(await ui.get(r,'master/workflow?scope=AB&legacyVersionId=legacy-AB-0')).legacyVersion;
    assert.deepEqual(original,old);
    const processFlow=(await ui.get(r,'master/workflow?scope=PROCESS&caseMetadata=1')).control.workflow;
    for(const l of letters)for(const body of [processFlow.active.content,processFlow.working,processFlow.saved.content]){
      assert.equal(Object.hasOwn(body,l+'-NEW'),false,'truly unused stage must have no PROCESS slot at all');
    }
    await navigate(w,'line-admin');await idle(w);await operation(w,'begin');
    for(const l of letters){
      const hidden=await stage(w,l,l+'-S1');
      if(l==='C'){
        // Reusing a disabled code must restore the original stable ID.
        await w.locator('[data-lines-action=add]').click();
        const add=w.locator('[data-lines-add]');
        await add.locator('[data-lines-add-field=code]').fill('C-S1');
        await add.locator('[data-lines-add-field=name]').fill('Restored C S1');
        await add.locator('[data-lines-action=confirm-add]').click();
        await add.waitFor({state:'detached'});await idle(w);
        assert.equal(await (await stage(w,'C','C-S1')).getAttribute('data-lines-stage-id'),
          approved.snapshot.C.lines[0].stages.find(s=>s.code==='C-S1').id);
      }else await hidden.locator('[data-lines-action=restore]').click();
      const unreferenced=await stage(w,l,l+'-NEW');
      const prompts=ui.deletionPrompts.length,removedId=await unreferenced.getAttribute('data-lines-stage-id');
      await unreferenced.locator('[data-lines-action=delete]').click();
      await w.locator('[data-lines-stage-id="'+removedId+'"]').waitFor({state:'detached'});
      assert.deepEqual(ui.deletionPrompts.slice(prompts),[1,2].map(step=>({id:'staff',lang,step})));

    }
    const mutations=ui.writes.length;
    await operation(w,'submit'); // Dirty single-click submit first saves the exact input.
    assert.equal(ui.writes.slice(mutations).filter(x=>x.path==='/api/master/pages').length,2);
    const restored=await owner(r);await queue(r,restored.workflow.pendingId,'approve');
    await catalogChoices(ui,consumer,mixed,l=>[l+'-S1']);
    if(!mixed){
      await navigate(consumer,'AB');await idle(consumer,'AB');
      await ui.button(consumer,'begin').click();await idle(consumer,'AB');
      const productLine=consumer.getByLabel(lang==='vi'?'Chuyền':'線別',{exact:true}).first();
      for(const line of ['B','A']){
        await productLine.selectOption(line);
        const picker=consumer.locator('#data-content select[aria-label*="A1"]');
        assert.deepEqual(await picker.locator('option').evaluateAll(options=>options.map(o=>o.value)),[line+'-CUT',line+'-S1']);
      }
    }
    for(const [i,href] of retainedLinks.entries()){
      const l=letters[i];
      const detail=await consumer.context().newPage();
      await detail.goto(ui.origin+href);
      const record=detail.locator('#master-reference-record[open] dl');
      await record.waitFor();
      assert.ok((await record.innerText()).includes(l+'-CUT'));
      assert.ok((await record.innerText()).includes(l+'1'));
      await detail.close();
    }
    const final=await owner(w);
    for(const l of letters){
      const data=final.workflow.active.content[l==='C'?'C':'AB'].lines.find(row=>row.code===l).stages;
      assert.equal(data.find(s=>s.code===l+'-S1').active===false,false);
      assert.equal(data.some(s=>s.code===l+'-NEW'),false);
    }
    assert.equal(await w.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(ui.errors,[]);assert.deepEqual(ui.external,[]);
  });
}

import {unchangedProcessBrowser,conflictingProcessBrowser} from './lines-cutover-process-open.mjs';
void test('first LINES Begin retains the unchanged original open PROCESS draft through review',unchangedProcessBrowser);
void test('original LINES entry protects modified, saved and pending original PROCESS work',conflictingProcessBrowser);

for(const lang of ['zh','vi'])for(const width of [320,390,1365]){
  void test('LINES version card states and review entry '+lang+' '+width,async t=>{
    const {verifyLinesLayout}=await import('./lines-cutover-layout.mjs');
    await verifyLinesLayout(t,lang,width);
  });
}
