const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {fixture} = require('../scripts/ipqc-c-operation-fixture.cjs');

const source = fs.readFileSync('public/process/ipqc-c.js', 'utf8');
const start = source.indexOf('  function expandEntry(');
const end = source.indexOf('  async function read(preserve', start);
assert(start > 0 && end > start);
const expandEntry = vm.runInNewContext(source.slice(start, end) + ';expandEntry', {
  copy: structuredClone, Error, Object, Array,
});
const snapshot = {errors: [], items: [], issues: [{code: 'example'}]};
const version = {id: 'initial', status: 'approved', number: 1, revision: 1, history: [], snapshot, issues: snapshot.issues};
const control = {schemaVersion: 1, activeVersionId: version.id, versions: [version],
  source: null, issues: [], reservedErrorCodes: [], reservedItemCodes: []};

test('complete C entry has equivalent negotiated and legacy bodies, including mirrored fields', async t => {
  const f = await fixture({ipqcCMasterControl: JSON.stringify(control)});
  t.after(() => f.close());
  const route = f.load('app/api/ipqc-c/route.ts');
  const get = (negotiated, who = 'editor') => route.GET(new Request('http://fixture/api/ipqc-c?caseMetadata=1', {
    headers: {...f.sessions[who], ...(negotiated ? {'X-IPQC-C-Entry-Wire': '1'} : {})},
  }));
  assert.equal((await (await get(true)).json()).wireVersion, undefined);
  await f.begin('ipqc-c');
  const raw = await (await get(false)).json();
  const wire = await (await get(true)).json();
  assert.equal(wire.wireVersion, 1);
  assert.equal(wire.control.versions[0].issues.__liveContent, 'working#issues');
  const entry = expandEntry(wire);
  assert.deepEqual(JSON.parse(JSON.stringify(entry)), raw);
  const flow = entry.control.workflow;
  flow.working.issues[0].code = 'changed';
  assert.equal(flow.active.content.issues[0].code, 'example');
  assert.equal(entry.control.versions[0].issues[0].code, 'example');

  for (const token of ['missing', 'working#issues', 'working#issues#other', 12]) {
    const invalid = await (await get(true)).json();
    invalid.control.workflow.working = {__liveContent: token};
    assert.throws(() => expandEntry(invalid), /INVALID_WORKFLOW_RESPONSE/);
  }
  assert.equal((await get(true, 'no-view')).status, 403);
});

test('conditional Save comparison keeps fresh C access, fetches the full body after any state revision change', async t => {
  const f = await fixture({ipqcCMasterControl: JSON.stringify(control)});
  t.after(() => f.close());
  await f.begin('ipqc-c');
  const first = await f.read('ipqc-c');
  const query = '?caseMetadata=1&compact=1&since=state:' + first.revision;
  const read = (who, status) => f.call('ipqc-c/workflow', 'GET', undefined, who, status, query);
  const unchanged = await read('editor', 200);
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchanged.permissions.edit, true);
  assert.equal(unchanged.workflow, undefined);
  assert.equal((await read('viewer', 200)).permissions.edit, false);
  await read('no-view', 403);
  f.db.prepare('UPDATE shared_state SET revision = revision + 1 WHERE id = 1').run();
  const fresh = await read('editor', 200);
  assert.equal(fresh.unchanged, undefined);
  assert.equal(fresh.revision, first.revision + 1);
  assert.deepEqual(fresh.workflow, first.workflow);
});
