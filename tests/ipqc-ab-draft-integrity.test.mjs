import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import test from 'node:test';

const {fixture} = createRequire(import.meta.url)('../scripts/quality-replacement-preview-fixture.cjs');
const moduleQuery = '&module=1';
const groupQuery = '&scope=A%3AG';
const endpoint = 'ipqc-ab/workflow';
const writeQuery = '?module=1&caseMetadata=1';
const master = {active: {AB: {
  products: [{code: 'P1', name: 'Synthetic', line: 'A', category: 'G', stages: ['A-CUT']}],
  lines: [{code: 'A', stages: [{code: 'A-CUT', name: 'Cut'}]}],
  categoryGroups: [{line: 'A', name: 'G', defaultStages: ['A-CUT']}],
}}};

async function setup(t) {
  const f = await fixture({masterDataControl: JSON.stringify(master)}, {includeIPQCC: true});
  t.after(() => f.close());
  await f.begin('ipqc-ab', 'editor', 200, groupQuery);
  await f.command('ipqc-ab', 'apply', {moduleAction: 'create-error',
    input: {stageCode: 'A-CUT', code: 'SYN', name: 'Synthetic error'}}, 'editor', 200, groupQuery);
  const errors = (await f.read('ipqc-ab', 'editor', groupQuery)).control.workflow.working.errors;
  await f.command('ipqc-ab', 'apply', {moduleAction: 'create-item',
    input: {errorId: errors[0].id, item: {standard: 'Initial standard'}}}, 'editor', 200, groupQuery);
  await f.begin('ipqc-ab', 'editor', 200, moduleQuery);

  const group = (await f.read('ipqc-ab', 'editor', groupQuery)).control;
  const itemId = group.workflow.working.items[0].id;
  const read = (actor = 'editor') => f.read('ipqc-ab', actor, moduleQuery);
  const post = (command, actor = 'editor', status = 200) =>
    f.call(endpoint, 'POST', {command}, actor, status, writeQuery);
  const action = (name, fields, actor = 'editor', status = 200) =>
    f.command('ipqc-ab', name, fields, actor, status, moduleQuery);
  let sequence = 0;
  async function prepare(actor, name, fields) {
    const basis = await read(actor);
    return {action: name, operationId: randomUUID(), clientId: 'synthetic-' + actor,
      sequence: ++sequence, generation: basis.control.workflow.generation,
      expectedRevision: basis.control.workflow.revision, ...fields,
      input: {stateRevision: basis.revision, ...fields.input}};
  }
  function saveField(actor, field, before, value) {
    const path = ['items', {id: itemId}, field];
    return prepare(actor, 'save', {moduleAction: 'save-local-v1', input: {scopes: [{
      scope: 'A:G', generation: group.workflow.generation, baseId: group.activeVersionId,
      changes: [{patches: [{op: 'set', path, value}], guards: [{path, value: before}]}],
    }]}});
  }
  return {f, read, post, action, prepare, saveField};
}

void test('two signed editors retain peer changes across stale revision, field conflict and account switch', async t => {
  const {f, read, post, saveField} = await setup(t);
  assert.notEqual(f.sessions.editor.Cookie, f.sessions['ab-only'].Cookie);
  const prepareMine = () => saveField('editor', 'standard', 'Initial standard', 'Editor A');
  const staleSave = await prepareMine();
  const peerSave = await saveField('ab-only', 'standard', 'Initial standard', 'Editor B');
  const peer = await post(peerSave, 'ab-only');
  assert.equal(peer.control.workflow.saved.actor.id, 'preview-ab-only');
  const afterPeer = f.snapshot();
  const stale = await post(staleSave, 'editor', 409);
  assert.equal(stale.error, 'DRAFT_REVISION_CHANGED_RECONFIRM');
  assert.deepEqual(f.snapshot(), afterPeer);

  const refreshed = await prepareMine();
  const conflict = await post(refreshed, 'editor', 409);
  assert.equal(conflict.error, 'DEPENDENCY_CHANGED_RECONFIRM');
  assert.deepEqual(f.snapshot(), afterPeer);
  const switched = await f.load('app/api/ipqc-ab/workflow/route.ts').POST(new Request(
    'http://fixture/api/' + endpoint + writeQuery, {method: 'POST',
      headers: {...f.sessions.editor, 'X-Process-Expected-Actor': 'preview-ab-only'},
      body: JSON.stringify({command: refreshed})}));
  assert.equal(switched.status, 403);
  assert.equal((await switched.json()).error, 'ACCOUNT_CHANGED_REOPEN_REQUIRED');
  assert.deepEqual(f.snapshot(), afterPeer);

  const separateField = await saveField('editor', 'methodText', '', 'Editor A method');
  const merged = await post(separateField);
  const reopened = (await read('ab-only')).control.workflow.saved;
  assert.deepEqual(reopened, merged.control.workflow.saved);
  assert.equal(reopened.actor.id, 'preview-editor');
  const item = reopened.content.scopes['A:G'].items[0];
  assert.equal(item.standard, 'Editor B');
  assert.equal(item.methodText, 'Editor A method');
});

void test('duplicate submission retains one pending case and a new review preserves the withdrawn snapshot', async t => {
  const {f, read, post, action, prepare, saveField} = await setup(t);
  const changed = await post(await saveField('editor', 'standard', 'Initial standard', 'Changed standard'));
  const saved = (await read()).control.workflow.saved;
  assert.deepEqual(saved, changed.control.workflow.saved);
  assert.equal(saved.content.scopes['A:G'].items[0].standard, 'Changed standard');

  const fields = {savedId: saved.id, reason: 'Synthetic review'};
  const submit = await prepare('editor', 'submit', fields);
  const firstCase = (await post(submit)).receipt.caseId;
  const accepted = f.snapshot();
  assert.equal((await post(submit)).receipt.caseId, firstCase);
  assert.deepEqual(f.snapshot(), accepted);
  const duplicate = await action('submit', fields, 'editor', 409);
  assert.equal(duplicate.error, 'PENDING_LOCKED');
  assert.deepEqual(f.snapshot(), accepted);
  const pending = (await read()).control.workflow;
  assert.equal(pending.cases.length, 1);
  assert.equal(pending.pendingId, firstCase);

  await action('withdraw', {caseId: firstCase, reason: 'Synthetic withdrawal'});
  const secondCase = (await action('submit', fields)).receipt.caseId;
  assert.notEqual(secondCase, firstCase);
  await action('approve', {caseId: secondCase}, 'reviewer');
  const root = JSON.parse((await f.core.readState()).values.ipqcABMasterControl);
  const workflow = root.moduleDraft.workflow;
  assert.equal(workflow.pendingId, null);
  assert.deepEqual(workflow.cases.map(c => [c.id, c.status]), [[firstCase, 'withdrawn'], [secondCase, 'approved']]);
  for (const entry of workflow.cases) assert.deepEqual(entry.content, saved.content);
  assert.equal(workflow.cases[1].result.actor.id, 'preview-reviewer');
  const group = root.scopes['A:G'];
  assert.deepEqual(group.versions.find(v => v.id === group.activeVersionId).snapshot, saved.content.scopes['A:G']);
});
