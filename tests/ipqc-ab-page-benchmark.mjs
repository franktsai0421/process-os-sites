// Run against separately built revisions with PROCESS_PROGRAM_COMMIT and PROCESS_TEST_BUILD_DIR.
// All requests, accounts and durable writes use a new in-memory Worker fixture per round.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {createAbPageBenchmarkFixture} from './ipqc-ab-page-benchmark-fixture.mjs';

const commit = process.env.PROCESS_PROGRAM_COMMIT;
const rounds = Number(process.env.IPQC_SPEED_ROUNDS || 5);
const changed = 'Synthetic changed inspection standard';
const pagePath = '/process/?system=quality&view=data&dataTab=quality-ipqc-ab';
const scopeKey = 'A:GROUP-1';
const report = {
  commit, rounds,
  conditions: {
    viewport:'1280x850', locale:'zh-TW', network:'loopback, Chromium external requests blocked',
    cache:'fresh context per actor and round; routing disables HTTP cache; return in same SPA',
    fixture:'A and B, two groups per line, eight active items and one prior version per group, four gauges',
    clock:'action to complete verified UI and finished request bodies; durable assertions outside clock',
    payload:'Playwright encoded response and request body bytes excluding headers',
  },
  samples:[], errors:[],
};
const output = process.env.IPQC_SPEED_OUTPUT;
const persist = () => { if (output) fs.writeFileSync(output, JSON.stringify(report, null, 2)); };
assert(Number.isInteger(rounds) && rounds > 0);
assert.match(commit || '', /^[0-9a-f]{40}$/);

