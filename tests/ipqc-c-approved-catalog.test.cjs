const assert = require('node:assert/strict');
const test = require('node:test');
const masterFixture = require('../scripts/test-master-page-runtime.cjs');

const approvedProduct = {
  id: 'synthetic-product', line: 'C', code: 'APPROVED-C', name: 'Approved product', stages: ['C-1'],
};

for (const records of [false, true]) {
  test('IPQC-C uses both approved page owners for display, creation and validation, ' +
    (records ? 'records-v1' : 'inline'), async t => {
    const f = await masterFixture(records);
    t.after(() => f.close());
    const master = structuredClone(f.root);
    master.active['C.catalog'].products = [approvedProduct];
    master.versions.find(v => v.scope === 'C.catalog').snapshot = structuredClone(master.active['C.catalog']);
    master.active.C = {
      products: [{...approvedProduct, code: 'RETIRED-C', stages: ['C-OLD']}],
      lines: [{code: 'C', stages: [{code: 'C-OLD', name: 'Retired stage'}]}],
    };
    const empty = {schemaVersion: 1, activeVersionId: 'initial', reservedErrorCodes: [], reservedItemCodes: [],
      source: null, issues: [], versions: [{id: 'initial', status: 'approved', number: 1, revision: 1,
        snapshot: {errors: [], items: []}, baseVersionId: null, history: []}]};
    const setup = {...f.values, ipqcCMasterControl: JSON.stringify(empty)};
    await f.install({...setup, masterDataControl: JSON.stringify(master)});
    async function request(endpoint, body, who = 'writer') {
      const method = body ? 'POST' : 'GET';
      const response = await f.load('app/api/' + endpoint + '/route.ts')[method](
        new Request(f.base + '/api/' + endpoint + '?caseMetadata=1', {method,
          headers: {cookie: f.cookies[who], origin: f.base, 'content-type': 'application/json'},
          ...(body ? {body: JSON.stringify(body)} : {})}));
      return {status: response.status, body: await response.json()};
    }

    const before = f.metrics();
    const data = await request('ipqc-c');
    assert.equal(data.status, 200);
    assert.deepEqual(data.body.catalog.products.map(p => [p.code, p.stages]), [['APPROVED-C', ['C-1']]]);
    assert.deepEqual(data.body.catalog.stages.map(s => s.code), ['C-1']);
    assert.deepEqual(f.metrics(), before);

    const workflow = 'ipqc-c/workflow';
    const begin = await request(workflow, {action: 'begin'});
    assert.equal(begin.status, 200, begin.body.error);
    let control = begin.body.control;
    async function run(action, extra, who) {
      const result = await request(workflow, {command: f.command(control, action, {
        expectedRevision: control.workflow.revision, ...extra,
      })}, who);
      if (result.status === 200) control = result.body.control;
      return result;
    }
    const create = (productCode, stageCode) => ({
      moduleAction: 'create-error', input: {productCode, stageCode, code: 'SYN-ERR', name: 'Synthetic error'},
    });
    const beforeReject = f.metrics();
    const rejected = await run('apply', create('RETIRED-C', 'C-OLD'));
    assert.equal(rejected.status, 422);
    assert.equal(rejected.body.error, 'PRODUCT_STAGE_INVALID');
    const localReject = await run('save', {localChanges: [
      {...create('APPROVED-C', 'C-OLD'), localId: 'local-rejected'},
    ]});
    assert.equal(localReject.status, 422);
    assert.equal(localReject.body.error, 'PRODUCT_STAGE_INVALID');
    assert.deepEqual(f.metrics(), beforeReject);

    const created = await run('apply', create('APPROVED-C', 'C-1'));
    assert.equal(created.status, 200, created.body.error);
    const item = await run('apply', {moduleAction: 'create-item', input: {
      errorId: control.workflow.working.errors[0].id,
      item: {standard: 'Synthetic standard', description: 'Inspect synthetic item',
        standardEnabled: true, rule: {cadence: 'batch', batchKind: 'fixed_count', fixedCount: '3'}},
    }});
    assert.equal(item.status, 200, item.body.error);
    const saved = await run('save', {});
    assert.equal(saved.status, 200, saved.body.error);
    assert.equal(control.workflow.saved.content.items[0].standard, 'Synthetic standard');
    const submit = f.command(control, 'submit', {
      savedId: control.workflow.saved.id, expectedRevision: control.workflow.revision, reason: 'Synthetic review',
    });
    const submission = await request(workflow, {command: submit});
    assert.equal(submission.status, 200, submission.body.error);
    control = submission.body.control;
    const invalidLines = structuredClone(master);
    invalidLines.versions.find(v => v.scope === 'LINES').status = 'pending';
    async function replaceMaster(root) {
      const current = await f.core.readState();
      await f.install({...current.values, masterDataControl: JSON.stringify(root)}, current.revision + 1);
    }
    await replaceMaster(invalidLines);
    const beforeReplay = f.metrics();
    const replay = await request(workflow, {command: submit});
    assert.equal(replay.status, 200, replay.body.error);
    assert.deepEqual(replay.body.receipt, submission.body.receipt);
    assert.deepEqual(f.metrics(), beforeReplay);
    const withdrawn = await run('withdraw', {caseId: control.workflow.pendingId, reason: 'Synthetic withdrawal'});
    assert.equal(withdrawn.status, 200, withdrawn.body.error);
    const beforeInvalidSubmit = f.metrics();
    const invalidSubmit = await run('submit', {savedId: submit.savedId, reason: 'Synthetic check'});
    assert.equal(invalidSubmit.status, 409);
    assert.equal(invalidSubmit.body.error, 'MASTER_EFFECTIVE_BASELINE_CONFLICT');
    assert.deepEqual(f.metrics(), beforeInvalidSubmit);
    await replaceMaster(master);
    const resubmitted = await run('submit', {savedId: submit.savedId, reason: 'Synthetic resubmission'});
    assert.equal(resubmitted.status, 200, resubmitted.body.error);
    const approval = await run('approve', {caseId: control.workflow.pendingId, reason: 'Synthetic approval'}, 'reviewer');
    assert.equal(approval.status, 200, approval.body.error);

    for (const scope of ['C.catalog', 'LINES']) {
      const invalid = structuredClone(master);
      invalid.versions.find(v => v.scope === scope).status = 'pending';
      await f.install({...setup, masterDataControl: JSON.stringify(invalid)});
      const beforeFault = f.metrics();
      const result = await request('ipqc-c');
      assert.equal(result.status, 503, scope);
      assert.equal(result.body.catalog, undefined);
      assert.deepEqual(f.metrics(), beforeFault);
    }
    const legacy = {active: {C: master.active.C}};
    await f.install({...setup, masterDataControl: JSON.stringify(legacy)});
    const old = await request('ipqc-c');
    assert.equal(old.status, 200);
    assert.deepEqual(old.body.catalog.products.map(p => p.code), ['RETIRED-C']);
    assert.deepEqual(old.body.catalog.stages.map(s => s.code), ['C-OLD']);
  });
}
