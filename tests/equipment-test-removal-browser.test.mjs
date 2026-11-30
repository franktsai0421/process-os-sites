import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { setup } from './piece-calibration-native-fixture.mjs';
import { randomUUID, createHash } from 'node:crypto';
const api = '/api/routine-equipment/workflow?caseMetadata=1';
async function scenario(f, usedBeforeReset = false) {
  const read = async () => (await f.json(api, 'frank')).control;
  const post = async (body) => {
    const r = await f.request(api, 'frank', 'POST', body, {
        'X-Process-Expected-Actor': 'frank',
      }),
      out = await r.json();
    assert.equal(r.status, 200, JSON.stringify(out));
    return out;
  };
  const begin = () => post({ action: 'begin' });
  let sequence = 0;
  const run = async (action, extra = {}) => {
    const flow = (await read()).workflow;
    return post({
      command: {
        operationId: randomUUID(),
        clientId: 'setup-equipment',
        generation: flow.generation,
        sequence: ++sequence,
        action,
        expectedRevision: flow.revision,
        ...extra,
      },
    });
  };
  await begin();
  const spare = (await read()).workflow.working.equipment.find(
    (e) => e.id === 'spare',
  );
  const inserts = [
    ['categories', { id: 'catalog-cat', name: 'Synthetic QA category' }],
    [
      'subcategories',
      {
        id: 'catalog-sub',
        name: 'Synthetic QA subcategory',
        categoryId: 'catalog-cat',
      },
    ],
    [
      'groups',
      {
        id: 'catalog-grp',
        name: 'Synthetic QA group',
        categoryId: 'catalog-cat',
        subcategoryId: 'catalog-sub',
      },
    ],
  ];
  const path = ['equipment', { id: 'spare' }, 'enabled'];
  await run('apply', {
    patches: [
      ...inserts.map(([key, value]) => ({ op: 'insert', path: [key], value })),
      { op: 'set', path, value: false },
    ],
    guards: [{ path, value: spare.enabled }],
  });
  const save = await run('save');
  const pending = await run('submit', {
    savedId: save.receipt.savedId,
    reason: 'Create isolated empty hierarchy and disable unused piece',
  });
  await run('approve', {
    caseId: pending.receipt.caseId,
    selfReviewConfirmed: true,
  });
  await begin();
  const piece = randomUUID();
  const row = {
    id: piece,
    assetCode: 'SYN-ONLY',
    name: 'Synthetic draft piece',
    enabled: true,
    confirmed: true,
    groupId: 'catalog-grp',
    unit: '支',
    calibrationMethod: 'internal',
    calibrationCycle: 'monthly',
    calibratedAt: '2026-05-15',
    expiresAt: '2026-06-15',
  };
  await run('apply', {
    patches: [{ op: 'insert', path: ['equipment'], value: row }],
    guards: [],
  });
  const leafSave = await run('save');
  const notesPath = ['equipment', { id: piece }, 'notes'];
  const note = (await read()).workflow.working.equipment.find(
    (row) => row.id === piece,
  ).notes;
  await run('apply', {
    patches: [
      { op: 'set', path: notesPath, value: 'Later fixture description' },
    ],
    guards: [{ path: notesPath, value: note }],
  });
  const laterSave = await run('save');
  const submitted = await run('submit', {
    savedId: laterSave.receipt.savedId,
    reason: 'Independent synthetic test fixture creation',
  });
  const birthId = submitted.receipt.caseId;
  await run('approve', { caseId: birthId, selfReviewConfirmed: true });
  const birth = (await read()).versions.find((v) => v.id === birthId);
  // Mirror the TEST chronology: approve creation, run and reset a plan, then approve disabling the piece.
  await f.send('operator', {
    action: 'newPlan',
    ids: [usedBeforeReset ? piece : 'target'],
  });
  const preview = await f.send('frank', { action: 'resetPreview', id: null });
  await f.send('frank', {
    action: 'reset',
    id: null,
    confirm: 'RESET all',
    revision: preview.revision,
    token: preview.token,
  });
  await begin();
  const enabledPath = ['equipment', { id: piece }, 'enabled'];
  await run('apply', {
    patches: [{ op: 'set', path: enabledPath, value: false }],
    guards: [{ path: enabledPath, value: true }],
  });
  const disable = await run('save');
  const request = await run('submit', {
    savedId: disable.receipt.savedId,
    reason: 'Disable the approved isolated fixture',
  });
  await run('approve', {
    caseId: request.receipt.caseId,
    selfReviewConfirmed: true,
  });
  const raw = await f.db
    .prepare('SELECT "values" FROM shared_state WHERE id=1')
    .first();
  const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
  const records = f.load('lib/state-records.ts');
  const { values } = await records.decodeRecordValues(
    bucket,
    JSON.parse(raw.values),
    { keys: ['pieceCalibrationLedger'] },
  );
  const ledger = JSON.parse(values.pieceCalibrationLedger);
  assert.equal(ledger.plans.length, 0);
  assert.equal(ledger.docs.length, 0);
  assert(ledger.audit.some((event) => event.checkpoint));
  const stable = (value) =>
    value === null || typeof value !== 'object'
      ? JSON.stringify(value)
      : Array.isArray(value)
        ? '[' + value.map(stable).join(',') + ']'
        : '{' +
          Object.keys(value)
            .sort()
            .map((k) => JSON.stringify(k) + ':' + stable(value[k]))
            .join(',') +
          '}';
  const hash = (value) =>
    createHash('sha256').update(stable(value)).digest('hex');
  const target = 'a'.repeat(64),
    project = 'appgprj_6ad9abaff47c8191846eb9821034696b',
    origin = 'https://process-os-test.franktsai0421.chatgpt.site';
  await f.db
    .prepare(
      'INSERT INTO process_snapshot_target(id,target,transfer_id) VALUES(1,?,?)',
    )
    .bind(target, 'synthetic-x')
    .run();
  await f.db
    .prepare(
      'INSERT INTO process_snapshot_transfers(id,project_id,target,manifest_sha,manifest_key,owner_id,phase,version,verify_cursor,chunk_count,total_bytes,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    )
    .bind(
      'synthetic-x',
      project,
      target,
      'b'.repeat(64),
      'manifest',
      'frank',
      'integrity-verified',
      1,
      1,
      1,
      1,
      1,
      2,
    )
    .run();
  await f.db
    .prepare(
      'INSERT INTO process_owner_bootstrap(id,project_id,target,manifest_sha,program_commit,owner_id,attempt_id,created_at,expires_at) VALUES(1,?,?,?,?,?,?,?,?)',
    )
    .bind(
      project,
      target,
      'b'.repeat(64),
      process.env.PROCESS_PROGRAM_COMMIT,
      'frank',
      'bootstrap',
      1,
      2,
    )
    .run();
  const grant = {
    purpose: 'remove-verified-test-fixture-v1',
    projectId: project,
    origin,
    dbTarget: target,
    transferId: 'synthetic-x',
    ownerId: 'frank',
    bootstrapAttemptId: 'bootstrap',
    programCommit: process.env.PROCESS_PROGRAM_COMMIT,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pieceId: piece,
    creationCaseId: birthId,
    creationSaveOperationId: leafSave.receipt.operationId,
    creationRowSha256: hash(birth.equipment.find((e) => e.id === piece)),
    ledgerSha256: hash(ledger),
  };
  await f.restart({ PROCESS_EQUIPMENT_TEST_REMOVAL: JSON.stringify(grant) });
  // Native TEST URLs are dispatched directly into this local Miniflare instance.
  const dispatch = (
    path,
    method = 'GET',
    body,
    headers = {},
    actor = 'frank',
  ) =>
    f.mf.dispatchFetch(origin + path, {
      method,
      headers: {
        cookie: 'process_demo=' + f.cookie(actor),
        ...headers,
        origin,
        'content-type': 'application/json',
      },
      body: method === 'GET' ? undefined : body,
    });
  await begin();
  assert.equal(
    (await (await dispatch('/api/routine-equipment?caseMetadata=1')).json())
      .testFixtureRemoval,
    piece,
  );
  return { read, dispatch, piece, grant };
}

// Introduce one competing write in isolated D1; preserve the canonical record
// encoding and advance its revision exactly as an independent writer would.
async function withInterveningChange(f, key, change, check) {
  const records = f.load('lib/state-records.ts'),
    bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
  const row = await f.db
    .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
    .first();
  const previous = JSON.parse(row.values);
  const { values } = await records.decodeRecordValues(bucket, previous, {});
  const input = key in values ? JSON.parse(values[key]) : null;
  const value = change(input);
  if (value === undefined) delete values[key];
  else values[key] = JSON.stringify(value);
  const encoded = await records.encodeRecordValues(bucket, values);
  const update = await f.db
    .prepare(
      'UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?',
    )
    .bind(encoded, row.revision)
    .run();
  assert.equal(update.meta.changes, 1);
  try {
    await check();
  } finally {
    const restored = await f.db
      .prepare(
        'UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?',
      )
      .bind(row.values, row.revision + 1)
      .run();
    assert.equal(
      restored.meta.changes,
      1,
      'a refused approval must have no persisted effects',
    );
  }
}
async function checkApprovalGuards(f, read, dispatch, piece) {
  const state = await read(),
    flow = state.workflow;
  async function cannotApprove() {
    const c = {
      action: 'approve',
      operationId: randomUUID(),
      clientId: 'isolated-review',
      sequence: 1,
      generation: flow.generation,
      expectedRevision: flow.revision,
      caseId: flow.pendingId,
      selfReviewConfirmed: true,
    };
    const res = await dispatch(api, 'POST', JSON.stringify({ command: c }));
    assert.equal(res.status, 422, await res.clone().text());
    assert.equal(
      (await res.json()).error,
      'EFFECTIVE_EQUIPMENT_DELETE_FORBIDDEN',
    );
  }
  for (const protectedFields of [
    { enabled: true },
    { sourceRow: 17 },
    { effectiveAt: '2026-01-01' },
  ]) {
    await withInterveningChange(
      f,
      'routineEquipmentControl',
      (root) => {
        const row = root.versions
          .find((v) => v.id === root.activeVersionId)
          .equipment.find((row) => row.id === piece);
        Object.assign(row, protectedFields);
        return root;
      },
      cannotApprove,
    );
  }
  for (const key of [
    'qualityMasterControl',
    'iqcMasterControl',
    'ipqcCMasterControl',
    'ipqcABMasterControl',
  ]) {
    await withInterveningChange(
      f,
      key,
      (root) => {
        const lib =
          key === 'qualityMasterControl'
            ? root.libraries.fqc
            : key === 'ipqcABMasterControl'
              ? Object.values(root.scopes)[0]
              : root;
        const active = lib.versions.find((v) => v.id === lib.activeVersionId);
        if (key === 'qualityMasterControl')
          active.snapshot.items[0].equipmentId = piece;
        else if (key === 'iqcMasterControl')
          lib.workflow.working.items[0].equipmentId = piece;
        else if (key === 'ipqcCMasterControl')
          lib.versions.push({
            ...structuredClone(active),
            id: randomUUID(),
            status: 'pending',
            snapshot: {
              ...active.snapshot,
              items: [{ ...active.snapshot.items[0], equipmentId: piece }],
            },
          });
        else
          lib.versions.push({
            ...structuredClone(active),
            id: randomUUID(),
            status: 'superseded',
            snapshot: {
              ...active.snapshot,
              items: [{ ...active.snapshot.items[0], equipmentId: piece }],
            },
          });
        return root;
      },
      cannotApprove,
    );
  }
  await withInterveningChange(
    f,
    'pieceCalibrationLedger',
    () => undefined,
    cannotApprove,
  );
  await withInterveningChange(
    f,
    'pieceCalibrationLedger',
    () => ({
      schema: 1,
      plans: [],
      docs: [],
      retired: [{ id: piece, history: [] }],
      audit: [],
    }),
    cannotApprove,
  );
  await f.db
    .prepare('UPDATE process_snapshot_target SET transfer_id=? WHERE id=1')
    .bind('different-target')
    .run();
  try {
    await cannotApprove();
  } finally {
    await f.db
      .prepare('UPDATE process_snapshot_target SET transfer_id=? WHERE id=1')
      .bind('synthetic-x')
      .run();
  }
  assert.equal((await read()).workflow.pendingId, flow.pendingId);
}

test('approved TEST fixture removal through the catalog and explicit review', async () => {
  const f = await setup('1', '1', {
    transfer: true,
    sparePiece: true,
    restartable: true,
  });
  let browser, page;
  try {
    const { read, dispatch, piece } = await scenario(f),
      origin = f.url.origin,
      home =
        origin +
        '/process/?system=quality&view=data&dataTab=quality-routine-equipment';
    const old = await read(),
      active = old.versions.find((v) => v.id === old.activeVersionId);
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    });
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 844 },
      serviceWorkers: 'block',
    });
    await ctx.addCookies([
      { name: 'process_demo', value: f.cookie('frank'), url: origin },
    ]);
    await ctx.route('**/*', async (route) => {
      const r = route.request(),
        u = new URL(r.url());
      if (u.origin !== origin) return route.abort();
      if (!u.pathname.startsWith('/api/routine-equipment'))
        return route.continue();
      const a = await dispatch(
        u.pathname + u.search,
        r.method(),
        r.postData(),
        await r.allHeaders(),
      );
      await route.fulfill({
        status: a.status,
        contentType: 'application/json',
        body: await a.text(),
      });
    });
    page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('dialog', (d) => d.accept('Synthetic catalog cleanup'));
    assert.equal(
      (await f.json('/api/routine-equipment?caseMetadata=1', 'frank'))
        .testFixtureRemoval,
      undefined,
    );
    assert.equal(
      (
        await dispatch(
          '/api/routine-equipment?fixtureRemoval=' + piece,
          'GET',
          null,
          {},
          'outsider',
        )
      ).status,
      403,
    );
    assert.equal(
      (await dispatch('/api/routine-equipment?fixtureRemoval=spare')).status,
      403,
    );
    await page.goto(home);
    await page
      .locator('[data-node-select=category][data-id=catalog-cat]')
      .click();
    await page
      .locator('[data-node-select=subcategory][data-id=catalog-sub]')
      .click();
    await page.locator('[data-node-select=group][data-id=catalog-grp]').click();
    const leaf = page.locator('[data-equipment-delete="' + piece + '"]');
    await leaf.waitFor();
    const clickNode = async (kind, id) =>
      page
        .locator('[data-node-delete="' + kind + '"][data-id="' + id + '"]')
        .click();
    await clickNode('group', 'catalog-grp');
    assert(await leaf.isVisible());
    await leaf.click();
    await leaf.waitFor({ state: 'detached' });
    for (const [kind, id] of [
      ['group', 'catalog-grp'],
      ['subcategory', 'catalog-sub'],
      ['category', 'catalog-cat'],
    ]) {
      await clickNode(kind, id);
      await page
        .locator('[data-node-delete="' + kind + '"][data-id="' + id + '"]')
        .waitFor({ state: 'detached' });
    }
    assert(
      (await read()).versions
        .find((v) => v.id === old.activeVersionId)
        .equipment.some((e) => e.id === piece),
    );
    const readCommand = (action) =>
      page.waitForResponse(
        (r) =>
          r.url().includes('/api/routine-equipment/workflow') &&
          r.request().method() === 'POST' &&
          r.request().postDataJSON().command?.action === action,
      );
    const saved = readCommand('save');
    await page.locator('#routine-save').click();
    assert.equal((await saved).status(), 200);
    const interim = await read();
    assert(
      !interim.workflow.saved.content.equipment.some((e) => e.id === piece),
    );
    assert.equal(interim.activeVersionId, old.activeVersionId);
    await page.locator('#routine-submit').click();
    const submit = page.locator('dialog.vd-confirm[open]');
    await submit.locator('textarea').fill('Synthetic catalog cleanup');
    const sending = readCommand('submit');
    await submit.locator('button[type=submit]').click();
    assert.equal((await sending).status(), 200);
    assert.equal((await read()).activeVersionId, old.activeVersionId);
    await checkApprovalGuards(f, read, dispatch, piece);
    await page.goto(
      origin + '/process/?system=quality&view=approval&approvalTab=quality',
    );
    await page
      .locator('[data-overview-count=equipment]')
      .filter({ hasText: /^1$/ })
      .waitFor();
    const app = page.locator('[data-routine-review=approve]');
    if (!(await app.isVisible()))
      await page.locator('[data-review-jump=equipment]').click();
    const review = page.locator('dialog[open]');
    await app.click();
    try {
      await review.waitFor({ timeout: 2500 });
    } catch {
      await app.click();
      await review.waitFor();
    }
    const self = review.locator('input[type=checkbox]');
    if (await self.count()) await self.check();
    const approving = readCommand('approve');
    await review.locator('button[type=submit]').click();
    const approvalResponse = await approving;
    assert.equal(approvalResponse.status(), 200);
    const approvedReceipt = (await approvalResponse.json()).receipt;
    const stored = await f.db
      .prepare('SELECT revision FROM shared_state WHERE id=1')
      .first();
    const replay = await dispatch(
      api,
      'POST',
      approvalResponse.request().postData(),
    );
    assert.equal(replay.status, 200);
    assert.deepEqual((await replay.json()).receipt, approvedReceipt);
    assert.deepEqual(
      await f.db
        .prepare('SELECT revision FROM shared_state WHERE id=1')
        .first(),
      stored,
    );
    const final = await read(),
      current = final.versions.find((v) => v.id === final.activeVersionId);
    assert.notEqual(final.activeVersionId, old.activeVersionId);
    for (const key of ['categories', 'subcategories', 'groups', 'equipment'])
      assert.deepEqual(
        current[key],
        active[key].filter(
          (x) =>
            !['catalog-cat', 'catalog-sub', 'catalog-grp', piece].includes(
              x.id,
            ),
        ),
      );
    assert.equal(
      current.equipment.some((e) => e.id === piece),
      false,
    );
    assert.equal(final.fixtureRemovals[piece].caseId, final.activeVersionId);
    const full = await f.json('/api/routine-equipment/workflow', 'frank'),
      closed = full.control.versions.find((v) => v.id === old.activeVersionId);
    for (const key of ['categories', 'subcategories', 'groups', 'equipment'])
      assert.deepEqual(closed[key], active[key]);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(home);
      await page.locator('#routine-search').fill('SYN-ONLY');
      assert.equal(
        await page.locator('[data-equipment-select="' + piece + '"]').count(),
        0,
      );
      assert.equal(
        await page
          .locator('[data-node-select=category][data-id=catalog-cat]')
          .count(),
        0,
      );
      await page.locator('#routine-search').fill('SYN-X');
      await page.locator('[data-equipment-select="spare"]').waitFor();
    }
  } finally {
    await browser?.close();
    await f.close();
  }
});

