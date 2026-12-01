import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { createABCFixture } from './ab-c-native-fixture.mjs';
import { accessKeys } from '../public/process/access-policy.mjs';
const programCommit = process.env.PROCESS_PROGRAM_COMMIT;
async function setup(t, itemFields = {}, large = false) {
  const roles = {
    viewer: ['view'],
    editor: ['view', 'edit'],
    submitter: ['view', 'submit'],
    'no-view': ['edit', 'submit'],
  };
  const f = await createABCFixture({
    programCommit,
    products: 4,
    decorate(values, load) {
      if (large) {
        const master = JSON.parse(values.masterDataControl);
        const ab = load('lib/ipqc-ab.ts').emptyAbControl();
        for (let g = 0; g < 8; g++) {
          const group = 'Synthetic-' + g,
            id = 'approved-' + g;
          master.active.AB.categoryGroups.push({
            line: 'A',
            name: group,
            defaultStages: ['A-A'],
          });
          const error = {
            line: 'A',
            group,
            id: 'error-' + g,
            code: 'E' + g,
            name: group,
            stageCode: 'A-A',
            sourceRows: [],
            deleted: false,
          };
          const versions = Array.from({ length: 3 }, (_, v) => ({
            id: v === 2 ? id : 'past-' + g + '-' + v,
            number: v + 1,
            status: v === 2 ? 'approved' : 'superseded',
            revision: 1,
            baseVersionId: null,
            creatorId: 'frank',
            creatorName: 'Synthetic owner',
            createdAt: '2025-01-01',
            updatedAt: '2025-01-01',
            history: [],
            snapshot: {
              errors: [error],
              items: Array.from({ length: 24 }, (_, n) => ({
                id: 'old-item-' + g + '-' + n,
                code: 'E' + g + '-' + n,
                errorId: error.id,
                standard:
                  'Synthetic inspection ' + v + ' ' + n + ' ' + 'x'.repeat(320),
                methodText: 'Visual',
                rules: [],
                productCodes: [],
                sourceRows: [],
                sourceTool: '',
                sourceMethod: '',
                sourceFrequency: '',
                reason: '',
                inspectionMode: 'visual',
                equipmentId: '',
                equipmentSnapshot: null,
                standardPhotos: [],
                methodPhotos: [],
                isEnabled: true,
                deleted: false,
              })),
            },
          }));
          ab.scopes['A:' + group] = {
            line: 'A',
            group,
            activeVersionId: id,
            versions,
          };
        }
        values.masterDataControl = JSON.stringify(master);
        values.ipqcABMasterControl = JSON.stringify(ab);
      }
      const users = JSON.parse(values.platformUsers);
      for (const [id, rights] of Object.entries(roles))
        users.push({
          id: 'compiled-' + id,
          name: 'Synthetic ' + id,
          role: 'staff',
          enabled: true,
          authMode: 'platform',
          authEpoch: 1,
          inheritRole: false,
          accessOverrides: Object.fromEntries(
            accessKeys.map((k) => [
              k,
              rights.some((r) => k === 'ipqc-ab.' + r),
            ]),
          ),
        });
      values.platformUsers = JSON.stringify(users);
    },
  });
  const b = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
    headless: true,
  });
  t.after(async () => {
    await b.close();
    await f.close();
  });
  const contexts = [];
  const open = async (who = 'frank', width = 1280, lang = 'zh') => {
    const c = await b.newContext({ viewport: { width, height: 850 } });
    contexts.push(c);
    await c.addCookies([
      { name: 'process_demo', value: f.cookie(who), url: f.url.origin },
    ]);
    await c.addInitScript(
      (lang) => localStorage.setItem('processUILanguage', lang),
      lang,
    );
    const page = await c.newPage();
    page.setDefaultTimeout(10000);
    page.on('dialog', (d) => d.accept());
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === f.url.origin
        ? r.continue()
        : r.abort(),
    );
    return {
      page,
      c,
      actorId: who,
      errors,
      go: async () => {
        await page.goto(
          f.url.origin +
            '/process/?system=quality&view=data&dataTab=quality-ipqc-ab',
        );
      },
    };
  };
  const state = async () => {
    const row = await f.db
        .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
        .first(),
      bucket = await f.mf.getR2Bucket('STATE_ARCHIVE'),
      decoded = await f
        .load('lib/state-records.ts')
        .decodeRecordValues(bucket, JSON.parse(row.values));
    return {
      row,
      root: JSON.parse(decoded.values.ipqcABMasterControl || '{}'),
    };
  };
  const admin = await open();
  let seq = 0;
  const call = async (actor, method, query, body) => {
    const response = await actor.c.request.fetch(
      f.url.origin + '/api/ipqc-ab/workflow?caseMetadata=1&' + query,
      {
        method,
        headers: {
          Origin: f.url.origin,
          'X-Process-Expected-Actor': actor.actorId,
        },
        ...(body ? { data: body } : {}),
      },
    );
    const result = f
      .load('lib/workflow-wire.ts')
      .expandWorkflowPayload(await response.json());
    return { status: response.status(), body: result };
  };
  const cmd = async (actor, action, detail = {}, query = 'module=1') => {
    const read = await call(admin, 'GET', query),
      flow = read.body.control.workflow;
    return call(actor, 'POST', query, {
      command: {
        operationId: randomUUID(),
        clientId: 'compiled-gap-' + ++seq,
        sequence: seq,
        action,
        generation: flow.generation,
        expectedRevision: flow.revision,
        ...detail,
        input: { stateRevision: read.body.revision, ...detail.input },
      },
    });
  };
  assert.equal(
    (await call(admin, 'POST', 'scope=A%3AGROUP-1', { action: 'begin' }))
      .status,
    200,
  );
  assert.equal(
    (
      await cmd(
        admin,
        'apply',
        {
          moduleAction: 'create-error',
          input: {
            stageCode: 'A-A',
            code: 'SYN',
            name: 'Synthetic restricted error',
          },
        },
        'scope=A%3AGROUP-1',
      )
    ).status,
    200,
  );
  const group = (await call(admin, 'GET', 'scope=A%3AGROUP-1')).body.control;
  assert.equal(
    (
      await cmd(
        admin,
        'apply',
        {
          moduleAction: 'create-item',
          input: {
            errorId: group.workflow.working.errors[0].id,
            item: {
              standard: 'Synthetic restricted standard',
              methodText: 'Visual',
              productCodes: ['A001'],
              ...itemFields,
            },
          },
        },
        'scope=A%3AGROUP-1',
      )
    ).status,
    200,
  );
  assert.equal(
    (await call(admin, 'POST', 'module=1', { action: 'begin' })).status,
    200,
  );
  assert.equal((await cmd(admin, 'save')).status, 200);
  return { f, b, open, state, admin, call, cmd };
}
const idle = (page) =>
  page.waitForFunction(
    () =>
      !sharedDraftAccountState().queued &&
      IPQCABUI.navigation.canLeave() &&
      !document.querySelector('#ipqcab-save')?.disabled,
  );
