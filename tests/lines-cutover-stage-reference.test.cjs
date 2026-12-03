const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const test = require('node:test');
const {prepare} = require('../scripts/prepare-master-page-candidate.cjs');
const fixture = require('../scripts/test-master-page-runtime.cjs');

function catalog(codes, explicitIds) {
  const id = (kind, line) => explicitIds ? {id: kind + '-' + line} : {};
  return {
    products: codes.map(line => ({...id('product', line), code: line + '1', name: 'Product ' + line,
      category: 'Shared group', line, stages: [line + '-CUT'], routeMode: 'group'})),
    categoryGroups: codes.map(line => ({...id('group', line), name: 'Shared group', line, defaultStages: [line + '-CUT']})),
    lines: codes.map(line => ({code: line, name: line, stages: [{code: line + '-CUT', name: 'Stage ' + line}]}))
  };
}

function legacyRoot(f, explicitIds) {
  const active = {AB: catalog(['A', 'B'], explicitIds), C: catalog(['C'], explicitIds), PROCESS: {}};
  const versions = Object.entries(active).map(([scope, snapshot]) => ({
    id: 'original-' + scope, scope, status: 'approved', number: 1, revision: 0,
    creatorId: 'fixture', creatorName: 'Fixture', createdAt: '', updatedAt: '', history: [], snapshot
  }));
  const {createSharedDraft} = f.load('lib/shared-draft.ts');
  const workflowScopes = Object.fromEntries(['AB', 'C'].map(scope => [scope,
    createSharedDraft('master:' + scope, active[scope], 'original-' + scope, 'former-' + scope)]));
  return {active, versions, workflowScopes};
}

async function prepareRoot(f, root) {
  const {stableDraftJSON} = f.load('lib/shared-draft.ts');
  const pins = {revision: 10, rootDigest: createHash('sha256').update(stableDraftJSON(root)).digest('hex'),
    versions: {AB: 'original-AB', C: 'original-C', PROCESS: 'original-PROCESS'}};
  return (await prepare({source: {revision: 10, root}, pins, outstandingOperations: []})).root;
}

function requestContext(f) {
  const api = f.load('app/api/master/stage-reference/route.ts');
  const {visibleStageReferences} = f.load('lib/master-stage-reference-response.ts');
  const {stageReferences} = f.load('lib/master-stage-references.ts');
  const values = root => ({...f.values, masterDataControl: JSON.stringify(root)});
  const request = (url, who = 'writer') => new Request(new URL(url, f.base), {headers: {cookie: f.cookies[who]}});
  const get = async (query, who) => {
    const res = await api.GET(request('/api/master/stage-reference?' + query, who));
    return {status: res.status, body: await res.json()};
  };
  const links = async (root, line) => {
    const scope = line === 'C' ? 'C' : 'AB';
    const impact = stageReferences(values(root), [line + '-CUT']);
    const response = await visibleStageReferences(request('/api/master/workflow?scope=' + scope), impact, scope);
    return Array.from(response.references, row => {
      // The old editor opens this fragment in a new tab; the reader decodes it
      // only once before making its fresh, signed GET.
      const href = new URL(row.resolveUrl + '#stage-reference=' + encodeURIComponent(row.detailQuery), f.base);
      assert.equal(href.searchParams.get('dataTab'), scope);
      const query = new URLSearchParams(decodeURIComponent(href.hash.slice('#stage-reference='.length)));
      assert.equal(query.get('source'), row.source);
      return {line, query};
    });
  };
  return {values, get, links};
}

// Compare independently identified business fields rather than accepting any
// 200 for a reused label. The groups share a name across all three lines.
function assertExactSource(result, entry, productName = 'Product ' + entry.line) {
  const {line, query} = entry;
  assert.equal(result.status, 200, String(query) + ' ' + JSON.stringify(result.body));
  const {reference, record, moduleURL} = result.body;
  assert.equal(reference.stage, line + '-CUT');
  assert.equal(reference.kind, query.get('kind'));
  assert.equal(reference.source, query.get('source'));
  assert.equal(reference.recordId, query.get('recordId'));
  assert.equal(record.id, query.get('recordId'));
  assert.equal(reference.id, reference.kind === 'product-route' ? line + '1' : query.get('recordId'));
  assert.equal(record.line, line);
  assert.deepEqual(record.stages, [line + '-CUT']);
  assert.equal(moduleURL, '/process/?system=process&view=data&dataTab=' + (line === 'C' ? 'C' : 'AB'));
  if (reference.kind === 'product-route') {
    assert.equal(record.code, line + '1');
    assert.equal(record.name, productName);
  } else {
    assert.equal(reference.kind, 'group-route');
    assert.equal(record.name, 'Shared group');
  }
}