test('an empty current calibration ledger retains earlier fixture use through its reset checkpoint', async () => {
  const f = await setup('1', '1', {
    transfer: true,
    sparePiece: true,
    restartable: true,
  });
  try {
    const { piece, dispatch, grant } = await scenario(f, true);
    const check = async () => {
      const res = await dispatch(
        '/api/routine-equipment?fixtureRemoval=' + piece,
      );
      assert.equal(res.status, 200);
      return (await res.json()).eligible;
    };
    assert.equal(await check(), false);
    const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
    const manifests = await bucket.list({
      prefix: 'piece-calibration/recovery/v1/',
    });
    const checkpoint = manifests.objects.find((o) => o.key.endsWith('.json'));
    assert(checkpoint);
    await bucket.delete(checkpoint.key);
    assert.equal(await check(), false);
    await f.restart({
      PROCESS_EQUIPMENT_TEST_REMOVAL: JSON.stringify({
        ...grant,
        creationRowSha256: '0'.repeat(64),
      }),
    });
    assert.equal(await check(), false);
    await f.restart({
      PROCESS_EQUIPMENT_TEST_REMOVAL: JSON.stringify({
        ...grant,
        expiresAt: new Date(0).toISOString(),
      }),
    });
    assert.equal(
      (await dispatch('/api/routine-equipment?fixtureRemoval=' + piece)).status,
      403,
    );
  } finally {
    await f.close();
  }
});
