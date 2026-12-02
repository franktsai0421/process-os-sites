/* Actual route GET with isolated SQLite and Map-backed R2, zero simulated latency.
 * Run from the repository root. The same script works in base and candidate.
 * Each layout gets one warm-up followed by 17 complete reads. Local elapsed
 * phases overlap: selectedReadMs includes projection and R2 GET + text; the
 * latter counters exclude SHA/JSON. bodyVerifiedParsedMs is inclusive from
 * each first immutable GET to the decoder's verified, parsed chargeBodyUse.
 * Never sum timings or extrapolate hosted latency.
 */
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { createHash } = require('node:crypto');
const fixture = require('./test-master-page-runtime.cjs');

const url = '/api/master/workflow?scope=AB&catalog=effective&compact=1';
const count = 17;
const samples = {};
function summarize(series) {
  const sorted = [...series].sort((a, b) => a - b);
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    median: round(sorted[Math.floor(sorted.length / 2)]),
    p90: round(sorted[Math.ceil(sorted.length * 0.9) - 1]),
  };
}
function catalogFixture(f, layout = 'page-v1') {
  const root = structuredClone(f.root);
  const products = Array.from({ length: 80 }, (_, i) => ({
    id: 'product-' + i,
    code: 'QA-' + i,
    name: 'Synthetic ' + i,
    line: 'A',
    category: 'QA',
    stages: ['A-1'],
  }));
  const content = {
    products,
    categoryGroups: [{ id: 'group', line: 'A', name: 'QA' }],
  };
  const draft = f.load('lib/shared-draft.ts');
  root.active['AB.catalog'] = content;
  root.active.AB = { ...content, ...root.active.LINES.AB };
  for (const v of root.versions)
    v.snapshot = structuredClone(root.active[v.scope]);
  for (const key of ['AB', 'AB.catalog', 'LINES']) {
    root.workflowScopes[key] = draft.createSharedDraft(
      'master:' + key,
      root.active[key],
      'approved-' + key,
      'synthetic-' + key,
    );
  }
  if (layout === 'adopted-legacy') delete root.pageDraftLayout;
  const values = {
    ...f.values,
    masterDataControl: JSON.stringify(root),
    processRoleTemplateOverrides: '{}',
    processCustomRoles: '[]',
    processAccessControl: '{}',
    maintenanceMode: 'false',
  };
  return { root, content, values };
}
async function bench(layout) {
  const f = await fixture(true);
  try {
    const { root, content, values } = catalogFixture(f, layout);
    await f.install(values);
    const manifest = JSON.parse(
      f.db.prepare('SELECT "values" AS raw FROM shared_state').get().raw,
    ).__processRecords.values;
    const aggregates = new Set(
      Object.values(manifest).map((value) => value.key),
    );
    const catalogModule = f.load('lib/master-catalog.ts');
    let trace, afterRead;
    const bodyStarts = new Map();
    function add(key, value) {
      trace[key] = (trace[key] || 0) + value;
    }
    const get = f.bucket.get.bind(f.bucket);
    f.bucket.get = async (key) => {
      const type = aggregates.has(key) ? 'aggregate' : 'body';
      const start = performance.now();
      if (type === 'body') bodyStarts.set(key, start);
      const raw = await get(key);
      add(type + 'GetMs', performance.now() - start);
      add(type + 'Gets', 1);
      if (!raw) return raw;
      const readText = raw.text.bind(raw);
      raw.text = async () => {
        const start = performance.now();
        const text = await readText();
        add(type + 'TextMs', performance.now() - start);
        add(type + 'Bytes', Buffer.byteLength(text));
        return text;
      };
      return raw;
    };
    const prepare = f.env.DB.prepare.bind(f.env.DB);
    f.env.DB.prepare = (sql) => {
      const stmt = prepare(sql),
        first = stmt.first.bind(stmt);
      stmt.first = async () => {
        const key = sql.includes('FROM shared_state')
          ? 'stateSql'
          : sql.includes('FROM process_revoked_sessions')
            ? 'revocationSql'
            : 'otherSql';
        add(key, 1);
        return first();
      };
      return stmt;
    };
    const read = f.core.readState;
    let phase, lastReadEnd;
    f.core.readState = async (...args) => {
      const start = performance.now();
      if (phase === 1) add('preflightAuthMs', start - lastReadEnd);
      phase++;
      const options = args[0] || {};
      try {
        const state = await read(
          {
            ...options,
            chargeBodyUse(key) {
              if (bodyStarts.has(key)) {
                add(
                  'bodyVerifiedParsedMs',
                  performance.now() - bodyStarts.get(key),
                );
                add('verifiedBodies', 1);
                bodyStarts.delete(key);
              }
              options.chargeBodyUse?.(key);
            },
          },
          ...args.slice(1),
        );
        if (afterRead) await afterRead(phase);
        return state;
      } finally {
        lastReadEnd = performance.now();
        add(
          phase === 1 ? 'preflightReadMs' : 'selectedReadMs',
          lastReadEnd - start,
        );
      }
    };
    const project = catalogModule.projectMasterCatalog,
      compose = catalogModule.masterCatalog;
    catalogModule.projectMasterCatalog = (...args) => {
      const start = performance.now();
      try {
        return project(...args);
      } finally {
        add('projectionMs', performance.now() - start);
      }
    };
    catalogModule.masterCatalog = (...args) => {
      const start = performance.now();
      add('selectedAuthMs', start - lastReadEnd);
      try {
        return compose(...args);
      } finally {
        add('composeMs', performance.now() - start);
      }
    };
    const rows = [];
    let fingerprint;
    for (let i = -1; i < count; i++) {
      trace = {};
      phase = 0;
      bodyStarts.clear();
      const req = new Request(f.base + url, {
        headers: { cookie: f.cookies.writer },
      });
      const before = f.metrics(),
        start = performance.now();
      const res = await f.legacy.GET(req),
        text = await res.text();
      trace.totalMs = performance.now() - start;
      trace.payloadBytes = Buffer.byteLength(text);
      const digest = createHash('sha256').update(text).digest('hex');
      if (i === -1) fingerprint = digest;
      else assert.equal(digest, fingerprint);
      assert.equal(res.status, 200, text.slice(0, 180));
      const body = JSON.parse(text);
      assert.equal(body.permissions.view, true);
      assert.equal(body.permissions.approve, true);
      if (layout === 'page-v1') {
        const catalog = body.control.catalog;
        assert.deepEqual(catalog.content, {
          ...content,
          ...root.active.LINES.AB,
        });
        assert.deepEqual(catalog.sources, {
          catalog: {
            scope: 'master:AB.catalog',
            versionId: 'approved-AB.catalog',
          },
          lines: { scope: 'master:LINES', versionId: 'approved-LINES' },
        });
      } else {
        assert.equal(body.control.activeVersionId, 'approved-AB');
        const snap = body.control.versions[0].snapshot;
        const expected = f
          .load('lib/master-workflow.ts')
          .normalizeMasterSnapshot(root.active.AB, 'AB');
        assert.deepEqual(snap, JSON.parse(JSON.stringify(expected)));
      }
      assert.equal(phase, 2);
      assert.equal(trace.otherSql, undefined);
      assert.equal(bodyStarts.size, 0);
      assert.equal(trace.verifiedBodies, trace.bodyGets);
      assert.deepEqual(f.metrics(), before);
      if (i >= 0) rows.push(trace);
    }
    const stats = Object.fromEntries(
      Object.keys(rows[0]).map((key) => [
        key,
        summarize(rows.map((r) => r[key])),
      ]),
    );
    const refusalChecks = {};
    async function denied(name, status, error) {
      const result = await f.legacy.GET(
        new Request(f.base + url, { headers: { cookie: f.cookies.writer } }),
      );
      assert.equal(result.status, status);
      assert.deepEqual(await result.json(), { error });
      refusalChecks[name] = status;
    }
    if (layout === 'page-v1') {
      for (const key of ['AB.catalog', 'LINES']) {
        const inconsistent = structuredClone(root);
        inconsistent.workflowScopes[key].active.id = 'absent-synthetic-version';
        await f.install({
          ...f.values,
          masterDataControl: JSON.stringify(inconsistent),
        });
        await denied(
          'unapproved ' + key,
          409,
          'MASTER_EFFECTIVE_BASELINE_CONFLICT',
        );
      }
      await f.install({ ...f.values, masterDataControl: JSON.stringify(root) });
      const parsed = JSON.parse(
        await (await get(manifest.masterDataControl.key)).text(),
      );
      const target = parsed.active.LINES.__immutableBody.key;
      const normalGet = f.bucket.get.bind(f.bucket);
      f.bucket.get = (key) => (key === target ? null : normalGet(key));
      await denied('missing immutable LINES', 503, 'WORKFLOW_LOAD_FAILED');
      f.bucket.get = normalGet;
    }
    const restored = { ...f.values, masterDataControl: JSON.stringify(root) };
    for (const change of ['permission', 'epoch']) {
      await f.install(restored);
      const users = JSON.parse(restored.platformUsers),
        writer = users.find((user) => user.id === 'writer');
      if (change === 'permission') writer.accessOverrides['ab.view'] = false;
      else writer.authEpoch++;
      phase = 0;
      afterRead = async (n) => {
        if (n === 1)
          await f.install(
            { ...restored, platformUsers: JSON.stringify(users) },
            11,
          );
      };
      await denied('between-phase ' + change, 403, 'FORBIDDEN');
      assert.equal(phase, 2);
      afterRead = null;
    }
    await f.install(restored);
    // Revoke the signed account while the selected business aggregate is read.
    const normalGet = f.bucket.get.bind(f.bucket);
    let revoked = false;
    f.bucket.get = (key) => {
      if (key === manifest.masterDataControl.key && !revoked) {
        f.revoke();
        revoked = true;
      }
      return normalGet(key);
    };
    await denied('revoked during selected read', 403, 'FORBIDDEN');
    assert(revoked);
    samples[layout] = {
      runs: count,
      failures: 0,
      responseSha256: fingerprint,
      metrics: stats,
      refusalChecks,
    };
  } finally {
    f.close();
  }
}
module.exports = { catalogFixture };
if (require.main === module)
  (async () => {
    for (const layout of ['page-v1', 'adopted-legacy']) await bench(layout);
    console.log(JSON.stringify(samples, null, 2));
  })().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