for (const records of [false, true]) {
  const storage = records ? 'immutable records' : 'inline';
  for (const explicitIds of [false, true]) {
    test(storage + ' preserves issued A/B/C active and working URLs with ' + (explicitIds ? 'explicit' : 'absent') + ' IDs', async t => {
      const f = await fixture(records); t.after(() => f.close());
      const {values, get, links} = requestContext(f);
      const original = legacyRoot(f, explicitIds);
      const candidate = await prepareRoot(f, original);
      await f.install(values(original), 10);
      const old = [];
      for (const line of ['A', 'B', 'C']) {
        const entries = await links(original, line);
        const part = line === 'C' ? 'C' : 'AB';
        assert.equal(entries.length, 4);
        const expected = ['active', 'working'].flatMap(state => ['group-route', 'product-route']
          .map(kind => 'master:' + state + ':' + part + '/' + kind));
        assert.deepEqual(new Set(entries.map(({query}) => query.get('source') + '/' + query.get('kind'))), new Set(expected));
        for (const entry of entries) assertExactSource(await get(entry.query), entry);
        old.push(...entries);
      }
      await f.install(values(candidate), 11);
      for (const entry of old) assertExactSource(await get(entry.query), entry);
      for (const line of ['A', 'B', 'C']) {
        const current = await links(candidate, line);
        assert.equal(current.length, 2, 'current deletion evidence must exclude the former working copy');
        assert.ok(current.every(({query}) => query.get('source').startsWith('master:active:')));
      }
    });
  }

  test(storage + ' resolves a pinned source without an old workflow across a real catalog approval', async t => {
    const f = await fixture(records); t.after(() => f.close());
    const {values, links, get} = requestContext(f);
    const original = legacyRoot(f, false);
    delete original.workflowScopes.C;
    const candidate = await prepareRoot(f, original);
    await f.install(values(original), 10);
    const issued = await links(original, 'C');
    assert.equal(issued.length, 2);
    assert.ok(issued.every(entry => entry.query.get('source') === 'master:active:C'));
    for (const entry of issued) assertExactSource(await get(entry.query), entry);
    await f.install(values(candidate), 11);
    for (const entry of issued) assertExactSource(await get(entry.query), entry);

    let control = await f.begin('C');
    const path = ['products', {id: 'products:C1'}, 'name'];
    const batches = [{patches: [{op: 'set', path, value: 'Approved renamed C'}], guards: [{path, value: 'Product C'}]}];
    let res = await f.send('C', {command: f.save(control, batches)});
    assert.equal(res.status, 200, JSON.stringify(res.body));
    control = res.body.control;
    res = await f.send('C', {command: f.command(control, 'submit', {
      expectedRevision: control.workflow.revision, savedId: control.workflow.saved.id, reason: 'Review rename'
    })});
    assert.equal(res.status, 200, JSON.stringify(res.body));
    control = res.body.control;
    for (const entry of issued) assertExactSource(await get(entry.query), entry);
    res = await f.send('C', {command: f.command(control, 'approve', {
      expectedRevision: control.workflow.revision, caseId: control.workflow.pendingId, reason: 'Approved rename'
    })}, 'reviewer');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    for (const entry of issued) assertExactSource(await get(entry.query), entry, 'Approved renamed C');
    const badSlot = new URLSearchParams(issued[0].query);
    badSlot.set('source', 'master:working:C');
    assert.equal((await get(badSlot)).status, 404, 'no working slot ever existed');
  });

  test(storage + ' honors revocation and revision changes at the final catalog read', async t => {
    const f = await fixture(records); t.after(() => f.close());
    const {values, get, links} = requestContext(f);
    const original = legacyRoot(f, false);
    await f.install(values(original), 10);
    const old = (await links(original, 'A')).find(e => e.query.get('source') === 'master:working:AB');
    const candidate = await prepareRoot(f, original);
    await f.install(values(candidate), 11);
    const db = f.env.DB, prepareStatement = db.prepare.bind(db);
    let snapshotReads = 0;
    let atFinalRead;
    db.prepare = sql => {
      const statement = prepareStatement(sql);
      if (sql === 'SELECT revision,"values" FROM shared_state WHERE id=1') {
        const getRow = statement.first.bind(statement);
        statement.first = async () => {
          if (++snapshotReads === 3) atFinalRead();
          return getRow();
        };
      }
      return statement;
    };
    for (const [status, change] of [
      [409, () => f.db.exec('UPDATE shared_state SET revision=revision+1 WHERE id=1')],
      [403, () => f.revoke()]
    ]) {
      snapshotReads = 0; atFinalRead = change;
      const result = await get(old.query);
      assert.equal(result.status, status, JSON.stringify(result.body));
      assert.equal(result.body.record, undefined);
      assert.ok(snapshotReads >= 3);
    }
  });

  test(storage + ' checks both view grants and refuses unproven historical targets', async t => {
    const f = await fixture(records); t.after(() => f.close());
    const {values, get, links} = requestContext(f);
    const original = legacyRoot(f, false), candidate = await prepareRoot(f, original);
    await f.install(values(original), 10);
    const entries = await links(original, 'C');
    const target = entries.find(({query}) => query.get('kind') === 'product-route' && query.get('source') === 'master:working:C');
    const install = async root => {
      const next = values(root), users = JSON.parse(next.platformUsers), viewer = users.find(u => u.id === 'reviewer');
      viewer.accessOverrides = Object.fromEntries(Object.keys(viewer.accessOverrides).map(key => [key, key === 'ab.view']));
      next.platformUsers = JSON.stringify(users);
      await f.install(next, 11);
    };
    const altered = (key, value) => {
      const query = new URLSearchParams(target.query); query.set(key, value); return query;
    };
    await install(candidate);
    assert.equal((await get(target.query, 'reviewer')).status, 403);
    assert.equal((await get(altered('scope', 'AB'), 'reviewer')).status, 403, 'source permission is checked independently');
    for (const [key, value] of [
      ['stage', 'A-CUT'], ['recordId', 'unknown-product'], ['source', 'master:working:AB'], ['kind', 'group-route']
    ]) assert.notEqual((await get(altered(key, value))).status, 200);

    // A later catalog approval can reuse a public code. An old URL may
    // resolve to a proven original or report it unavailable, never the new row.
    const reused = structuredClone(candidate);
    const previous = reused.versions.find(v => v.scope === 'C.catalog');
    const next = structuredClone(previous);
    previous.status = 'superseded';
    next.id = 'new-catalog-approval'; next.number++;
    next.snapshot.products[0].id = 'different-product';
    next.snapshot.products[0].name = 'Unrelated replacement';
    reused.versions.push(next);
    reused.active['C.catalog'] = next.snapshot;
    reused.active.C = {...reused.active.C, ...next.snapshot};
    await install(reused);
    const oldActive = entries.find(({query}) => query.get('kind') === 'product-route' && query.get('source') === 'master:active:C');
    const replay = await get(oldActive.query);
    if (replay.status === 200) assertExactSource(replay, oldActive);
    else assert.ok([404, 409].includes(replay.status), JSON.stringify(replay.body));

    // Here the current catalog deliberately gives the *old* alias to
    // another row while the original entity also continues under its stable ID.
    await f.install(values(candidate), 12);
    let control = await f.begin('C');
    const rows = control.workflow.working.products;
    const insert = {op: 'insert', path: ['products'], value: {...rows[0], id: 'C1', code: 'C2', name: 'Alias collision'}};
    const save = f.save(control, [{patches: [insert], guards: [{path: ['products'], value: rows}]}]);
    let resp = await f.send('C', {command: save});
    assert.equal(resp.status, 200, JSON.stringify(resp.body));
    control = resp.body.control;
    resp = await f.send('C', {command: f.command(control, 'submit', {
      expectedRevision: control.workflow.revision, savedId: control.workflow.saved.id, reason: 'Review insertion'
    })});
    assert.equal(resp.status, 200, JSON.stringify(resp.body));
    control = resp.body.control;
    resp = await f.send('C', {command: f.command(control, 'approve', {
      expectedRevision: control.workflow.revision, caseId: control.workflow.pendingId, reason: 'Approve insertion'
    })}, 'reviewer');
    assert.equal(resp.status, 200, JSON.stringify(resp.body));
    const canonical = new URLSearchParams(oldActive.query);
    canonical.set('recordId', 'products:C1');
    assertExactSource(await get(canonical), {...oldActive, query: canonical});
    assert.equal((await get(oldActive.query)).status, 404, 'two possible entities cannot share one URL');

    // The same collision also predates recorded cutover pins. The old
    // approval may veto a lookup even when no retired working slot exists.
    const collision = await f.readRoot();
    delete collision.legacyPageSources;
    for (const hasWorkflow of [true, false]) {
      if (!hasWorkflow) delete collision.workflowScopes.C;
      await install(collision);
      assert.equal((await get(oldActive.query)).status, 404);
      assertExactSource(await get(canonical), {...oldActive, query: canonical});
    }

    // Earlier page-v1 adopters need no archive pins to use their own
    // approved row IDs. Without a pin there is no historical alias proof.
    const priorAdopter = structuredClone(candidate);
    delete priorAdopter.legacyPageSources;
    for (const v of priorAdopter.versions.filter(v => v.id.startsWith('page-baseline:'))) {
      v.id = 'existing-approval-' + v.scope;
      delete v.sourceVersions;
    }
    await install(priorAdopter);
    assertExactSource(await get(canonical), {...oldActive, query: canonical});
    assert.equal((await get(oldActive.query)).status, 404);
    assertExactSource(await get(target.query), target); // Original flow still proves its own working slot.
    delete priorAdopter.workflowScopes.C;
    await install(priorAdopter);
    assertExactSource(await get(canonical), {...oldActive, query: canonical});
    assert.equal((await get(target.query)).status, 404);

    // Both rows have valid routes on different lines; filtering by stage
    // first would incorrectly accept the duplicate stable ID as unique.
    const abCurrent = (await links(priorAdopter, 'A')).find(e => e.query.get('kind') === 'product-route');
    assertExactSource(await get(abCurrent.query), abCurrent);
    const ab = priorAdopter.active['AB.catalog'];
    ab.products[1].id = ab.products[0].id;
    priorAdopter.versions.find(v => v.scope === 'AB.catalog').snapshot = structuredClone(ab);
    await install(priorAdopter);
    assert.equal((await get(abCurrent.query)).status, 404);

    const baseline = r => r.versions.find(v => v.scope === 'C.catalog');
    for (const damage of [
      r => { baseline(r).status = 'draft'; },
      r => { baseline(r).id = 'page-baseline:C.catalog:' + 'f'.repeat(64); },
      r => { baseline(r).sourceVersions = [{scope: 'AB', versionId: 'original-C'}]; },
      r => { baseline(r).snapshot.products[0].name = 'Mismatched baseline body'; },
      r => { r.legacyPageSources.C = 'original-AB'; },
      r => { r.versions.push({...r.versions.find(v => v.id === 'original-C')}); },
      r => { r.workflowScopes.C.active.id = 'original-AB'; },
      r => { r.workflowScopes.C.working.products[0].name = 'Unproved replacement'; },
      r => {
        // An old legacy selector carried no unique row ID. Repeating its code
        // inside the pinned snapshot makes a first-match lookup ambiguous.
        const originalVersion = r.versions.find(v => v.id === 'original-C');
        const ambiguous = structuredClone(originalVersion.snapshot);
        ambiguous.products.push({...ambiguous.products[0], name: 'Different record with the same old route'});
        originalVersion.snapshot = ambiguous;
        r.workflowScopes.C.active.content = structuredClone(ambiguous);
        r.workflowScopes.C.working = structuredClone(ambiguous);
      }
    ]) {
      const invalid = structuredClone(candidate);
      damage(invalid);
      await install(invalid);
      const res = await get(target.query);
      assert.ok([403, 404, 409, 503].includes(res.status), 'invalid origin was delivered: ' + JSON.stringify(res.body));
    }
  });
}
