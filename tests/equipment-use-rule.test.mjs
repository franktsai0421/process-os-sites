import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setup } from './piece-calibration-native-fixture.mjs';
import { recoverResetCheckpoint } from '../lib/piece-calibration-checkpoint.mjs';

import { installDispatchHistory } from './equipment-dispatch-history.mjs';

const api = '/api/routine-equipment/workflow?caseMetadata=1';
void test('ordinary approved equipment removal checks structured standards, records and competing approvals', async () => {
  const f = await setup('1', '1', { sparePiece: true });
  try {
    const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
    const state = () =>
      f.db
        .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
        .first();
    const put = async (value) => {
      const bytes = JSON.stringify(value),
        sha256 = createHash('sha256').update(bytes).digest('hex'),
        key = 'state-records/v1/' + sha256 + '.json';
      await bucket.put(key, bytes, {
        httpMetadata: { contentType: 'application/json' },
      });
      return { key, sha256 };
    };
    const get = async (ref) => (await bucket.get(ref.key)).json();
    const root = JSON.parse((await state()).values);
    const manifest = root.__processRecords.values;
    const install = async (values) => {
      const row = await state(),
        envelope = JSON.parse(row.values);
      for (const [key, ref] of Object.entries(values)) {
        if (ref) envelope.__processRecords.values[key] = ref;
        else delete envelope.__processRecords.values[key];
      }
      await f.db
        .prepare(
          'UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?',
        )
        .bind(JSON.stringify(envelope), row.revision)
        .run();
    };
    const master = await get(manifest.routineEquipmentControl);
    const active = master.versions.find((v) => v.id === master.activeVersionId);
    const equipment = await get(active.equipment.__immutableBody);
    const id = 'spare',
      imported = {
        ...equipment.find((r) => r.id === id),
        sourceRow: 99,
        effectiveAt: '2024-01-01',
      };
    assert(imported.enabled);
    const oldEquipment = {
      __immutableBody: await put(
        equipment.map((row) => (row.id === id ? imported : row)),
      ),
    };
    active.equipment = oldEquipment;
    master.pendingReplacements = [
      {
        moduleId: 'fqc',
        itemId: 'obsolete',
        sourceEquipmentId: id,
        targetEquipmentId: 'another',
        status: 'waiting',
      },
    ];
    await install({ routineEquipmentControl: await put(master) });
    const probe = (who = 'frank') =>
      f.request('/api/routine-equipment?deletionCheck=' + id, who);
    async function expectProbe(reason) {
      const r = await probe(),
        p = await r.json();
      assert.equal(r.status, 200, JSON.stringify(p));
      assert.deepEqual(p, { eligible: !reason, reason });
    }
    assert.equal((await probe('viewer')).status, 403);
    await expectProbe(null);
    const baseline = await get(manifest.qualityMasterControl),
      lib = baseline.libraries.fqc;
    const old = lib.versions.find((v) => v.id === lib.activeVersionId);
    const variant = async (fields) => {
      const copy = structuredClone(baseline);
      copy.libraries.fqc.versions.push({
        ...old,
        id: 'past-only',
        status: 'superseded',
        snapshot: {
          __immutableBody: await put({
            items: [{ id: 'check-old', ...fields }],
          }),
        },
      });
      return put(copy);
    };
    const harmless = await variant({
      note: id,
      equipmentId: '',
      equipmentSnapshot: null,
    });
    const used = await variant({ equipmentId: id });
    await install({ qualityMasterControl: used });
    await expectProbe(null); // superseded standard alone
    const historicalId='check-old', standardVersion='past-only';
    const relevantJob={id:'live-job',completion:null,source:{id:historicalId,versionId:standardVersion}};
    const routineRoot={schemaVersion:1,jobs:[relevantJob],cases:[],documents:[]};
    await install({routineFqcControl:await put(routineRoot)});
    await expectProbe('ROUTINE_FQC');
    await install({routineFqcControl:await put({...routineRoot,jobs:[{...relevantJob,completion:{kind:'pass'},source:{...relevantJob.source,versionId:'unavailable-archival-version'}}]})});
    await expectProbe(null);
    await install({routineFqcControl:null});
    await install({ qualityMasterControl: harmless });
    await expectProbe(null);
    for (const [key, reason] of [
      ['iqcMasterControl', 'IQC'],
      ['ipqcCMasterControl', 'IPQC_C'],
      ['ipqcABMasterControl', 'IPQC_AB'],
    ]) {
      const snap = await get(manifest[key]),
        family =
          key === 'ipqcABMasterControl' ? Object.values(snap.scopes)[0] : snap;
      family.versions.push({
        id: 'older',
        status: 'superseded',
        snapshot: {
          __immutableBody: await put({
            items: [{ id: 'retained-check', equipmentId: id }],
          }),
        },
      });
      await install({ [key]: await put(snap) });
      await expectProbe(null);
      family.versions.at(-1).status='pending';
      await install({[key]:await put(snap)});
      await expectProbe(reason);
      await install({ [key]: manifest[key] });
    }
    const empty = { schemaVersion: 1, jobs: [], cases: [], documents: [] };
    const blank = { lines: [], notes: id };
    const flow = (v, prior) => ({
      schemaVersion: 3,
      working: v,
      active: { id: 'closed', content: v },
      saved: null,
      saves: [],
      cases: [{ status: 'approved', content: v, before: prior }],
    });
    const routine = async (iqc, kind) => {
      const source = iqc
        ? { iqc: { equipment: { id } } }
        : { standardSnapshot: { equipmentId: id } };
      const historical = {
        __immutableBody: await put({ lines: [{ source }], notes: '' }),
      };
      if (iqc) {
        const content = { lots: [], inspections: [{ jobId: 'past-job' }] };
        return put({
          schemaVersion: 1,
          calendar: empty,
          cases: [],
          documents: [
            {
              id: 'past-doc',
              kind,
              jobs: [{ id: 'past-job', source }],
              flow: flow(content, { lots: [], inspections: [] }),
            },
          ],
        });
      }
      return put({
        ...empty,
        documents: [{ kind, flow: flow(blank, historical) }],
      });
    };
    const routineUsed = await routine(false, 'report');
    await install({ routineFqcControl: routineUsed });
    await expectProbe(null);
    await install({
      routineFqcControl: null,
      routineIqcControl: await routine(true, 'plan'),
    });
    await expectProbe(null);
    const draftIqc=await get(await routine(true,'plan'));
    draftIqc.documents[0].flow.active.id=null;
    await install({routineIqcControl:await put(draftIqc)});
    await expectProbe('ROUTINE_IQC');
    await install({ routineIqcControl: null });
    const page = {
      documents: [
        {
          id: 'past',
          content: {
            lines: [{ source: { standardSnapshot: { equipmentId: id } } }],
          },
        },
      ],
    };
    await install({
      routineFqcControl: await put({
        ...empty,
        pageDraftLayout: 'page-v1',
        page: {
          baseline: { content: { documents: [] } },
          documentState:{},
          workflow: flow(
            { documents: [] },
            { __immutableBody: await put(page) },
          ),
        },
      }),
    });
    await expectProbe(null);
    await install({
      routineFqcControl: await put({
        ...empty,
        jobs: [
          {
            id: 'orphan',
            source: { id: 'historical', versionId: 'missing-version' },
          },
        ],
      }),
    });
    async function unavailable(module, stage, reason) {
      const response = await probe(),
        data = await response.json();
      assert.equal(response.status, 503);
      assert.equal(data.error, 'EQUIPMENT_REFERENCES_UNVERIFIED');
      assert.equal(data.details.module, module);
      assert.equal(data.details.stage, stage);
      assert.equal(data.details.reason, reason);
      assert.match(data.details.requestId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(
        Object.keys(data.details).sort(),
        [
          'aggregates',
          'bodies',
          'bodiesVerified',
          'checkpoints',
          'module',
          'operation',
          'reason',
          'requestId',
          'stage',
        ].sort(),
      );
    }
    await unavailable('routineFqcControl', 'validate', 'invalid-shape');
    await install({ routineFqcControl: null });
    const broken = await variant({ id: 'quarantined-probe', equipmentId: '' });
    const brokenRoot = await get(broken),
      brokenBody =
        brokenRoot.libraries.fqc.versions.at(-1).snapshot.__immutableBody;
    brokenRoot.libraries.fqc.versions.at(-1).status='draft';
    await install({ qualityMasterControl: await put(brokenRoot) });
    await bucket.put(brokenBody.key, '{"items":[]}');
    await unavailable('qualityMasterControl', 'body', 'digest-mismatch');
    await bucket.delete(brokenBody.key);
    await unavailable('qualityMasterControl', 'body', 'missing-object');
    brokenRoot.libraries.fqc.versions.at(-1).status='superseded';
    await install({qualityMasterControl:await put(brokenRoot)});
    await expectProbe(null); // no live document pins the missing archival body
    await install({ qualityMasterControl: harmless });
    await f.send('operator', { action: 'newPlan', ids: [id] });
    await expectProbe('CALIBRATION');
    const preview = await f.send('frank', { action: 'resetPreview', id: null });
    await f.send('frank', {
      action: 'reset',
      id: null,
      confirm: 'RESET all',
      token: preview.token,
      revision: preview.revision,
    });
    const postReset = await state();
    const ledger = await get(
      JSON.parse(postReset.values).__processRecords.values
        .pieceCalibrationLedger,
    );
    assert.deepEqual(ledger.plans, []);
    await expectProbe(null);
    const archive='piece-calibration/recovery/v1/'+ledger.audit.at(-1).checkpoint+'.json';
    const archiveBytes=await (await bucket.get(archive)).text();
    assert(archiveBytes);
    // Keep real Reset history in place through the ordinary removal approval.
    assert.equal(await (await bucket.get(archive)).text(),archiveBytes);
    const read = async () => (await f.json(api, 'frank')).control;
    let sequence = 0;
    const post = (body, who = 'frank') =>
      f.request(api, who, 'POST', body, { 'X-Process-Expected-Actor': who });
    assert.equal((await post({ action: 'begin' })).status, 200);
    const heavy = await installDispatchHistory(f);
    await expectProbe(null);
    // An archived Reset checkpoint is neither read nor required by ordinary deletion.
    const resetArchive = await (await bucket.get(heavy.lastCheckpoint.key)).text();
    await bucket.delete(heavy.lastCheckpoint.key);
    await expectProbe(null);
    await bucket.put(heavy.lastCheckpoint.key, resetArchive, {
      httpMetadata: { contentType: 'application/json' },
    });
    async function cmd(action, extra = {}) {
      const flow = (await read()).workflow;
      return {
        command: {
          action,
          ...extra,
          operationId: randomUUID(),
          clientId: 'ordinary-removal',
          generation: flow.generation,
          sequence: ++sequence,
          expectedRevision: flow.revision,
        },
      };
    }
    async function send(body, status = 200) {
      const start = performance.now();
      const r = await post(body),
        out = await r.json();
      assert.equal(r.status, status, JSON.stringify(out));
      if (r.status === 200)
        console.info(
          '[equipment-dispatch-workflow]',
          body.command.action,
          Math.round(performance.now() - start),
          'ms',
        );
      return out;
    }
    const path = ['equipment', { id }],
      removal = await cmd('apply', {
        patches: [{ op: 'remove', path }],
        guards: [
          {
            path,
            value: (await read()).workflow.working.equipment.find(
              (e) => e.id === id,
            ),
          },
        ],
      });
    assert.equal((await post(removal, 'viewer')).status, 403);
    await send(removal);
    const liveRoutineUsed=await put({...empty,jobs:[{id:'competing-job',completion:null,source:{standardSnapshot:{equipmentId:id}}}]});
    await install({ routineFqcControl: liveRoutineUsed });
    assert.equal(
      (await send(await cmd('save'), 422)).error,
      'EQUIPMENT_USED_ROUTINE_FQC',
    );
    await install({ routineFqcControl: heavy.records.routineFqcControl });
    const save = await cmd('save'),
      saved = (await send(save)).receipt;
    assert.equal((await send(save)).receipt.savedId, saved.savedId);
    const submit = { reason: 'Remove unused piece', savedId: saved.savedId };
    const pendingStandard=await get(used);
    pendingStandard.libraries.fqc.versions.at(-1).status='draft';
    await install({ qualityMasterControl: await put(pendingStandard) });
    await send(await cmd('submit', submit), 422);
    await install({ qualityMasterControl: heavy.records.qualityMasterControl });
    const review = (await send(await cmd('submit', submit))).receipt;
    const approve = { caseId: review.caseId, selfReviewConfirmed: true };
    const users = await get(manifest.platformUsers);
    const reviewer = users.find((u) => u.id === 'reviewer');
    reviewer.accessOverrides['equipment.approve'] = true;
    reviewer.accessOverrides['approval.approve'] = true;
    await install({ platformUsers: await put(users) });
    const access = '/api/routine-equipment/workflow?permissions=1';
    assert.equal((await f.json(access, 'reviewer')).permissions.approve, true);
    reviewer.accessOverrides['approval.approve'] = false;
    reviewer.accessOverrides['equipment.approve'] = false;
    await install({ platformUsers: await put(users) });
    assert.equal((await f.json(access, 'reviewer')).permissions.approve, false);
    assert.equal(
      (await post(await cmd('approve', approve), 'reviewer')).status,
      403,
    );
    await install({ platformUsers: manifest.platformUsers });

    for (const [ref, module, missing] of [
      [heavy.lastBody, 'ipqcABMasterControl', true],
      [heavy.lastBody, 'ipqcABMasterControl', false],
    ]) {
      const original = await (await bucket.get(ref.key)).text();
      const metadata = { httpMetadata: { contentType: 'application/json' } };
      if (missing) await bucket.delete(ref.key);
      else await bucket.put(ref.key, original.replace('{', '['), metadata);
      const failed = await send(await cmd('approve', approve), 503);
      assert.equal(failed.error, 'EQUIPMENT_REFERENCES_UNVERIFIED');
      assert.equal(failed.details.module, module);
      assert.equal((await read()).workflow.pendingId, review.caseId);
      await bucket.put(ref.key, original, metadata);
    }
    const competitor = JSON.parse((await state()).values);
    competitor.__processRecords.values.routineFqcControl = liveRoutineUsed;
    await f.db
      .prepare('CREATE TABLE reference_competitor(payload TEXT, fired INTEGER)')
      .run();
    await f.db
      .prepare('INSERT INTO reference_competitor VALUES (?,0)')
      .bind(JSON.stringify(competitor))
      .run();
    await f.db
      .prepare(
        'CREATE TRIGGER add_reference BEFORE UPDATE ON shared_state WHEN (SELECT fired FROM reference_competitor)=0 BEGIN UPDATE reference_competitor SET fired=1; UPDATE shared_state SET revision=OLD.revision+1,"values"=(SELECT payload FROM reference_competitor) WHERE id=OLD.id; SELECT RAISE(IGNORE); END',
      )
      .run();
    const conflict = await post(await cmd('approve', approve));
    assert([409, 422].includes(conflict.status), await conflict.text());
    assert.equal((await read()).workflow.pendingId, review.caseId);
    assert.equal(
      (await send(await cmd('approve', approve), 422)).error,
      'EQUIPMENT_USED_ROUTINE_FQC',
    );
    await install({ routineFqcControl: heavy.records.routineFqcControl });
    await send(await cmd('approve', approve));
    assert.equal(await (await bucket.get(archive)).text(),archiveBytes);
    const fresh = await read();
    assert(!fresh.workflow.active.content.equipment.some((e) => e.id === id));
    const history = (
      await f.json(
        '/api/routine-equipment/workflow?versionId=' + active.id,
        'frank',
      )
    ).version;
    assert.deepEqual(
      history.equipment.find((e) => e.id === id),
      imported,
    );
    assert.equal(fresh.catalogRemovals[id], review.caseId);
    const removedState=await state();
    const decoded=await f.load('lib/state-records.ts').decodeRecordValues(bucket,JSON.parse(removedState.values));
    await assert.rejects(recoverResetCheckpoint({
      bucket,id:ledger.audit.at(-1).checkpoint,
      ledger:JSON.parse(decoded.values.pieceCalibrationLedger),
      master:JSON.parse(decoded.values.routineEquipmentControl),
    }),/RESET_CHECKPOINT_UNVERIFIED/);
    assert.deepEqual(await state(),removedState);
    assert.equal(await (await bucket.get(archive)).text(),archiveBytes);
    const finalMaster = await get(
      JSON.parse((await state()).values).__processRecords.values
        .routineEquipmentControl,
    );
    assert.deepEqual(
      finalMaster.versions.find((v) => v.id === active.id).equipment,
      oldEquipment,
    );
    assert.equal((await post({ action: 'begin' })).status, 200);
    const historicRow = { ...imported };
    delete historicRow.sourceRow;
    delete historicRow.effectiveAt;
    const recreate = await send(
      await cmd('apply', {
        patches: [{ op: 'insert', path: ['equipment'], value: historicRow }],
      }),
      422,
    );
    assert.equal(recreate.error, 'ENTITY_ID_RESERVED');
  } finally {
    await f.close();
  }
});

void test('catalog operator removes a disabled approved piece and a separate reviewer approves on mobile', async () => {
  const { chromium } = await import('playwright');
  const f = await setup('1', '1', { sparePiece: true });
  let browser;
  try {
    const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE'),
      db = f.db;
    const row = await db
        .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
        .first(),
      envelope = JSON.parse(row.values);
    const records = envelope.__processRecords.values;
    const users = await (await bucket.get(records.platformUsers.key)).json();
    for (const [user, ops] of [
      [
        'operator',
        [
          'equipment.edit',
          'equipment.save',
          'equipment.delete',
          'equipment.submit',
        ],
      ],
      ['reviewer', ['approval.view', 'approval.approve', 'equipment.approve']],
    ]) {
      const staff = users.find((u) => u.id === user);
      for (const op of ops) staff.accessOverrides[op] = true;
    }
    const raw = JSON.stringify(users),
      sha256 = createHash('sha256').update(raw).digest('hex'),
      key = 'state-records/v1/' + sha256 + '.json';
    await bucket.put(key, raw);
    records.platformUsers = { key, sha256 };
    if ('platformUsers' in envelope) envelope.platformUsers = raw;
    await db
      .prepare(
        'UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?',
      )
      .bind(JSON.stringify(envelope), row.revision)
      .run();
    const read = async () => (await f.json(api, 'frank')).control;
    const post = (body, who) =>
      f.request(api, who, 'POST', body, { 'X-Process-Expected-Actor': who });
    let seq = 0;
    const run = async (action, extra) => {
      const flow = (await read()).workflow,
        r = await post(
          {
            command: {
              action,
              ...extra,
              operationId: randomUUID(),
              clientId: 'fixture-disabled',
              sequence: ++seq,
              generation: flow.generation,
              expectedRevision: flow.revision,
            },
          },
          'frank',
        );
      const body = await r.json();
      assert.equal(r.status, 200, JSON.stringify(body));
      return body.receipt;
    };
    assert.equal((await post({ action: 'begin' }, 'frank')).status, 200);
    const path = ['equipment', { id: 'spare' }, 'enabled'];
    await run('apply', {
      patches: [{ op: 'set', path, value: false }],
      guards: [{ path, value: true }],
    });
    const disabled = await run('save'),
      pending = await run('submit', {
        savedId: disabled.savedId,
        reason: 'Disable unused gauge',
      });
    await run('approve', { caseId: pending.caseId, selfReviewConfirmed: true });
    await installDispatchHistory(f);
    assert.equal((await post({ action: 'begin' }, 'operator')).status, 200);
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    });
    async function pageFor(user, viewport) {
      const ctx = await browser.newContext({
        viewport,
        serviceWorkers: 'block',
      });
      await ctx.addCookies([
        { name: 'process_demo', value: f.cookie(user), url: f.url.origin },
      ]);
      const page = await ctx.newPage();
      page.on('dialog', (d) => d.accept());
      const delayed = process.env.EQUIPMENT_USAGE_SLOW_ARCHIVE === '1';
      page.setDefaultTimeout(delayed ? 45_000 : 10_000);
      if (delayed) {
        await page.route('**/api/routine-equipment**', async (route) => {
          const request = route.request();
          const action =
            request.method() === 'POST' &&
            request.postDataJSON()?.command?.action;
          if (
            !request.url().includes('deletionCheck=') &&
            !['save', 'submit', 'approve'].includes(action)
          )
            return route.continue();
          const response = await route.fetch();
          await new Promise((resolve) => setTimeout(resolve, 21_500));
          return route.fulfill({ response });
        });
      }
      return page;
    }
    const home =
      f.url.origin +
      '/process/?system=quality&view=data&dataTab=quality-routine-equipment';
    const operator = await pageFor('operator', { width: 1280, height: 844 }),
      reviewer = await pageFor('reviewer', { width: 390, height: 844 });
    await operator.goto(home);
    const select = async (page) => {
      for (const kind of ['category', 'subcategory', 'group'])
        await page
          .locator('[data-node-select="' + kind + '"][data-id="' + kind + '"]')
          .click();
    };
    await select(operator);
    const leaf = operator.locator('[data-equipment-delete="spare"]');
    const check = operator.waitForResponse((r) =>
      r.url().includes('deletionCheck=spare'),
    );
    await leaf.click();
    assert.equal((await check).status(), 200);
    await leaf.waitFor({ state: 'detached' });
    const wait = (page, action) =>
      page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' &&
          r.url().includes('/api/routine-equipment/workflow') &&
          r.request().postDataJSON()?.command?.action === action,
      );
    const saving = wait(operator, 'save');
    await operator.locator('#routine-save').click();
    assert.equal((await saving).status(), 200);
    await operator.locator('#routine-submit').click();
    const dialog = operator.locator('dialog.vd-confirm[open]');
    await dialog.locator('textarea').fill('Retire unused gauge');
    const sending = wait(operator, 'submit');
    await dialog.locator('button[type=submit]').click();
    assert.equal((await sending).status(), 200);
    assert(
      (await read()).workflow.active.content.equipment.some(
        (e) => e.id === 'spare',
      ),
    );
    await reviewer.goto(
      f.url.origin +
        '/process/?system=quality&view=approval&approvalTab=quality',
    );
    const approve = reviewer.locator('[data-routine-review=approve]');
    await reviewer
      .locator('[data-overview-count=equipment]')
      .filter({ hasText: /^1$/ })
      .waitFor();
    if (!(await approve.isVisible()))
      await reviewer.locator('[data-review-jump=equipment]').click();
    const removedRows = reviewer.locator('[data-equipment-removals] p');
    assert.equal(await removedRows.count(), 1);
    assert((await removedRows.first().innerText()).includes('Synthetic spare'));
    await approve.click();
    const confirm = reviewer.locator('dialog[open]');
    try {
      await confirm.waitFor({ timeout: 2500 });
    } catch {
      await approve.click();
    }
    const accepting = wait(reviewer, 'approve');
    await confirm.locator('button[type=submit]').click();
    assert.equal((await accepting).status(), 200);
    const latest = await read();
    assert(
      !latest.workflow.active.content.equipment.some((e) => e.id === 'spare'),
    );
    assert(
      latest.workflow.active.content.equipment.some((e) => e.id === 'source'),
    );
    await operator.reload();
    await select(operator);
    assert.equal(
      await operator.locator('[data-equipment-view="spare"]').count(),
      0,
    );
    assert(
      await operator.locator('[data-equipment-view="source"]').isVisible(),
    );
  } finally {
    await browser?.close();
    await f.close();
  }
});