async function openPage(browser, fixture, actor) {
  const context = await browser.newContext({viewport:{width:1280, height:850}, locale:'zh-TW'});
  await context.addCookies([{name:'process_demo', value:fixture.cookie(actor), url:fixture.url.origin}]);
  await context.addInitScript(() => localStorage.setItem('processUILanguage','zh'));
  // Browser routing disables HTTP caching in every run; warm entries keep the SPA and its JS heap.
  await context.route('**/*', route => new URL(route.request().url()).origin === fixture.url.origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.on('dialog', dialog => dialog.accept());
  page.on('pageerror', error => report.errors.push(error.name));
  page.on('console', message => { if (message.type() === 'error') report.errors.push('browser-console-error'); });
  const requests = [];
  page.on('request', request => requests.push(request));
  return {page, requests};
}

async function networkCounts(requests) {
  let requestBytes = 0, responseBytes = 0, apiRequests = 0, failures = 0;
  const paths = {};
  for (const request of requests) {
    const url = new URL(request.url());
    const response = await request.response();
    if (!response || await response.finished()) {
      failures++;
      continue;
    }
    if (url.pathname.startsWith('/api/')) {
      apiRequests++;
      const path = request.method() + ' ' + url.pathname;
      paths[path] = (paths[path] || 0) + 1;
    }
    if (response.status() >= 400) failures++;
    const sizes = await request.sizes();
    requestBytes += sizes.requestBodySize;
    responseBytes += sizes.responseBodySize;
  }
  return {requests:requests.length, apiRequests, requestBytes, responseBytes, failures, paths};
}

async function measure(round, actor, name, action, verify) {
  const first = actor.requests.length;
  const start = performance.now();
  try {
    await action();
    const uiElapsed = performance.now() - start;
    // More reads can start while an earlier response is being consumed. Include
    // every request started by this action up to the completed UI and body fence.
    let through = first;
    while (through < actor.requests.length) {
      const pending = actor.requests.slice(through);
      through += pending.length;
      await Promise.all(pending.map(async req => (await req.response())?.finished()));
    }
    const elapsed = performance.now() - start;
    const counts = await networkCounts(actor.requests.slice(first,through));
    if (verify) await verify();
    assert.equal(counts.failures, 0, name + ': HTTP failure');
    report.samples.push({round, name, ms:Math.round(elapsed), uiMs:Math.round(uiElapsed), ...counts});
    persist();
  } catch (error) {
    report.failure = {round, name, message: error.message.slice(0, 500)};
    persist();
    throw error;
  }
}

async function ready(page) {
  await page.locator('#ipqcab-line').waitFor();
  await page.waitForFunction(() =>
    document.documentElement.dataset.processNavigationStatus === 'ready' &&
    !document.querySelector('#ipqcab-loading,#ipqcab-retry,[data-ab-access-retry]') &&
    !sharedDraftAccountState().queued && IPQCABUI.navigation.canLeave());
  await page.waitForFunction(() => !Array.from(document.querySelectorAll('[data-ipqc-reference]'))
    .some(el => /載入中|Đang tải|引用讀取失敗|Không thể tải tham chiếu/.test(el.textContent)));
}

async function navigation(page, tab) {
  await page.evaluate(tab => { void ProcessDeliveryNavigation.navigate('data',tab); }, tab);
  await page.waitForFunction(tab => ProcessSync.destination?.dataTab === tab &&
    document.documentElement.dataset.processNavigationStatus === 'ready', tab);
}

async function confirmAction(page, action, caseId) {
  const button = action === 'approve' ? page.locator('[data-ab-module-action=approve][data-case-id="'+caseId+'"]')
    : page.locator('#ipqcab-'+action);
  await button.click();
  const dialog = page.locator('dialog[open]');
  if (action !== 'approve') await dialog.locator('textarea').fill('Synthetic ' + action);
  const verification = page.waitForResponse(response => {
    const req = response.request();
    return req.method() === 'POST' && new URL(req.url()).pathname === '/api/ipqc-ab/workflow' &&
      req.postDataJSON()?.command?.action === action;
  });
  await dialog.locator('button[type=submit]').click();
  const response = await verification;
  assert.equal(response.status(), 200, action + ' HTTP ' + response.status());
  assert.equal(await response.finished(), null);
  await dialog.waitFor({state:'detached'});
  if (action === 'approve') {
    await button.waitFor({state:'detached'});
    await page.locator('details[data-case-id="' + caseId + '"] > summary').filter({hasText:'生效'}).waitFor({state:'attached'});
  } else {
    await page.locator(action === 'submit' ? '#ipqcab-withdraw' : '#ipqcab-save:not([disabled])').waitFor();
    await ready(page);
  }
}

async function run(round, browser) {
  const fixture = await createAbPageBenchmarkFixture(commit);
  try {
    report.buildEntrySha256 ??= fixture.buildEntrySha256;
    assert.equal(fixture.buildEntrySha256, report.buildEntrySha256);
    const edit = await openPage(browser,fixture,'ab-bench-editor');
    const review = await openPage(browser,fixture,'frank');
    const {page} = edit;
    const original = await fixture.readRoot();
    const member = original.scopes[scopeKey];
    const before = member.versions.find(v => v.id === member.activeVersionId).snapshot;
    const row = before.items[0];
    const viewItem = '[data-ab-view-item="' + row.id + '"]';
    const editItem = '[data-ab-edit-item="' + row.id + '"]';
    const measureEdit = (name, fn, verify) => measure(round,edit,name,fn,verify);
    const firstPage = async () => {
      await ready(page);
      await page.locator(viewItem).waitFor();
      assert.equal(await page.locator('#ipqcab-group').inputValue(), 'GROUP-1');
      assert.equal(await page.locator('[data-ab-view-item]').count(), before.items.length);
    };
    await measureEdit('first-entry', async () => { await page.goto(fixture.url.origin+pagePath); await firstPage(); });
    await navigation(page,'quality-iqc');
    await measureEdit('return-entry', async () => { await navigation(page,'quality-ipqc-ab'); await firstPage(); });
    await measureEdit('group-list', async () => {
      await page.locator('#ipqcab-group').selectOption('GROUP-2');
      const next = original.scopes['A:GROUP-2'];
      const expected = next.versions.find(version => version.id === next.activeVersionId).snapshot;
      await page.locator('[data-ab-view-item="'+expected.items[0].id+'"]').waitFor();
      assert.equal(await page.locator('[data-ab-view-item]').count(),expected.items.length);
      await ready(page);
    });
    await page.locator('#ipqcab-group').selectOption('GROUP-1');
    await page.locator(viewItem).waitFor();
    await ready(page);
    await measureEdit('open-standard', async () => {
      await page.locator(viewItem).click();
      assert.equal(await page.locator('#ab-standard').inputValue(), row.standard);
      await ready(page);
    });
    await page.locator('[data-ab-close]').first().click();
    await page.locator('#ipqcab-begin').click();
    await page.locator(editItem).click();
    await ready(page);
    await measureEdit('equipment-list', async () => {
      await page.locator('#ab-select-equipment').click();
      await page.locator('#ab-equipment-search').waitFor();
      assert.equal(await page.locator('[data-ab-choose-equipment]').count(),4);
      await ready(page);
    });
    const equipmentId = 'equipment-3';
    await measureEdit('equipment-search', async () => {
      await page.locator('#ab-equipment-search').fill('GAUGE-03');
      const visible = page.locator('[data-ab-choose-equipment]:visible');
      assert.equal(await visible.count(),1);
      assert.equal(await visible.getAttribute('data-ab-choose-equipment'),equipmentId);
    });
    await page.locator('[data-ab-close]').first().click();
    await page.locator('#ab-standard').fill(changed);
    await page.locator('#ab-apply').click();
    await ready(page);
    let snapshot, firstCase, secondCase;
    await measureEdit('changed-save', async () => {
      await page.locator('#ipqcab-save').click();
      await page.locator('[data-vd-saver]').filter({hasText:'Synthetic'}).waitFor();
      await ready(page);
    }, async () => {
      const state = await fixture.readRoot(), saved = state.moduleDraft.workflow.saved;
      assert.equal(saved.actor.id, 'ab-bench-editor');
      snapshot = saved.content;
      assert.deepEqual(snapshot.scopes[scopeKey],{...before,
        items:before.items.map(item => item.id === row.id ? {...item,standard:changed} : item)});
      assert.equal((await page.locator('[data-vd-saver]').innerText()).includes(saved.actor.name),true);
    });
    await measureEdit('reopen-same-draft', async () => {
      await page.reload();
      await ready(page);
      await page.locator(viewItem).click();
      assert.equal(await page.locator('#ab-standard').inputValue(),changed);
      await ready(page);
    });
    await page.locator('[data-ab-close]').first().click();
    await ready(page);
    const pending = async prior => {
      const {moduleDraft:{workflow}} = await fixture.readRoot();
      assert(workflow.pendingId && workflow.pendingId !== prior);
      const cases = workflow.cases.filter(c => c.status === 'pending');
      assert.equal(cases.length,1);
      assert.equal(cases[0].id,workflow.pendingId);
      assert.deepEqual(cases[0].content,snapshot);
      assert.equal(cases[0].actor.id,'ab-bench-editor');
      assert.equal(await page.locator('#ipqcab-submit:not([disabled]),#ipqcab-save:not([disabled])').count(),0);
      return workflow.pendingId;
    };
    await measureEdit('submit', () => confirmAction(page,'submit'), async () => {firstCase = await pending(null);});
    await measureEdit('withdraw', () => confirmAction(page,'withdraw'), async () => {
      const {moduleDraft:{workflow}} = await fixture.readRoot();
      assert.equal(workflow.pendingId,null);
      assert.equal(workflow.cases.find(c => c.id === firstCase).status,'withdrawn');
      assert.deepEqual(workflow.saved.content,snapshot);
    });
    await measureEdit('resubmit', () => confirmAction(page,'submit'), async () => {secondCase = await pending(firstCase);});
    await review.page.goto(fixture.url.origin+pagePath);
    await ready(review.page);
    await measure(round,review,'review-arrival',async () => {
      await review.page.evaluate(() => {void ProcessDeliveryNavigation.approval('quality');});
      const button = review.page.locator('[data-ab-module-action=approve][data-case-id="'+secondCase+'"]');
      await button.waitFor({state:'attached'});
      const closed = review.page.locator('details:not([open])').filter({has:button});
      while (await closed.count()) await closed.first().locator(':scope > summary').click();
      await button.waitFor();
      const details = review.page.locator('details[data-case-id="' + secondCase + '"]');
      assert((await details.textContent()).includes(changed));
    });
    await measure(round,review,'independent-approval',() => confirmAction(review.page,'approve',secondCase),async () => {
      const final = await fixture.readRoot();
      const {workflow} = final.moduleDraft;
      assert.equal(workflow.pendingId,null);
      assert.deepEqual(workflow.cases.map(c => c.status),['withdrawn','approved']);
      assert.equal(workflow.cases[1].result.actor.id,'frank');
      assert.deepEqual(workflow.cases[1].content,snapshot);
      assert.deepEqual(final.scopes[scopeKey].versions.find(v => v.id === final.scopes[scopeKey].activeVersionId).snapshot,snapshot.scopes[scopeKey]);
    });
    assert.deepEqual(report.errors,[]);
    await edit.page.context().close();
    await review.page.context().close();
  } finally {
    await fixture.close();
  }
}

const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true});
report.chromium = browser.version();
try {
  for (let round=1; round<=rounds; round++) await run(round,browser);
  report.status = 'PASS';
  persist();
  console.log(JSON.stringify({status:report.status, rounds, samples:report.samples.length}));
} finally {
  await browser.close();
}
