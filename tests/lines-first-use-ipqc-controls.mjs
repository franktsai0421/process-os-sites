import assert from 'node:assert/strict';

// Separate synthetic catalog with a full-route control alongside the original restricted group.
export function seedCompleteRoutes(root) {
  const next = structuredClone(root);
  for (const scope of ['AB', 'C']) {
    const content = next.active[scope];
    for (const line of content.lines) {
      const stages = line.stages.map(s => s.code);
      const group = {id: 'full-group-' + line.code, line: line.code, name: 'ALL', defaultStages: stages};
      const product = {id: 'full-product-' + line.code, code: line.code + '-FULL', name: 'Full route ' + line.code,
        category: 'ALL', line: line.code, unit: 'pcs', routeMode: 'exception', stages: [...stages]};
      content.categoryGroups.push(group);
      content.products.push(product);
    }
    const flow = next.workflowScopes[scope];
    flow.active.content = structuredClone(content);
    flow.working = structuredClone(content);
    next.versions.find(v => v.id === flow.active.id).snapshot = structuredClone(content);
  }
  return next;
}
const errorId = (line, full) => 'retained-quality-' + line + (full ? '-full' : '-restricted');
const errorName = id => 'Original ' + id;
function versions(id, errors) {
  const base = {id, number: 1, revision: 1, status: 'approved', baseVersionId: null,
    createdAt: '2026-10-20T10:00:00Z', updatedAt: '2026-10-20T11:00:00Z',
    creatorId: 'quality-fixture', creatorName: 'Quality fixture', history: [], snapshot: {errors, items: []}};
  return [base, {...structuredClone(base), id: id + '-draft', number: 2, status: 'draft', baseVersionId: id}];
}
export function seedFirstUseIpqcControls(values, {full = false} = {}) {
  const scopes = {}, cErrors = [];
  for (const complete of full ? [false, true] : [false]) {
    for (const line of ['A', 'B', 'C']) {
      const group = complete ? 'ALL' : 'G', stageCode = line + '-CUT', id = errorId(line, complete);
      const common = {id, code: id.toUpperCase(), stageCode, name: errorName(id), deleted: false};
      if (line === 'C') {
        cErrors.push({...common, productCode: complete ? 'C-FULL' : 'C1', note: '', reason: 'Original synthetic record'});
      } else {
        const activeVersionId = 'quality-' + line + '-' + group;
        scopes[line + ':' + group] = {line, group, activeVersionId,
          versions: versions(activeVersionId, [{...common, line, group, sourceRows: []}])};
      }
    }
  }
  const base = {schemaVersion: 1, reservedErrorCodes: [], reservedItemCodes: [], source: null};
  return {...values, ipqcABMasterControl: JSON.stringify({...base, scopes}),
    ipqcCMasterControl: JSON.stringify({...base, activeVersionId: 'quality-C', versions: versions('quality-C', cErrors)})};
}

export async function checkIpqcStageControls({page, origin, expected, full = false}) {
  const writes = [], observed = {};
  const track = req => {
    if (/^\/api\/ipqc-(ab|c)(\/|$)/.test(new URL(req.url()).pathname) && !['GET','HEAD'].includes(req.method())) writes.push(req.method());
  };
  const visit = async suffix => {
    await page.goto(origin + '/process/?system=quality&view=data&dataTab=quality-ipqc-' + suffix);
    assert.equal(new URL(page.url()).origin, origin);
  };
  const options = select => select.locator('option').evaluateAll(nodes => nodes.filter(o=>o.value).map(o => ({code:o.value,label:o.textContent.trim()})));
  page.on('request', track);
  try {
    await visit('ab');
    const lines = page.locator('#ipqcab-line'), groups = page.locator('#ipqcab-group'), stages = page.locator('#ipqcab-stage');
    await lines.waitFor();
    assert.deepEqual((await options(lines)).map(o=>o.code), ['A','B']);
    for (const line of ['A','B']) {
      const group = full ? 'ALL' : 'G', id = errorId(line, full);
      // A real scope change refreshes its permission receipt asynchronously. Selecting a
      // stage before that receipt has been accepted would interrupt the scope change.
      const create = page.locator('#ipqcab-add-error');
      await create.waitFor();
      if (await lines.inputValue() !== line) {
        await lines.selectOption(line);
        await create.waitFor();
      }
      if (await groups.inputValue() !== group) {
        await groups.selectOption(group);
        await create.waitFor();
      }
      const displayed = await options(stages);
      assert.deepEqual(displayed, expected[line].map(s=>({code:s.code,label:s.code + ' · ' + s.name})));
      for (const stage of expected[line]) {
        if (await stages.inputValue() !== stage.code) await stages.selectOption(stage.code);
        await page.locator('#ipqcab-add-error').click();
        assert.equal(await page.locator('#ab-error-name').isEditable(), true);
        assert.equal(await stages.inputValue(), stage.code);
        assert.equal(await page.locator('#ab-error-name').inputValue(), '');
        await page.locator('[data-ab-close]').first().click();
      }
      if (await stages.inputValue() !== line + '-CUT') await stages.selectOption(line + '-CUT');
      await page.locator('[data-ab-edit-error="' + id + '"]').click();
      assert.equal(await page.locator('#ab-error-name').isEditable(), true);
      assert.equal(await page.locator('#ab-error-name').inputValue(), errorName(id));
      assert.equal(await stages.inputValue(), line + '-CUT');
      await page.locator('[data-ab-close]').first().click();
      observed[line] = {group, selected: await stages.inputValue(), errorId:id,
        stages:displayed.map(({code,label})=>({code,name:label.slice((code + ' · ').length)}))};
    }
    await visit('c');
    const product = full ? 'C-FULL' : 'C1', id = errorId('C',full);
    await page.locator('[data-ipqcc-product="' + product + '"]').click();
    const cards = page.locator('[data-ipqcc-stage]');
    const displayedC = await cards.evaluateAll(nodes=>nodes.map(n => ({code:n.dataset.ipqccStage,name:n.querySelector('small').textContent})));
    assert.deepEqual(displayedC, expected.C);
    const editor = page.locator('#ipqcc-editor');
    async function context(stage) {
      assert.deepEqual(await editor.locator('.ipqcc-editor-context code').allTextContents(), [product,stage.code]);
      assert.equal(await editor.locator('.ipqcc-editor-context span').nth(1).textContent(), stage.name);
      assert.equal(await editor.locator('[name="name"]').isEditable(), true);
    }
    for (const stage of expected.C) {
      await page.locator('[data-ipqcc-stage="' + stage.code + '"]').click();
      await page.locator('[data-ipqcc-add="error"]').click();
      await context(stage);
      assert.equal(await editor.locator('[name="name"]').inputValue(), '');
      await page.locator('#ipqcc-close').click();
    }
    const original = expected.C.find(s => s.code === 'C-CUT');
    await page.locator('[data-ipqcc-stage="C-CUT"]').click();
    await page.locator('[data-ipqcc-edit-error="' + id + '"]').click();
    await context(original);
    assert.equal(await editor.locator('[name="name"]').inputValue(), errorName(id));
    await page.locator('#ipqcc-close').click();
    observed.C = {product, selected: original.code, errorId:id, stages:displayedC};
    assert.deepEqual(writes, [], 'opening and canceling forms must not send any quality write');
    return observed;
  } finally { page.off('request', track); }
}
