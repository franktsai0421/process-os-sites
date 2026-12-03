import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../scripts/equipment-save-choice-fixture.mjs';

async function inventory(t) {
  const f = await fixture({hold: ''});
  t.after(() => f.close());
  const model = f.serverControl();
  const row = (id, assetCode, pieceMark, groupId, extra = {}) => ({
    id, assetCode, pieceMark, groupId, unit: '支', enabled: true, confirmed: true,
    calibrationMethod: 'none', ...extra,
  });
  const snapshot = {
    categories: [{id: 'cat', code: 'C01', name: 'One'}, {id: 'cat2', code: 'C02', name: 'Two'}],
    subcategories: [{id: 'sub', categoryId: 'cat', name: 'First'}, {id: 'sub2', categoryId: 'cat2', name: 'Second'}],
    groups: [
      {id: 'grp', categoryId: 'cat', subcategoryId: 'sub', name: 'Plain group'},
      {id: 'duplicate', categoryId: 'cat', subcategoryId: 'sub', nameVi: 'Đồng hồ'},
      {id: 'duplicate', categoryId: 'cat2', subcategoryId: 'sub2', nameZh: '第二名稱'},
      {id: 'legacy', categoryCode: 'C02', subcategory: 'Second', name: 'Legacy group'},
    ],
    equipment: [
      row('legacy-row', 'A10', '1', 'legacy'),
      row('cross-linked', 'A2', '10', 'duplicate', {categoryId: 'cat', subcategoryId: 'sub', nameZh: '測具'}),
      row('direct', 'A2', '2', 'grp', {categoryId: 'cat2', subcategoryId: 'sub2', enabled: false, photoId: 'a'.repeat(64), photoHidden: true}),
      row('outside', 'A3', '1', 'grp', {categoryId: 'cat', subcategoryId: 'sub'}),
    ],
    issues: [],
  };
  model.workflow.working = snapshot;
  Object.assign(model.versions[0], structuredClone(snapshot), {snapshot: structuredClone(snapshot)});
  for (const status of ['approved', 'superseded']) {
    const version = structuredClone(snapshot);
    version.equipment = [row(status, 'A1', '1', 'duplicate')];
    model.versions.push({...version, id: status, number: status === 'approved' ? 2 : 1, status, history: []});
  }
  model.activeVersionId = 'approved';
  f.p.install(model);
  f.p.render();
  const select = (selector, value, type) => {
    const node = f.host.querySelector(selector);
    assert.ok(node, selector);
    node.value = value;
    node.dispatchEvent({type, target: node});
  };
  return {
    f,
    filter: (kind, id) => {
      const selector = `[data-node-select="${kind}"][data-id="${id}"]`;
      const node = f.host.querySelector(selector);
      assert.ok(node, selector);
      node.click();
    },
    search: value => select('#routine-search', value, 'input'),
    version: id => select('#routine-version-select', id, 'change'),
    rows: () => f.host.querySelectorAll('[data-equipment-select]').map(node => node.dataset.equipmentSelect),
  };
}

test('equipment scope matches direct parents and all normalized group links, retaining natural order and inactive rows', async t => {
  const {f, filter, rows} = await inventory(t);
  const scoped = ['direct', 'cross-linked', 'legacy-row'];
  filter('category', 'cat2');
  assert.deepEqual(rows(), scoped);
  filter('subcategory', 'sub2');
  assert.deepEqual(rows(), scoped);
  const inactive = f.host.querySelector('[data-equipment-select="direct"]');
  assert.match(inactive.textContent, /未啟用/);
  assert.equal(inactive.querySelector('img'), null);
  filter('group', 'legacy');
  assert.deepEqual(rows(), ['legacy-row']);
  filter('group', 'duplicate');
  assert.deepEqual(rows(), ['cross-linked']);
  assert.equal(f.calls.length, 0);
});

test('global search uses the first raw group label and only the displayed version', async t => {
  const {f, filter, search, version, rows} = await inventory(t);
  filter('category', 'cat2');
  filter('subcategory', 'sub2');
  filter('group', 'legacy');
  search('DONG HO');
  assert.deepEqual(rows(), ['cross-linked']);
  search('第二名稱');
  assert.deepEqual(rows(), []);
  search('測具');
  assert.deepEqual(rows(), ['cross-linked']);
  search('');
  assert.deepEqual(rows(), ['legacy-row']);
  search('dong ho');
  for (const status of ['approved', 'superseded', 'draft']) {
    version(status);
    assert.deepEqual(rows(), [status === 'draft' ? 'cross-linked' : status]);
  }
  assert.equal(f.calls.length, 0);
});

test('opening an issue keeps its matching group-name search and locates the item on page two', async t => {
  const {f, search, rows} = await inventory(t);
  const draft = f.p.working;
  draft.groups.push({id: 'other-group', categoryId: 'cat2', subcategoryId: 'sub2', name: 'Đồng hồ'});
  for (let i = 1; i <= 20; i++) {
    draft.equipment.push({id: `prior-${i}`, assetCode: 'A1', pieceMark: String(i), groupId: 'other-group', enabled: true});
  }
  draft.issues.push({id: 'issue', equipmentId: 'cross-linked', type: 'Synthetic check'});
  f.p.render();
  search('dong ho');
  assert.equal(rows().length, 20);
  assert.ok(!rows().includes('cross-linked'));
  f.host.querySelector('[data-jump-issue="0"]').click();
  assert.equal(f.p.editId, 'cross-linked');
  assert.equal(f.host.querySelector('#routine-search').value, 'dong ho');
  assert.deepEqual(rows(), ['cross-linked']);
});
