import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright';
import {createAbPageBenchmarkFixture} from './ipqc-ab-page-benchmark-fixture.mjs';

const route = '/process/?system=quality&view=data&dataTab=quality-ipqc-ab';
const scope = 'A:GROUP-1';

async function openActor(browser, fixture, id, writes) {
  const context = await browser.newContext({viewport:{width:1280,height:850}, locale:'zh-TW'});
  await context.addCookies([{name:'process_demo',value:fixture.cookie(id),url:fixture.url.origin}]);
  await context.addInitScript(() => localStorage.setItem('processUILanguage','zh'));
  await context.route('**/*', route => new URL(route.request().url()).origin === fixture.url.origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/ipqc-ab/workflow') {
      const body = request.postDataJSON();
      writes.push(body.command?.action || body.action);
    }
  });
  await page.goto(fixture.url.origin + route);
  await page.locator('#ipqcab-line').waitFor();
  return page;
}

function commandResponse(page, action) {
  return page.waitForResponse(response => response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/ipqc-ab/workflow' &&
    response.request().postDataJSON()?.command?.action === action);
}

void test('cancelled edit on a reopened AB draft follows its submitted case without reloading', async t => {
  const fixture = await createAbPageBenchmarkFixture(process.env.PROCESS_PROGRAM_COMMIT);
  t.after(() => fixture.close());
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  t.after(() => browser.close());
  const writes = [];
  const editor = await openActor(browser,fixture,'ab-bench-editor',writes);
  const edit = editor.locator('[data-ab-edit-item]').first();
  const standard = 'Saved standard for the cancel regression';
  await editor.locator('#ipqcab-begin').click();
  await edit.click();
  await editor.locator('#ab-standard').fill(standard);
  await editor.locator('#ab-apply').click();
  await editor.locator('#ipqcab-save').click();
  await editor.locator('[data-vd-saver]').filter({hasText:'Synthetic benchmark editor'}).waitFor();
  const saved = (await fixture.readRoot()).moduleDraft.workflow.saved;
  assert.equal(saved.actor.id,'ab-bench-editor');
  assert.equal(saved.content.scopes[scope].items[0].standard,standard);
  await editor.reload();
  await edit.click();
  assert.equal(await editor.locator('#ab-standard').inputValue(),standard);
  await editor.locator('#ab-standard').fill('Discard this unsaved change');
  await editor.locator('[data-ab-close]').first().click();
  assert.deepEqual(writes,['begin-v1','save']);

  const dialog = editor.locator('dialog[open]');
  async function submit(reason) {
    await editor.locator('#ipqcab-submit').click();
    await dialog.locator('textarea').fill(reason);
    const submitted = commandResponse(editor,'submit');
    await dialog.locator('button[type=submit]').click();
    const response = await submitted;
    assert.equal(response.status(),200);
    const {caseId} = (await response.json()).receipt;
    await editor.locator('#ipqcab-submit').waitFor({state:'detached'});
    await editor.locator('#toast').filter({hasText:'IPQC-AB 整份操作已完成'}).waitFor({state:'attached'});
    const pending = (await fixture.readRoot()).moduleDraft.workflow;
    assert.equal(pending.pendingId,caseId);
    assert.deepEqual(pending.cases.filter(c => c.status === 'pending').map(c => [c.id,c.savedId,c.content]),
      [[caseId,saved.id,saved.content]]);
    const toolbar = {
      enabledSave:await editor.locator('#ipqcab-save:enabled').count(),
      enabledSubmit:await editor.locator('#ipqcab-submit:enabled').count(),
      enabledWithdraw:await editor.locator('#ipqcab-withdraw:enabled').count(),
    };
    assert.deepEqual(toolbar,{enabledSave:0,enabledSubmit:0,enabledWithdraw:1},
      'toolbar after submit readback must follow the durable pending case');
    assert.equal(await editor.locator('#ipqcab-save:visible').count(),0);
    assert.match(await editor.locator('.vd-top h3').innerText(),/待審/);
    return caseId;
  }
  const originalId = await submit('Synthetic first submission');
  await editor.locator('#ipqcab-withdraw').click();
  assert((await dialog.innerText()).includes(originalId),'withdraw targets the submitted case');
  await dialog.locator('textarea').fill('Synthetic withdrawal');
  const withdrawing = commandResponse(editor,'withdraw');
  await dialog.locator('button[type=submit]').click();
  assert.equal((await withdrawing).status(),200);
  await editor.locator('#ipqcab-save:enabled').waitFor();
  await editor.locator('#ipqcab-submit:enabled').waitFor();
  const withdrawn = (await fixture.readRoot()).moduleDraft.workflow;
  assert.equal(withdrawn.pendingId,null);
  assert.deepEqual(withdrawn.saved,saved);
  assert.deepEqual(withdrawn.cases.map(c => [c.id,c.status,c.content]),[[originalId,'withdrawn',saved.content]]);
  const caseId = await submit('Synthetic resubmission');
  assert.notEqual(caseId,originalId);

  const reviewer = await openActor(browser,fixture,'frank',writes);
  await reviewer.evaluate(() => { void ProcessDeliveryNavigation.approval('quality'); });
  const approve = reviewer.locator('[data-ab-module-action=approve][data-case-id="'+caseId+'"]');
  await approve.waitFor({state:'attached'});
  const closed = reviewer.locator('details:not([open])').filter({has:approve});
  while (await closed.count()) await closed.first().locator(':scope > summary').click();
  await approve.click();
  const reviewed = commandResponse(reviewer,'approve');
  await reviewer.locator('dialog[open] button[type=submit]').click();
  assert.equal((await reviewed).status(),200);
  await approve.waitFor({state:'detached'});
  const final = await fixture.readRoot();
  const flow = final.moduleDraft.workflow;
  assert.equal(flow.pendingId,null);
  assert.equal(flow.cases.length,2);
  assert.deepEqual(flow.cases[0],withdrawn.cases[0]);
  const approved = flow.cases[1];
  assert.deepEqual([approved.id,approved.status,approved.savedId,approved.result.actor.id,approved.content],
    [caseId,'approved',saved.id,'frank',saved.content]);
  const group = final.scopes[scope];
  assert.deepEqual(group.versions.find(v => v.id === group.activeVersionId).snapshot,saved.content.scopes[scope]);
  assert.deepEqual(writes,['begin-v1','save','submit','withdraw','submit','approve']);
});
