import loadWorkerModules from '../scripts/ipqc-ab-import-harness.cjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import isolatedSite from '../scripts/routine-reset-authority-fixture.cjs';
import { photoBytes, setup } from './piece-calibration-native-fixture.mjs';
import { randomUUID, createHash } from 'node:crypto';
const api = '/api/routine-equipment/workflow?caseMetadata=1';
async function scenario(f, usedBeforeReset = false) {
  const mixed = usedBeforeReset === 'mixed';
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
  const pieces = mixed
    ? [piece, ...Array.from({ length: 4 }, () => randomUUID())]
    : [piece];
  const production = randomUUID();
  const catalogIds = mixed ? [...pieces, production] : pieces;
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
    patches: catalogIds.map((id, i) => ({
      op: 'insert',
      path: ['equipment'],
      value: {
        ...row,
        id,
        assetCode: i ? 'SYN-ONLY-' + i : row.assetCode,
        ...(id === production
          ? { groupId: 'group', name: 'Ordinary catalog equipment' }
          : {}),
      },
    })),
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
  if (mixed) {
    const ids = [...pieces.slice(0, 4), production, 'target'];
    const photo = await f.request(
      '/api/piece-calibration/photo',
      'operator',
      'PUT',
      photoBytes,
      { 'content-type': 'image/png' },
    );
    assert.equal(photo.status, 200);
    const photos = [(await photo.json()).id];
    const approve = async (doc) => {
      await f.send('operator', { action: 'submit', doc });
      await f.send('reviewer', { action: 'approve', doc });
    };
    const { doc } = await f.send('operator', { action: 'newPlan', ids });
    const date = '2026-09-15';
    await f.send('operator', { action: 'save', doc, start: date, end: date });
    await approve(doc);
    const report = (await f.state()).docs.find((d) => d.kind === 'initial').id;
    await f.send('operator', {
      action: 'save',
      doc: report,
      rows: ids.map((id) => ({
        id,
        date,
        outcome: pieces.includes(id) ? 'fail' : 'pass',
        photos,
      })),
    });
    await approve(report);
    const openDoc = async (id, kind) =>
      (await f.state()).docs.findLast(
        (d) => d.kind === kind && d.ids.includes(id) && d.status === 'draft',
      ).id;
    // Four failed initial results and five retests produce 17 documents in this shared plan.
    for (const id of [...pieces.slice(0, 4), piece]) {
      const failure = await openDoc(id, 'failure');
      await f.send('operator', {
        action: 'branch',
        doc: failure,
        kind: 'retestRequest',
      });
      const request = await openDoc(id, 'retestRequest');
      await f.send('operator', {
        action: 'save',
        doc: request,
        scheduled: date + 'T08:00',
      });
      await approve(request);
      const retest = await openDoc(id, 'retest');
      const earlier = (await f.state()).docs.some(
        (d) =>
          d.kind === 'retest' && d.status === 'approved' && d.ids.includes(id),
      );
      await f.send('operator', {
        action: 'save',
        doc: retest,
        rows: [
          {
            id,
            date,
            outcome: id === piece && !earlier ? 'fail' : 'pass',
            photos,
          },
        ],
      });
      await approve(retest);
    }
    const later = await f.send('operator', { action: 'newPlan', ids: [piece] });
    const planId = (await f.state()).docs.find((d) => d.id === later.doc).plan;
    const scoped = await f.send('frank', { action: 'resetPreview', planId });
    await f.send('frank', {
      action: 'reset',
      planId,
      confirm: 'RESET round',
      token: scoped.token,
      revision: scoped.revision,
    });
  } else
    await f.send('operator', {
      action: 'newPlan',
      ids: [usedBeforeReset ? piece : 'target'],
    });
  const preview = await f.send('frank', { action: 'resetPreview', id: null });
  if (mixed) {
    assert.equal(preview.counts.documents, 17);
    assert.equal(preview.counts.pending, 0);
    assert.equal(preview.pieces.length, 6);
  }
  await f.send('frank', {
    action: 'reset',
    id: null,
    confirm: 'RESET all',
    revision: preview.revision,
    token: preview.token,
  });
  await begin();
  await run('apply', {
    patches: catalogIds.map((id) => ({
      op: 'set',
      path: ['equipment', { id }, 'enabled'],
      value: false,
    })),
    guards: catalogIds.map((id) => ({
      path: ['equipment', { id }, 'enabled'],
      value: true,
    })),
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
  const target = 'a'.repeat(64);
  const { origin, project } = isolatedSite;
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const importResource = (revision) => {
    const bytes = JSON.stringify([
      { id: 1, revision, values: '{}', updated_at: '2025-01-01T00:00:00Z' },
    ]);
    const manifest = JSON.stringify({
      source: { revision },
      chunks: [
        {
          id: 'c0',
          resource: 'db/shared_state',
          offset: 0,
          bytes: bytes.length,
          totalBytes: bytes.length,
          sha256: sha(bytes),
        },
      ],
    });
    return { bytes, manifest };
  };
  const transferId = sha(
    JSON.stringify([project, target, sha(importResource(1).manifest)]),
  );
  await f.db
    .prepare(
      'INSERT INTO process_snapshot_target(id,target,transfer_id) VALUES(1,?,?)',
    )
    .bind(target, transferId)
    .run();
  await f.db
    .prepare(
      'INSERT INTO process_snapshot_transfers(id,project_id,target,manifest_sha,manifest_key,owner_id,phase,version,verify_cursor,chunk_count,total_bytes,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    )
    .bind(
      transferId,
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
  const modelImport = async (revision) => {
    const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
    // Model the sealed import inventory and resource of a previously activated local D1.
    const { bytes, manifest } = importResource(revision);
    const prefix = 'process-import/v1/' + transferId + '/';
    await bucket.put(prefix + 'manifest.json', manifest);
    await bucket.put(prefix + 'chunks/c0', bytes);
    await f.db
      .prepare(
        'UPDATE process_snapshot_transfers SET manifest_key=?,manifest_sha=? WHERE id=?',
      )
      .bind(prefix + 'manifest.json', sha(manifest), transferId)
      .run();
    await f.db
      .prepare('UPDATE process_owner_bootstrap SET manifest_sha=? WHERE id=1')
      .bind(sha(manifest))
      .run();
    await f.db
      .prepare(
        "INSERT OR IGNORE INTO process_snapshot_activations VALUES(?, 'active',1,1,1,1,?)",
      )
      .bind(transferId, 'a'.repeat(64))
      .run();
    await f.db
      .prepare(
        "INSERT OR REPLACE INTO process_snapshot_resource_audits (transfer_id,resource,ordinal,bytes,sha256,refs,copy_version) VALUES(?,'db/shared_state',0,?,?,'[]',0)",
      )
      .bind(transferId, bytes.length, sha(bytes))
      .run();
  };
  await modelImport(1);
  const grant = {
    purpose: 'remove-verified-test-fixture-v1',
    projectId: project,
    origin,
    dbTarget: target,
    transferId: transferId,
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
  const grants = pieces.map((id, i) => ({
    ...grant,
    pieceId: id,
    creationRowSha256: hash(birth.equipment.find((e) => e.id === id)),
    ...(mixed && i < 4
      ? {
          purpose: 'remove-reset-verified-test-fixture-v1',
          resetCheckpoints: ledger.audit
            .slice(i === 0 ? 0 : -1)
            .map((e) => e.checkpoint),
        }
      : {}),
  }));
  return {
    modelImport,
    birth,
    read,
    dispatch,
    piece,
    grant,
    grants,
    begin,
    ledger,
    production,
    hash,
  };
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
async function checkApprovalGuards(f, read, dispatch, piece, transferId) {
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
      .bind(transferId)
      .run();
  }
  assert.equal((await read()).workflow.pendingId, flow.pendingId);
}

for (const mode of [false, 'mixed']) {
  test(
    'approved TEST fixture removal through the catalog and explicit review / ' +
      (mode || 'unused'),
    () => exerciseRemoval(mode),
  );
}
async function exerciseRemoval(mode) {
  const f = await setup('1', '1', {
    transfer: true,
    sparePiece: true,
    restartable: true,
  });
  let browser, page;
  try {
    const {
      read,
      dispatch,
      piece,
      grants,
      begin,
      production,
      hash,
      modelImport,
      birth,
      ledger,
    } = await scenario(f, mode);
    if (mode === 'mixed') {
      const activate = (g) =>
        f.restart({ PROCESS_EQUIPMENT_TEST_REMOVAL: JSON.stringify(g) });
      const probe = async (id) => {
        const r = await dispatch('/api/routine-equipment?fixtureRemoval=' + id);
        return r.ok && (await r.json()).eligible;
      };
      const g = grants[0];
      for (const invalid of [
        { ...g, resetCheckpoints: g.resetCheckpoints.slice(-1) },
        { ...g, resetCheckpoints: [...g.resetCheckpoints, '0'.repeat(64)] },
        { ...g, creationRowSha256: '0'.repeat(64) },
        { ...g, creationCaseId: randomUUID() },
      ]) {
        await activate(invalid);
        assert.equal(await probe(piece), false);
      }
      await activate(g);
      assert.equal(await probe(production), false);
      await activate({ ...g, pieceId: production });
      assert.equal(await probe(production), false);
      await activate(g);
      await modelImport(ledger.audit.at(-1).resultRevision);
      assert.equal(await probe(piece), false);
      await modelImport(1);
      const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
      const archivePrefix = 'piece-calibration/recovery/v1/';
      const manifest = await (
        await bucket.get(archivePrefix + g.resetCheckpoints.at(-1) + '.json')
      ).json();
      const key =
        archivePrefix +
        'media/' +
        manifest.media.find((item) =>
          item.key.startsWith('piece-calibration/photos/'),
        ).key;
      const media = await bucket.get(key),
        bytes = await media.arrayBuffer();
      await bucket.delete(key);
      assert.equal(await probe(piece), false);
      assert.equal(await bucket.head(key), null);
      await bucket.put(key, bytes, { httpMetadata: media.httpMetadata });
      assert.equal(await probe(piece), true);
      const binding = await f.db
        .prepare('SELECT created_at FROM process_snapshot_transfers WHERE id=?')
        .bind(grants[0].transferId)
        .first();
      await f.db
        .prepare(
          'UPDATE process_snapshot_transfers SET created_at=? WHERE id=?',
        )
        .bind(Date.now() + 60000, grants[0].transferId)
        .run();
      assert.equal(await probe(piece), false);
      await f.db
        .prepare(
          'UPDATE process_snapshot_transfers SET created_at=? WHERE id=?',
        )
        .bind(binding.created_at, grants[0].transferId)
        .run();
      for (const change of [
        (value) => {
          value.docs.push({
            id: randomUUID(),
            status: 'pending',
            ids: [piece],
          });
        },
        (value) => {
          value.audit.push({
            ...value.audit.at(-1),
            action: 'calibration-reset-recovered',
          });
        },
        (value) => {
          value.audit.unshift({
            action: 'unrecognized-calibration-migration',
          });
        },
      ]) {
        let altered;
        await withInterveningChange(
          f,
          'pieceCalibrationLedger',
          (value) => {
            change(value);
            altered = value;
            return value;
          },
          async () => {
            await activate({ ...g, ledgerSha256: hash(altered) });
            assert.equal(await probe(piece), false);
          },
        );
      }
      let seq = 0;
      for (const item of grants.slice(1)) {
        await activate(item);
        assert.equal(await probe(item.pieceId), true);
        assert.equal(await probe('target'), false);
        const command = async (action, fields = {}) => {
          const flow = (await read()).workflow;
          const res = await dispatch(
            api,
            'POST',
            JSON.stringify({
              command: {
                action,
                ...fields,
                clientId: 'isolated-remove',
                sequence: ++seq,
                operationId: randomUUID(),
                generation: flow.generation,
                expectedRevision: flow.revision,
              },
            }),
          );
          assert.equal(res.status, 200, await res.clone().text());
          return (await res.json()).receipt;
        };
        const removePath = ['equipment', { id: item.pieceId }];
        const row = (await read()).workflow.working.equipment.find(
          (r) => r.id === item.pieceId,
        );
        await command('apply', {
          patches: [{ op: 'remove', path: removePath }],
          guards: [{ path: removePath, value: row }],
        });
        const save = await command('save');
        const submit = await command('submit', {
          savedId: save.savedId,
          reason: 'Retire verified synthetic fixture',
        });
        await command('approve', {
          caseId: submit.caseId,
          selfReviewConfirmed: true,
        });
        await begin();
      }
      await activate(g);
      assert.equal(await probe(piece), true);
      assert.deepEqual((await f.state()).docs, []);
    }
    const origin = f.url.origin,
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
    await checkApprovalGuards(f, read, dispatch, piece, grants[0].transferId);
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
    if (mode === 'mixed') {
      const history = (await f.json('/api/routine-equipment/workflow', 'frank'))
        .control;
      assert.deepEqual(
        history.versions.find((v) => v.id === birth.id).equipment,
        birth.equipment,
      );
      for (const g of grants) {
        assert(final.fixtureRemovals[g.pieceId]);
        assert.deepEqual(
          final.fixtureRemovals[g.pieceId].resetCheckpoints,
          g.resetCheckpoints,
        );
        assert(!current.equipment.some((e) => e.id === g.pieceId));
      }
      const ordinary = current.equipment.find((e) => e.id === production);
      assert.equal(ordinary.enabled, false);
      assert.equal(ordinary.calibratedAt, '2026-05-15');
      assert.equal(ordinary.expiresAt, '2026-06-15');
      for (const id of ['source', 'target']) {
        const row = current.equipment.find((e) => e.id === id);
        assert.equal(row.calibratedAt, '2025-12-12');
        assert.equal(row.expiresAt, '2030-12-12');
      }
    }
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
}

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

test('read-only TEST proof returns exact pins, including for active rows, with the removal binding off', async () => {
  const f = await setup('1', '1', {
    transfer: true,
    sparePiece: true,
    restartable: true,
  });
  try {
    const { dispatch, grants, birth } = await scenario(f, 'mixed');
    const from = new Date(Date.now() - 3600_000).toISOString(),
      through = new Date().toISOString();
    const settings = (g) => {
      const row = birth.equipment.find((e) => e.id === g.pieceId);
      return {
        purpose: 'inspect-test-fixture-pins-v1',
        projectId: g.projectId,
        origin: g.origin,
        dbTarget: g.dbTarget,
        transferId: g.transferId,
        ownerId: g.ownerId,
        bootstrapAttemptId: g.bootstrapAttemptId,
        programCommit: g.programCommit,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        pieceId: g.pieceId,
        assetCode: row.assetCode,
        pieceMark: row.pieceMark,
        adminActorId: 'frank',
        creationFrom: from,
        creationThrough: through,
        witnessedResets: [
          { scope: 'round', includesPiece: g.pieceId === grants[0].pieceId },
          {
            scope: 'all',
            includesPiece: grants
              .slice(0, 4)
              .some((item) => item.pieceId === g.pieceId),
          },
        ],
      };
    };
    const config = async (g) =>
      f.restart({
        PROCESS_EQUIPMENT_TEST_REMOVAL: '',
        PROCESS_EQUIPMENT_TEST_PROOF: JSON.stringify(g),
      });
    const path = (id) => '/api/routine-equipment/fixture-proof?piece=' + id;
    const pins = async (g) => {
      const r = await dispatch(path(g.pieceId));
      assert.equal(r.status, 200, await r.clone().text());
      const { revision, ...body } = await r.json();
      assert(Number.isSafeInteger(revision));
      assert.deepEqual(body, {
        pieceId: g.pieceId,
        creationCaseId: g.creationCaseId,
        creationSaveOperationId: g.creationSaveOperationId,
        creationRowSha256: g.creationRowSha256,
        ledgerSha256: g.ledgerSha256,
        resetCheckpoints: g.resetCheckpoints || [],
      });
    };
    const g = grants[0],
      before = await f.db
        .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
        .first();
    assert.equal((await dispatch(path(g.pieceId))).status, 403);
    const seed = settings(g);
    for (const invalid of [
      { ...seed, programCommit: '0'.repeat(40) },
      { ...seed, transferId: 'different-generation' },
      { ...seed, adminActorId: 'other' },
      { ...seed, expiresAt: new Date(0).toISOString() },
    ]) {
      await config(invalid);
      assert.equal((await dispatch(path(g.pieceId))).status, 403);
    }
    await config(seed);
    assert.equal((await dispatch(path(grants[1].pieceId))).status, 403);
    assert.equal(
      (await dispatch(path(g.pieceId), 'GET', null, {}, 'viewer')).status,
      403,
    );
    assert.equal((await dispatch(path(g.pieceId), 'POST', '{}')).status, 405);
    assert.equal(
      (await dispatch('/api/routine-equipment?fixtureRemoval=' + g.pieceId))
        .status,
      403,
    );
    for (const item of grants) {
      await config(settings(item));
      await pins(item);
    }
    assert.deepEqual(
      await f.db
        .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
        .first(),
      before,
    );
    await config({
      ...seed,
      witnessedResets: seed.witnessedResets.map((r) => ({
        ...r,
        includesPiece: false,
      })),
    });
    assert.deepEqual(await (await dispatch(path(g.pieceId))).json(), {
      error: 'FIXTURE_PROOF_INCOMPLETE',
    });
    await config({ ...seed, pieceMark: 'incorrect-exact-mark' });
    const rejected = await dispatch(path(g.pieceId));
    assert.equal(rejected.status, 422);
    assert.deepEqual(await rejected.json(), {
      error: 'FIXTURE_PROOF_INCOMPLETE',
    });
    await config(seed);
    await withInterveningChange(
      f,
      'routineEquipmentControl',
      (control) => {
        control.versions
          .find((v) => v.id === control.activeVersionId)
          .equipment.find((r) => r.id === g.pieceId).enabled = true;
        return control;
      },
      () => pins(g),
    );
    await withInterveningChange(
      f,
      'routineEquipmentControl',
      (control) => {
        delete control.workflow.receipts[g.creationSaveOperationId];
        return control;
      },
      async () => {
        const r = await dispatch(path(g.pieceId));
        assert.equal(r.status, 422);
        assert.deepEqual(await r.json(), { error: 'FIXTURE_PROOF_INCOMPLETE' });
      },
    );
    const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE'),
      key = 'piece-calibration/recovery/v1/' + g.resetCheckpoints[0] + '.json';
    const refs = JSON.parse(before.values).__processRecords.values;
    const control = await (
      await bucket.get(refs.routineEquipmentControl.key)
    ).json();
    // Neither another module nor the post-birth disable save participates in pin discovery.
    for (const unrelated of [
      refs.iqcMasterControl.key,
      control.workflow.saves.at(-1).content.__immutableBody.key,
    ]) {
      const other = await bucket.get(unrelated),
        bytes = await other.arrayBuffer();
      await bucket.delete(unrelated);
      await pins(g);
      assert.equal(await bucket.head(unrelated), null);
      await bucket.put(unrelated, bytes, { httpMetadata: other.httpMetadata });
    }
    const object = await bucket.get(key),
      bytes = await object.arrayBuffer();
    await bucket.delete(key);
    assert.deepEqual(await (await dispatch(path(g.pieceId))).json(), {
      error: 'FIXTURE_PROOF_INCOMPLETE',
    });
    assert.equal(await bucket.head(key), null);
    await bucket.put(key, bytes, { httpMetadata: object.httpMetadata });
    await pins(g);
  } finally {
    await f.close();
  }
});

test('completed cancelled-import successor supports proof and separately approved unused and Reset-backed removal', async () => {
  const f = await setup('1', '1', {
    transfer: true,
    sparePiece: true,
    restartable: true,
  });
  try {
    const { dispatch, grants, birth, read, begin } = await scenario(f, 'mixed');
    const { retiredImport } = await import(
      './equipment-retired-import-fixture.mjs'
    );
    const { next, old } = await retiredImport(f, grants[0]);
    const used = { ...grants[0], transferId: next },
      unused = { ...grants[4], transferId: next };
    const proof = (g) => {
      const row = birth.equipment.find((e) => e.id === g.pieceId),
        now = Date.now();
      return {
        ...g,
        purpose: 'inspect-test-fixture-pins-v1',
        adminActorId: 'frank',
        assetCode: row.assetCode,
        pieceMark: row.pieceMark,
        issuedAt: new Date(now - 1000).toISOString(),
        expiresAt: new Date(now + 600000).toISOString(),
        creationFrom: new Date(now - 3600000).toISOString(),
        creationThrough: new Date(now).toISOString(),
        witnessedResets: [
          { scope: 'round', includesPiece: g === used },
          { scope: 'all', includesPiece: g === used },
        ],
      };
    };
    const configure = (g) =>
      f.restart({
        PROCESS_EQUIPMENT_TEST_PROOF: JSON.stringify(proof(g)),
        PROCESS_EQUIPMENT_TEST_REMOVAL: JSON.stringify(g),
      });
    const lookup = (g) =>
      dispatch('/api/routine-equipment/fixture-proof?piece=' + g.pieceId);
    const eligible = (g) =>
      dispatch('/api/routine-equipment?fixtureRemoval=' + g.pieceId);
    await configure(unused);
    const load = loadWorkerModules({ DB: f.db })(
      'lib/equipment-test-lineage.ts',
    );
    // Pin the final predicate before changing D1 evidence, as an in-flight command would.
    const predicate = await load.equipmentTestLineage(unused);
    assert(predicate);
    const current = async () =>
      !!(await f.db
        .prepare('SELECT 1 WHERE EXISTS (' + predicate.sql + ')')
        .bind(...predicate.params)
        .first());
    const retirement = await f.db
      .prepare('SELECT * FROM process_import_retirements WHERE transfer_id=?')
      .bind(old)
      .first();
    const other = 'f'.repeat(64);
    for (const [column, bad] of [
      ['state', 'fenced'],
      ['next_manifest_sha', other],
      ['manifest_sha', other],
      ['target', other],
      ['policy_sha', other],
      ['next_policy_sha', other],
      ['archive', '{}'],
    ]) {
      await f.db
        .prepare(
          'UPDATE process_import_retirements SET ' +
            column +
            '=? WHERE transfer_id=?',
        )
        .bind(bad, old)
        .run();
      assert.equal(await current(), false, column);
      assert.equal((await lookup(unused)).status, 403, column);
      assert.equal((await eligible(unused)).status, 403, column);
      await f.db
        .prepare(
          'UPDATE process_import_retirements SET ' +
            column +
            '=? WHERE transfer_id=?',
        )
        .bind(retirement[column], old)
        .run();
    }

    const budget = await f.db
      .prepare('SELECT policy FROM process_import_budget WHERE id=1')
      .first();
    await f.db
      .prepare('UPDATE process_import_budget SET policy=? WHERE id=1')
      .bind(
        JSON.stringify({
          ...JSON.parse(budget.policy),
          ownerId: 'another-owner',
        }),
      )
      .run();
    assert.equal(await current(), false);
    assert.equal((await lookup(unused)).status, 403);
    await f.db
      .prepare('UPDATE process_import_budget SET policy=? WHERE id=1')
      .bind(budget.policy)
      .run();
    const altered = JSON.parse(retirement.archive);
    altered.transfer.owner_id = 'another-owner';
    await f.db
      .prepare(
        'UPDATE process_import_retirements SET archive=? WHERE transfer_id=?',
      )
      .bind(JSON.stringify(altered), old)
      .run();
    assert.equal((await lookup(unused)).status, 403);
    await f.db
      .prepare(
        'UPDATE process_import_retirements SET archive=? WHERE transfer_id=?',
      )
      .bind(retirement.archive, old)
      .run();
    // Fully activated, correctly named transfer in the same DB, but never selected by this retirement.
    const manifest = createHash('sha256')
      .update('unrelated synthetic manifest')
      .digest('hex');
    const rogue = createHash('sha256')
      .update(JSON.stringify([unused.projectId, unused.dbTarget, manifest]))
      .digest('hex');
    for (const [table, id, changes] of [
      [
        'process_snapshot_transfers',
        'id',
        {
          id: rogue,
          manifest_sha: manifest,
          manifest_key: 'process-import/v1/' + rogue + '/manifest.json',
        },
      ],
      ['process_snapshot_activations', 'transfer_id', { transfer_id: rogue }],
    ]) {
      const source = await f.db
        .prepare('SELECT * FROM ' + table + ' WHERE ' + id + '=?')
        .bind(next)
        .first();
      const row = { ...source, ...changes };
      await f.db
        .prepare(
          'INSERT INTO ' +
            table +
            ' (' +
            Object.keys(row).join(',') +
            ') VALUES (' +
            Object.keys(row)
              .map(() => '?')
              .join(',') +
            ')',
        )
        .bind(...Object.values(row))
        .run();
    }
    await f.db
      .prepare('UPDATE process_snapshot_target SET transfer_id=? WHERE id=1')
      .bind(rogue)
      .run();
    await configure({ ...unused, transferId: rogue });
    const { resetDbProofSQL } = loadWorkerModules({ DB: f.db })(
      'lib/routine-reset-authority.ts',
    );
    assert.equal(
      (
        await f.db
          .prepare(resetDbProofSQL)
          .bind(
            unused.dbTarget,
            rogue,
            unused.projectId,
            unused.ownerId,
            unused.bootstrapAttemptId,
          )
          .first()
      ).ok,
      1,
    );
    assert.equal(await current(), false);
    assert.equal((await lookup(unused)).status, 403);
    assert.equal((await eligible(unused)).status, 403);
    await f.db
      .prepare('UPDATE process_snapshot_target SET transfer_id=? WHERE id=1')
      .bind(next)
      .run();
    await configure(unused);
    assert.equal(await current(), true);
    let sequence = 0;
    const command = async (action, extra = {}, expected = 200) => {
      const flow = (await read()).workflow;
      const r = await dispatch(
        api,
        'POST',
        JSON.stringify({
          command: {
            action,
            ...extra,
            operationId: randomUUID(),
            clientId: 'successor-review',
            sequence: ++sequence,
            expectedRevision: flow.revision,
            generation: flow.generation,
          },
        }),
      );
      assert.equal(r.status, expected, await r.clone().text());
      return (await r.json()).receipt;
    };
    for (const item of [unused, used]) {
      await configure(item);
      const r = await lookup(item);
      assert.equal(r.status, 200, await r.clone().text());
      const pins = await r.json();
      assert.deepEqual(pins.resetCheckpoints, item.resetCheckpoints || []);
      assert.equal(pins.creationSaveOperationId, item.creationSaveOperationId);
      assert.equal((await (await eligible(item)).json()).eligible, true);
      const path = ['equipment', { id: item.pieceId }];
      const row = (await read()).workflow.working.equipment.find(
        (e) => e.id === item.pieceId,
      );
      await command('apply', {
        patches: [{ op: 'remove', path }],
        guards: [{ path, value: row }],
      });
      const saved = await command('save'),
        submitted = await command('submit', {
          savedId: saved.savedId,
          reason: 'Isolated approved fixture removal',
        });
      const approval = { caseId: submitted.caseId, selfReviewConfirmed: true };
      if (item === unused) {
        await f.db
          .prepare(
            "UPDATE process_import_retirements SET state='fenced' WHERE transfer_id=?",
          )
          .bind(old)
          .run();
        await command('approve', approval, 422);
        const pending = await read();
        assert(
          pending.versions
            .find((v) => v.id === pending.activeVersionId)
            .equipment.some((e) => e.id === item.pieceId),
        );
        await f.db
          .prepare(
            "UPDATE process_import_retirements SET state='retired' WHERE transfer_id=?",
          )
          .bind(old)
          .run();
      }
      await command('approve', approval);
      const c = await read();
      assert(
        !c.versions
          .find((v) => v.id === c.activeVersionId)
          .equipment.some((e) => e.id === item.pieceId),
      );
      await begin();
    }
  } finally {
    await f.close();
  }
});