const markers = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.entries(sessionStorage).filter(([k]) =>
        k.startsWith('shared-draft'),
      ),
    ),
  );
void test(
  'compiled restricted role UI and backend Save/create/delete/Submit/view separation',
  { timeout: 60000 },
  async (t) => {
    const s = await setup(t),
      results = [];
    const negative = async (actor, detail) => {
      const before = (await s.state()).row;
      const reply = await s.cmd(actor, 'save', detail);
      assert.equal(reply.status, 403, JSON.stringify(reply.body));
      assert.deepEqual((await s.state()).row, before);
    };
    const view = await s.open('compiled-viewer');
    await view.go();
    await view.page.locator('#ipqcab-line').waitFor({ timeout: 30000 });
    assert.equal(
      await view.page
        .locator(
          '#ipqcab-save,#ipqcab-begin,#ipqcab-submit,[data-ab-edit-item],[data-ab-delete-item]',
        )
        .count(),
      0,
    );
    let root = (await s.state()).root,
      g = root.scopes['A:GROUP-1'],
      row = g.workflow.working.items[0];
    const editDetail = () => ({
      moduleAction: 'save-local-v1',
      input: {
        scopes: [
          {
            scope: 'A:GROUP-1',
            generation: g.workflow.generation,
            baseId: g.activeVersionId,
            changes: [
              {
                patches: [
                  {
                    op: 'set',
                    path: ['items', { id: row.id }, 'standard'],
                    value: 'Denied edit',
                  },
                ],
                guards: [
                  {
                    path: ['items', { id: row.id }, 'standard'],
                    value: row.standard,
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    await negative(view, editDetail());
    let before = (await s.state()).row;
    assert.equal(
      (
        await s.cmd(view, 'submit', {
          savedId: root.moduleDraft.workflow.saved.id,
          reason: 'Denied',
        })
      ).status,
      403,
    );
    assert.deepEqual((await s.state()).row, before);
    results.push(
      'PASS viewer: UI read-only, direct Save/Submit forbidden without state writes',
    );
    const rawEditor = JSON.parse(s.f.values.platformUsers).find(
      (user) => user.id === 'compiled-editor',
    );
    assert.equal(rawEditor.accessOverrides['ipqc-ab.view'], true);
    assert.equal(rawEditor.accessOverrides['ipqc-ab.edit'], true);
    for (const action of ['save', 'submit', 'create', 'delete'])
      assert.equal(rawEditor.accessOverrides['ipqc-ab.' + action], false);
    const edit = await s.open('compiled-editor');
    const effective = await s.call(edit, 'GET', 'module=1&permissions=1');
    assert.equal(effective.status, 200);
    for (const action of ['view', 'edit', 'save'])
      assert.equal(effective.body.permissions[action], true);
    for (const action of ['submit', 'create', 'delete'])
      assert.equal(effective.body.permissions[action], false);
    await edit.go();
    await edit.page.locator('#ipqcab-line').waitFor({ timeout: 30000 });
    assert.equal(
      await edit.page
        .locator(
          '#ipqcab-submit:not([disabled]),#ipqcab-add-error:not([disabled]),#ipqcab-add-item:not([disabled]),[data-ab-delete-item]:not([disabled])',
        )
        .count(),
      0,
    );
    await edit.page.locator('[data-ab-edit-item]').first().click();
    await edit.page.locator('#ab-standard').fill('Edit-only compiled saved');
    await edit.page.locator('#ab-apply').click();
    await edit.page.locator('#ipqcab-save').click();
    await idle(edit.page);
    root = (await s.state()).root;
    g = root.scopes['A:GROUP-1'];
    row = g.workflow.working.items[0];
    assert.equal(
      root.moduleDraft.workflow.saved.content.scopes['A:GROUP-1'].items[0]
        .standard,
      'Edit-only compiled saved',
    );
    for (const change of [
      {
        moduleAction: 'create-error',
        localId: 'local-denied-create123',
        input: { stageCode: 'A-A', name: 'Denied' },
      },
      {
        moduleAction: 'delete-item',
        input: { id: row.id },
        guards: [{ path: ['items', { id: row.id }], value: row }],
      },
    ])
      await negative(edit, {
        moduleAction: 'save-local-v1',
        input: {
          scopes: [
            {
              scope: 'A:GROUP-1',
              generation: g.workflow.generation,
              baseId: g.activeVersionId,
              changes: [change],
            },
          ],
        },
      });
    before = (await s.state()).row;
    assert.equal(
      (
        await s.cmd(edit, 'submit', {
          savedId: root.moduleDraft.workflow.saved.id,
          reason: 'Denied',
        })
      ).status,
      403,
    );
    assert.deepEqual((await s.state()).row, before);
    results.push(
      'PASS raw edit=true/save=false produces effective Save=true and successful UI Save; Submit/create/delete remain false and forbidden',
    );
    const submit = await s.open('compiled-submitter');
    await submit.go();
    await submit.page.locator('#ipqcab-line').waitFor({ timeout: 30000 });
    assert.equal(
      await submit.page
        .locator('#ipqcab-save,#ipqcab-begin,[data-ab-edit-item]')
        .count(),
      0,
    );
    await negative(submit, editDetail());
    await submit.page.locator('#ipqcab-submit').click();
    await submit.page
      .locator('dialog[open] textarea')
      .fill('Submit-only compiled review');
    await submit.page.locator('dialog[open] button[type=submit]').click();
    await idle(submit.page);
    root = (await s.state()).root;
    assert(root.moduleDraft.workflow.pendingId);
    assert.equal(
      root.moduleDraft.workflow.cases.at(-1).actor.id,
      'compiled-submitter',
    );
    assert.equal(await submit.page.locator('#ipqcab-withdraw').count(), 0);
    before = (await s.state()).row;
    for (const action of ['withdraw', 'approve'])
      assert.equal(
        (
          await s.cmd(submit, action, {
            caseId: root.moduleDraft.workflow.pendingId,
            reason: 'Denied',
            selfReviewConfirmed: true,
          })
        ).status,
        403,
      );
    assert.deepEqual((await s.state()).row, before);
    results.push(
      'PASS submit-only: cannot edit/Save, can submit fixed saved snapshot, no Withdraw grant',
    );
    const hidden = await s.open('compiled-no-view');
    await hidden.go();
    const denied = await s.call(hidden, 'GET', 'module=1');
    assert.equal(denied.status, 403);
    await negative(hidden, editDetail());
    const deniedEntry = await hidden.page.locator('body').innerText();
    assert.match(deniedEntry, /載入失敗/);
    t.diagnostic(
      JSON.stringify({
        noViewEntryText: deniedEntry.slice(0, 1000),
        bootAttribute: await hidden.page
          .locator('html')
          .getAttribute('data-process-boot'),
      }),
    );
    assert.equal(await hidden.page.locator('#ipqcab-line').count(), 0);
    assert(
      !(await hidden.page.locator('body').innerText()).includes(
        'Edit-only compiled saved',
      ),
    );
    results.push(
      'PASS no-view backend 403 and no private data displayed; normal shell readiness NOT_VERIFIED',
    );
    for (const actor of [view, edit, submit, hidden])
      assert.deepEqual(actor.errors, []);
    t.diagnostic(
      JSON.stringify({
        programCommit,
        buildEntrySha256: s.f.buildEntrySha256,
        results,
      }),
    );
  },
);
for(const inFlight of [false,true])for(const reloadBeforeRecovery of [false,true])void test(
  `compiled narrow 390 vi original Save survives silent departure inFlight=${inFlight} reload=${reloadBeforeRecovery}, 404 and GET-only recovery`,
  { timeout: 60000 },
  async (t) => {
    const s = await setup(t),
      a = await s.open('frank', 390, 'vi'),
      page = a.page,
      posts = [];
    page.on('request', (r) => {
      if (
        r.method() === 'POST' &&
        new URL(r.url()).pathname === '/api/ipqc-ab/workflow'
      )
        posts.push(JSON.parse(r.postData()));
    });
    await a.go();
    await page.locator('#ipqcab-line').waitFor({ timeout: 30000 });
    await page.locator('[data-ab-edit-item]').first().click();
    await page.locator('#ab-standard').fill('Narrow committed ACK loss');
    await page.locator('#ab-apply').click();
    let loss = false, releaseLoss, enterLoss;
    const lossEntered=new Promise(resolve=>{enterLoss=resolve;}),lossGate=new Promise(resolve=>{releaseLoss=resolve;});
    t.after(()=>releaseLoss());
    let down = true;
    await page.route('**/api/ipqc-ab/workflow?*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (down && url.searchParams.has('operationId'))
        return route.fulfill({
          status: 404,
          json: { error: 'OPERATION_NOT_FOUND' },
        });
      if (
        !loss &&
        req.method() === 'POST' &&
        JSON.parse(req.postData() || '{}').command?.action === 'save'
      ) {
        loss = true;
        await route.fetch();enterLoss();if(inFlight)await lossGate;
        return route.abort('failed');
      }
      return route.continue();
    });
    await page.locator('#ipqcab-save').click();
    if(inFlight)await lossEntered;else await idle(page);
    assert(loss);
    assert.equal(await page.evaluate(()=>sharedDraftAccountState().queued>0),inFlight);
    assert.equal(posts.length, 1);
    const original = posts[0].command.operationId,
      keys = await markers(page);
    assert(Object.keys(keys).length);
    assert(await page.evaluate(() => sharedDraftAccountState().unknown));
    const saved = (await s.state()).root.moduleDraft.workflow.saved.id;
    await page.evaluate(() => {
      void ProcessDeliveryNavigation.navigate('dashboard');
    });
    await page.waitForFunction(() => state.view === 'dashboard');
    assert.equal(
      await page.locator('#process-navigation-departure').count(),
      0,
    );
    assert.deepEqual(await markers(page), keys);releaseLoss();await idle(page);
    assert.deepEqual(await markers(page),keys,'late interrupted response retains original identity and cannot mutate destination');
    assert.equal(await page.evaluate(()=>state.view),'dashboard');
    await page.evaluate(() => {
      void ProcessDeliveryNavigation.navigate('data', 'quality-ipqc-ab');
    });
    await page.locator('[data-ab-local-query]').waitFor();
    if(reloadBeforeRecovery){await page.reload();
    await page.locator('[data-ab-local-query]').waitFor({ timeout: 30000 });}
    assert.deepEqual(await markers(page), keys);
    assert.match(
      await page.locator('[data-ab-local-unknown]').innerText(),
      /Chưa xác nhận/,
    );
    await page.locator('[data-ab-local-query]').click();
    await page.waitForFunction(
      () => !document.querySelector('[data-ab-local-query]')?.disabled,
    );
    assert(await page.evaluate(() => sharedDraftAccountState().unknown));
    assert.deepEqual(await markers(page), keys);
    assert.equal(posts.length, 1);
    down = false;
    const lookup = page.waitForRequest(
      (r) => new URL(r.url()).searchParams.get('operationId') === original,
    );
    await page.locator('[data-ab-local-query]').click();
    assert.equal((await lookup).method(), 'GET');
    await page.waitForFunction(
      () =>
        !sharedDraftAccountState().unknown && IPQCABUI.navigation.canLeave(),
    );
    assert.equal(posts.length, 1);
    const root = (await s.state()).root;
    assert.equal(root.moduleDraft.workflow.saved.id, saved);
    assert.equal(
      root.moduleDraft.workflow.saved.content.scopes['A:GROUP-1'].items[0]
        .standard,
      'Narrow committed ACK loss',
    );
    assert.deepEqual(a.errors, []);
    t.diagnostic(
      JSON.stringify({
        programCommit,
        buildEntrySha256: s.f.buildEntrySha256,
        width: 390,
        lang: 'vi',
        savePOSTs: 1,
        originalReceipt: original,
        status: 'PASS',
        realCompiledWorker: true,
        receipt404FaultInjected: true,
      }),
    );
  },
);

void test('whole-module Submit identifies the invalid item in another group without writing', async (t) => {
  const s = await setup(t, {
    rules: [
      { id: 'synthetic-rule', cadence: 'batch', kind: 'fixed', value: '0' },
    ],
  });
  for (const [who, width, lang] of [
    ['frank', 1280, 'zh'],
    ['compiled-submitter', 390, 'vi'],
  ]) {
    const { page, go } = await s.open(who, width, lang);
    await go();
    await page.locator('#ipqcab-group').selectOption('GROUP-2');
    const before = await s.state();
    const posts = [];
    page.on('request', (r) => {
      if (
        r.method() === 'POST' &&
        new URL(r.url()).pathname.startsWith('/api/ipqc-ab')
      )
        posts.push(r);
    });
    await page.locator('#ipqcab-submit').click();
    const dialog = page.locator('dialog[open]');
    await dialog.locator('textarea').fill('Synthetic module submission');
    const response = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().includes('module=1'),
    );
    await dialog.locator('button[type=submit]').click();
    const failed = await response;
    assert.equal(failed.status(), 422);
    const body = await failed.json(),
      issue = body.details.issues.find((i) => i.code === 'FREQUENCY_INVALID');
    assert.equal(body.error, 'VALIDATION_FAILED');
    const saved = before.root.moduleDraft.workflow.saved;
    const item = saved.content.scopes['A:GROUP-1'].items[0];
    assert.deepEqual(issue.path, [
      'scopes',
      'A:GROUP-1',
      'items',
      { id: item.id },
      'rules',
    ]);
    const panel = page
      .locator('.vd-errors [data-shared-issue-kind=error] article')
      .filter({ hasText: item.code });
    await panel.waitFor({ state: 'attached', timeout: 4000 });
    assert((await panel.textContent()).includes('A:GROUP-1'));
    assert(
      (await panel.textContent()).includes(
        lang === 'zh' ? '阻擋送審' : 'Chặn gửi duyệt',
      ),
    );
    const missing = page
      .locator('.vd-missing [data-shared-issue-kind=missing] article')
      .first();
    assert(
      (await missing.textContent()).includes(
        lang === 'zh' ? '不阻擋送審' : 'Không chặn gửi duyệt',
      ),
    );
    if (who === 'frank') {
      const details = page.locator('.vd-errors [data-shared-issue-kind=error]');
      if ((await details.getAttribute('open')) === null)
        await details.locator(':scope > summary').click();
      await panel.locator('[data-shared-issue-locate]').click();
      await page.locator('#ab-standard').waitFor();
      assert.equal(
        await page.locator('#ab-standard').inputValue(),
        item.standard,
      );
      assert.equal(await page.locator('#ipqcab-group').inputValue(), 'GROUP-1');
      await page.locator('[data-ab-close]').first().click();
    } else assert.equal(await panel.locator('button').count(), 0);
    const after = await s.state();
    assert.equal(after.row.revision, before.row.revision);
    assert.deepEqual(after.root, before.root);
    assert.equal(after.root.moduleDraft.workflow.pendingId, null);
    assert.equal(posts.length, 1);
  }
});

void test('whole-module review reports a product link invalidated after submission without changing the pending case', async (t) => {
  const s = await setup(t);
  const saved = (await s.state()).root.moduleDraft.workflow.saved;
  const submit = await s.cmd(s.admin, 'submit', {
    savedId: saved.id,
    reason: 'Isolated approval validation',
  });
  assert.equal(submit.status, 200, JSON.stringify(submit.body));
  const pending = await s.state();
  const bucket = await s.f.mf.getR2Bucket('STATE_ARCHIVE');
  const storage = s.f.load('lib/state-records.ts');
  const decoded = await storage.decodeRecordValues(
    bucket,
    JSON.parse(pending.row.values),
  );
  const master = JSON.parse(decoded.values.masterDataControl);
  master.active.AB.products.find((p) => p.code === 'A001').stages = ['A-C'];
  const envelope = await storage.encodeRecordValues(bucket, {
    ...decoded.values,
    masterDataControl: JSON.stringify(master),
  });
  const updated = await s.f.db
    .prepare(
      'UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?',
    )
    .bind(envelope, pending.row.revision)
    .run();
  assert.equal(updated.meta.changes, 1);
  const before = await s.state();
  const { page } = s.admin;
  await s.admin.go();
  await page.locator('#ipqcab-line').waitFor();
  await page.evaluate(() => {
    void ProcessDeliveryNavigation.approval('quality');
  });
  const approve = page.locator('[data-ab-module-action=approve]').first();
  await approve.waitFor({ state: 'attached' });
  const closed = page.locator('details:not([open])').filter({ has: approve });
  while (await closed.count())
    await closed.first().locator(':scope > summary').click();
  await approve.click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('input[type=checkbox]').check();
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().includes('module=1'),
  );
  await dialog.locator('button[type=submit]').click();
  const denied = await response;
  assert.equal(denied.status(), 422, await denied.text());
  const item = saved.content.scopes['A:GROUP-1'].items[0];
  const reported = page
    .locator('.ipqcab-review [data-shared-issue-kind=error] article')
    .filter({ hasText: item.code });
  await reported.waitFor({ state: 'attached' });
  assert((await reported.innerText()).includes('A:GROUP-1'));
  assert((await reported.innerText()).includes('A001'));
  assert.equal(await reported.locator('button').count(), 0);
  const after = await s.state();
  assert.equal(after.row.revision, before.row.revision);
  assert.deepEqual(after.root, before.root);
});

void test('two signed-in editors save and reopen the whole-module snapshot; unchanged Save preserves the previous author', async (t) => {
  const s = await setup(t, {}, true),
    first = s.admin,
    second = await s.open('compiled-editor', 390, 'vi');
  const waitLoaded = async (actor) => {
    await actor.go();
    await actor.page.locator('#ipqcab-save:not([disabled])').waitFor();
  };
  async function measure(page, label, run) {
    const reads = [],
      sizes = [],
      classify = (r) => {
        const url = new URL(r.url());
        return (
          r.request().method() +
          ' ' +
          (url.pathname === '/api/ipqc-ab'
            ? 'main'
            : url.searchParams.has('permissions')
              ? 'permission'
              : url.searchParams.has('actionBasis')
                ? 'basis'
                : 'workflow')
        );
      };
    const observed = (r) => {
      if (new URL(r.url()).pathname.startsWith('/api/ipqc-ab')) {
        reads.push(classify(r));
        sizes.push(r.body().then((b) => b.length));
      }
    };
    page.on('response', observed);
    const start = performance.now();
    try {
      await run();
    } finally {
      page.off('response', observed);
    }
    console.info(
      '[ab-action]',
      JSON.stringify({
        label,
        ms: Math.round(performance.now() - start),
        reads,
        bytes: (await Promise.all(sizes)).reduce((a, b) => a + b, 0),
      }),
    );
  }
  async function save(actor, label, edit) {
    const page = actor.page;
    if (edit) {
      await page.locator('[data-ab-edit-item]').first().click();
      await page.locator('#ab-standard').fill(edit);
      await page.locator('#ab-apply').click();
    }
    await measure(page, label, async () => {
      const pending = page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' &&
          r.request().postDataJSON()?.command?.action === 'save',
      );
      await page.locator('#ipqcab-save').click();
      const response = await pending;
      assert.equal(response.status(), 200, await response.text());
      const result = await response.json();
      assert.equal(result.receipt.unchanged, !edit);
      await page.waitForFunction(
        () =>
          !sharedDraftAccountState().queued &&
          document.querySelector('#ipqcab-save') &&
          !document.querySelector('#ipqcab-save').disabled &&
          Array.from(document.querySelectorAll('.ipqcab-message')).some((n) =>
            n.textContent.trim(),
          ),
      );
    });
    return (await s.state()).root.moduleDraft.workflow.saved;
  }
  await waitLoaded(first);
  const previous = await save(first, 'editor-one', 'Valid first edit');
  assert.equal(previous.actor.id, 'frank');
  await waitLoaded(second);
  const noop = await save(second, 'unchanged', null);
  assert.deepEqual(noop, previous);
  const currentAction = (await s.state()).root.moduleDraft.lastSaveAction;
  assert.deepEqual(currentAction.actor, {id:'compiled-editor', name:'Synthetic editor'});
  assert.equal(currentAction.savedId, previous.id);
  assert.equal(currentAction.unchanged, true);
  assert(Date.parse(currentAction.at) >= Date.parse(previous.at));
  assert.match(await second.page.locator('[data-ab-last-save]').innerText(), /Synthetic editor.*nội dung không đổi/);
  assert(
    (await second.page.locator('[data-vd-saver]').innerText()).includes(
      previous.actor.name,
    ),
  );
  assert(
    (await second.page.locator('.ipqcab-message').first().innerText()).includes(
      'Nội dung không đổi',
    ),
  );
  assert(
    (await second.page.locator('.ipqcab-message').first().innerText()).includes(
      'compiled-editor',
    ),
  );
  const reopened = await s.open('compiled-viewer');
  await reopened.go();
  assert.match(await reopened.page.locator('[data-ab-last-save]').innerText(), /Synthetic editor.*內容無變更/);
  assert((await reopened.page.locator('[data-vd-saver]').innerText()).includes(previous.actor.name));
  const forbidden = await s.cmd(reopened, 'save');
  assert.equal(forbidden.status,403);
  assert.deepEqual((await s.state()).root.moduleDraft.lastSaveAction,currentAction);
  const next = await save(second, 'editor-two', 'Valid second edit');
  assert.equal(next.actor.id, 'compiled-editor');
  assert.notEqual(next.id, previous.id);
  const nextAction = (await s.state()).root.moduleDraft.lastSaveAction;
  assert.equal(nextAction.savedId,next.id);
  assert.equal(nextAction.unchanged,false);
  assert.equal(nextAction.actor.id,next.actor.id);
  assert.equal(nextAction.at,next.at);
  assert(Date.parse(next.at) > Date.parse(previous.at));
  assert.equal(
    next.content.scopes['A:GROUP-1'].items[0].standard,
    'Valid second edit',
  );
  assert.deepEqual(
    Object.entries(next.content.scopes).filter(([k]) => k !== 'A:GROUP-1'),
    Object.entries(previous.content.scopes).filter(([k]) => k !== 'A:GROUP-1'),
  );
  await waitLoaded(first);
  assert(
    (await first.page.locator('[data-vd-saver]').innerText()).includes(
      next.actor.name,
    ),
  );
  await measure(first.page, 'submit', async () => {
    await first.page.locator('#ipqcab-submit').click();
    await first.page
      .locator('dialog[open] textarea')
      .fill('Synthetic two-editor submission');
    await first.page.locator('dialog[open] button[type=submit]').click();
    await first.page.waitForFunction(
      () =>
        !sharedDraftAccountState().queued &&
        !!document.querySelector('#ipqcab-withdraw'),
    );
  });
  const fresh = (await s.state()).root.moduleDraft.workflow;
  assert.deepEqual(fresh.saved, next);
  assert.deepEqual(
    fresh.cases.find((c) => c.id === fresh.pendingId).content,
    next.content,
  );
});

void test('action preparation rereads a newer saved revision, rejects drift after confirmation and respects lost view access', async (t) => {
  const s = await setup(t),
    actor = s.admin,
    { page } = actor;
  await actor.go();
  await page.locator('#ipqcab-submit').waitFor();
  const first = (await s.state()).root.moduleDraft.workflow.saved;
  const metadata = await s.call(actor, 'GET', 'module=1&actionBasis=1');
  assert.equal(metadata.status, 200);
  assert.equal(metadata.body.abActionBasis, true);
  const basisFlow = metadata.body.control.workflow;
  assert.deepEqual(Object.keys(basisFlow).sort(), [
    'generation',
    'pendingId',
    'revision',
    'saved',
    'scope',
  ]);
  assert.deepEqual(basisFlow.saved, { id: first.id });
  const peer = s.cmd;
  const change = async (value) => {
    const path = [
      'items',
      { id: first.content.scopes['A:GROUP-1'].items[0].id },
      'standard',
    ];
    const current = (await s.call(actor, 'GET', 'scope=A%3AGROUP-1')).body
      .control.workflow.working.items[0].standard;
    const edit = await peer(
      actor,
      'apply',
      {
        patches: [{ op: 'set', path, value }],
        guards: [{ path, value: current }],
      },
      'scope=A%3AGROUP-1',
    );
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    const save = await peer(actor, 'save');
    assert.equal(save.status, 200, JSON.stringify(save.body));
    return (await s.state()).root.moduleDraft.workflow.saved;
  };
  const second = await change(
    'Synthetic peer changed this after the page opened',
  );
  const full = page.waitForResponse(
    (r) =>
      r.request().method() === 'GET' &&
      r.url().includes('module=1') &&
      !/[?&](actionBasis|permissions)=/.test(r.url()),
  );
  await page.locator('#ipqcab-submit').click();
  assert.equal((await full).status(), 200);
  await page
    .locator('dialog[open] textarea')
    .fill('Confirm the current saved record');
  const newer = await change(
    'Synthetic peer changed the draft again during confirmation',
  );
  const rejected = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      r.request().postDataJSON()?.command?.action === 'submit',
  );
  await page.locator('dialog[open] button[type=submit]').click();
  const response = await rejected;
  assert.equal(response.request().postDataJSON().command.savedId, second.id);
  assert.equal(response.status(), 409);
  const final = (await s.state()).root.moduleDraft.workflow;
  assert.equal(final.pendingId, null);
  assert.deepEqual(final.saved, newer);
  const forbidden = await s.open('compiled-no-view');
  const basis = await s.call(forbidden, 'GET', 'module=1&actionBasis=1');
  assert.equal(basis.status, 403);
  assert.equal(basis.body.control, undefined);
});

void test('custom frequency correction keeps the original sampling text through Save, Submit and independent review', async (t) => {
  const rule = {id:'synthetic-custom',cadence:'batch',kind:'custom',name:'',value:'Đọc hướng dẫn / 必核條件（依條件取樣）'};
  const s = await setup(t,{rules:[rule]});
  const initial = (await s.state()).root.moduleDraft.workflow.saved;
  const editor = await s.open('compiled-editor',390,'vi');
  const submitter = await s.open('compiled-submitter');
  const post = (page, action) => page.waitForResponse(r => r.request().method()==='POST' &&
    new URL(r.url()).searchParams.get('module')==='1' && r.request().postDataJSON()?.command?.action===action);
  const submit = async () => {
    await submitter.go();
    await submitter.page.locator('#ipqcab-submit').click();
    const dialog=submitter.page.locator('dialog[open]');
    await dialog.locator('textarea').fill('Synthetic frequency verification');
    const response=post(submitter.page,'submit');
    await dialog.locator('button[type=submit]').click();
    return response;
  };
  assert.equal((await submit()).status(),422);
  await submitter.page.locator('.vd-errors article').filter({hasText:'自訂項目名稱'}).first().waitFor({state:'attached'});
  assert.deepEqual((await s.state()).root.moduleDraft.workflow.saved, initial);
  await editor.go();
  await editor.page.locator('[data-ab-edit-item]').first().click();
  assert.equal(await editor.page.locator('.ab-rule-value').inputValue(),rule.value);
  assert.equal(await editor.page.locator('.ab-rule-name').inputValue(),'');
  const chosenName='Kiểm tra theo hướng dẫn';
  await editor.page.locator('.ab-rule-name').fill(chosenName);
  await editor.page.locator('#ab-apply').click();
  const persisted = post(editor.page,'save');
  await editor.page.locator('#ipqcab-save').click();
  assert.equal((await persisted).status(),200);
  const expected=[{...rule,name:chosenName}];
  const state=await s.state();
  const saved=state.root.moduleDraft.workflow.saved;
  assert.equal(saved.actor.id,'compiled-editor');
  assert.deepEqual(saved.content.scopes['A:GROUP-1'].items[0].rules,expected);
  assert.deepEqual(state.root.moduleDraft.workflow.saves.find(v=>v.id===initial.id),initial);
  const accepted=await submit();
  assert.equal(accepted.status(),200,await accepted.text());
  const {page,go}=s.admin;
  await go();
  await page.locator('#ipqcab-line').waitFor();
  await page.evaluate(()=>{void ProcessDeliveryNavigation.approval('quality');});
  const approve=page.locator('[data-ab-module-action=approve]').first();
  await approve.waitFor({state:'attached'});
  const closed=page.locator('details:not([open])').filter({has:approve});
  while(await closed.count()) await closed.first().locator(':scope > summary').click();
  await approve.click();
  const reviewed=post(page,'approve');
  await page.locator('dialog[open] button[type=submit]').click();
  const result=await reviewed;
  assert.equal(result.status(),200,await result.text());
  const final=(await s.state()).root;
  const member=final.scopes['A:GROUP-1'];
  const effective=member.versions.find(v=>v.id===member.activeVersionId);
  assert.equal(effective.status,'approved');
  assert.deepEqual(effective.snapshot.items[0].rules,expected);
  assert.equal(final.moduleDraft.workflow.cases.at(-1).result.actor.id,'frank');
  assert.deepEqual(final.moduleDraft.workflow.saves.find(v=>v.id===initial.id),initial);
});
