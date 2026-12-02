/* Synthetic effective AB catalog GET, isolated SQLite/Map R2, 80 approved products.
 * Compare current scheduling with aggregateReadAhead only inside each readState.
 * All real production identity/revocation and permission checks run in both variants.
 * Latency is charged once per D1 first()/R2 get(). Durations are local wall time.
 * The duplicate resolver measurement is an optimistic local upper bound: making it
 * free cannot remove any live revocation check, SQL latency, or either state read.
 */
const assert = require('node:assert/strict'),
  { performance } = require('node:perf_hooks'),
  { createHash } = require('node:crypto');
const makeFixture = require('./test-master-page-runtime.cjs'),
  { catalogFixture } = require('./bench-ipqc-ab-effective-catalog.cjs');
const round = (v) => Math.round(v * 1000) / 1000,
  wait = (n) => (n ? new Promise((r) => setTimeout(r, n)) : Promise.resolve());
const summary = (v) => {
  const s = v.slice().sort((a, b) => a - b);
  return {
    median: round(s[Math.floor(s.length / 2)]),
    p90: round(s[Math.ceil(s.length * 0.9) - 1]),
  };
};
const url = '/api/master/workflow?scope=AB&catalog=effective&compact=1',
  output = {
    fixture:
      'page-v1, 80 products; approved AB.catalog and LINES; SQLite session revocation enabled',
    paired: [],
    faults: [],
  };
(async () => {
  const f = await makeFixture(true);
  try {
    const { root, content, values: catalogValues } = catalogFixture(f);
    const [writer] = JSON.parse(f.values.platformUsers),
      roles = {
        writer: null,
        reviewer: ['ab.view', 'ab.approve', 'ab.return'],
        viewer: ['ab.view'],
        denied: [],
      };
    const users = Object.entries(roles).map(([id, keys]) => ({
      ...writer,
      id,
      name: 'Synthetic ' + id,
      accessOverrides:
        keys === null
          ? writer.accessOverrides
          : Object.fromEntries(
              Object.keys(writer.accessOverrides).map((k) => [
                k,
                keys.includes(k),
              ]),
            ),
    }));
    const values = { ...catalogValues, platformUsers: JSON.stringify(users) };
    await f.install(values);
    const manifest = JSON.parse(
      f.db.prepare('SELECT "values" AS v FROM shared_state').get().v,
    ).__processRecords.values;
    const cookies = Object.fromEntries(
      await Promise.all(
        users.map(async (u) => [
          u.id,
          'process_demo=' +
            (await f.core.demoSession(new Request(f.base), u.id, false, 1)),
        ]),
      ),
    );
    let trace,
      phase,
      latency = 0,
      ahead = false,
      check;
    const p = () => trace.phases[phase - 1];
    const read = f.core.readState,
      can = f.core.can,
      identity = f.core.identity,
      access = f.load('lib/user-access.ts'),
      resolve = access.effectiveAccess;
    f.core.readState = async (options) => {
      phase++;
      const state = await read(
        ahead ? { ...options, aggregateReadAhead: true } : options,
      );
      if (phase === 1 && trace.change) {
        const after = structuredClone(users),
          w = after.find((u) => u.id === 'writer');
        if (trace.change === 'role') w.accessOverrides['ab.approve'] = false;
        else if (trace.change === 'view') w.accessOverrides['ab.view'] = false;
        else w.authEpoch++;
        await f.install(
          { ...values, platformUsers: JSON.stringify(after) },
          11,
        );
      }
      return state;
    };
    f.core.can = async (...args) => {
      check = args[2];
      p().checks.push(check);
      try {
        return await can(...args);
      } finally {
        check = null;
      }
    };
    f.core.identity = async (...args) => {
      check = 'identity';
      p().checks.push(check);
      try {
        return await identity(...args);
      } finally {
        check = null;
      }
    };
    access.effectiveAccess = (user, state, ...args) => {
      const start = performance.now(),
        value = resolve(user, state, ...args),
        t = performance.now() - start,
        part = p();
      part.pureMs += t;
      if (part.first !== undefined) {
        assert.equal(part.first, state);
        assert.equal(part.firstUser, user.id);
        part.duplicatedPureMs += t;
      } else {
        part.first = state;
        part.firstUser = user.id;
      }
      part.resolutions++;
      return value;
    };
    const prep = f.env.DB.prepare.bind(f.env.DB);
    f.env.DB.prepare = (sql) => {
      const stmt = prep(sql),
        first = stmt.first.bind(stmt);
      stmt.first = async () => {
        await wait(latency);
        if (sql.includes('FROM process_revoked_sessions')) {
          assert(check);
          p().revocations.push(check);
          trace.probes++;
          if (trace.failAt === trace.probes)
            throw Error('synthetic transient revocation read failure');
        } else if (sql.includes('FROM shared_state')) trace.stateReads++;
        else throw Error('unexpected D1 read');
        return first();
      };
      return stmt;
    };
    const get = f.bucket.get.bind(f.bucket);
    f.bucket.get = async (key) => {
      trace.r2Gets++;
      await wait(latency);
      if (trace.missingKey === key) return null;
      const v = await get(key);
      if (!v) return v;
      const readText = v.text.bind(v);
      v.text = async () => {
        const s = await readText();
        trace.r2Bytes += Buffer.byteLength(s);
        return trace.corruptKey === key ? '{} corrupted' : s;
      };
      return v;
    };
    function blank() {
      return {
        checks: [],
        revocations: [],
        resolutions: 0,
        pureMs: 0,
        duplicatedPureMs: 0,
      };
    }
    async function run(id, readAhead, ms, overrides = {}) {
      ahead = readAhead;
      latency = ms;
      phase = 0;
      trace = {
        phases: [blank(), blank()],
        probes: 0,
        stateReads: 0,
        r2Gets: 0,
        r2Bytes: 0,
        ...overrides,
      };
      const start = performance.now(),
        r = await f.legacy.GET(
          new Request(f.base + url, { headers: { cookie: cookies[id] } }),
        ),
        text = await r.text();
      const body = JSON.parse(text);
      const t = {
        wallMs: performance.now() - start,
        status: r.status,
        wire: Buffer.byteLength(text),
        hash: createHash('sha256').update(text).digest('hex'),
        fault: body.error ?? null,
        permissions: body.permissions ?? null,
        r2Gets: trace.r2Gets,
        r2Bytes: trace.r2Bytes,
        stateReads: trace.stateReads,
        probes: trace.probes,
        phases: trace.phases.map(
          ({ first: _state, firstUser: _user, ...p }) => p,
        ),
      };
      if (t.status === 200) {
        const ctl = body.control.catalog;
        assert.deepEqual(ctl.content, { ...content, ...root.active.LINES.AB });
        assert.equal(ctl.sources.catalog.versionId, 'approved-AB.catalog');
        assert.equal(ctl.sources.lines.versionId, 'approved-LINES');
      }
      return t;
    }
    function parity(a, b) {
      for (const k of [
        'hash',
        'status',
        'wire',
        'fault',
        'stateReads',
        'probes',
      ])
        assert.equal(a[k], b[k], k);
      for (let i = 0; i < 2; i++) {
        assert.deepEqual(a.phases[i].revocations, b.phases[i].revocations);
        assert.deepEqual(a.phases[i].checks, b.phases[i].checks);
        assert.deepEqual(a.phases[i].revocations, a.phases[i].checks);
      }
    }
    for (const ms of [0, 5, 25])
      for (const role of ['writer', 'reviewer', 'viewer']) {
        const rows = [[], []];
        for (let i = -1; i < 5; i++) {
          const order = i % 2 === 0 ? [0, 1] : [1, 0];
          const pair = [];
          for (const j of order) pair[j] = await run(role, !!j, ms);
          parity(...pair);
          assert.equal(pair[0].status, 200);
          assert.equal(pair[0].stateReads, 2);
          assert.equal(pair[0].permissions.edit, role === 'writer');
          assert.equal(pair[0].permissions.approve, role !== 'viewer');
          assert.equal(pair[0].probes, role === 'writer' ? 26 : 16);
          for (const k of ['r2Gets', 'r2Bytes'])
            assert.equal(pair[0][k], pair[1][k]);
          if (i >= 0) {
            rows[0].push(pair[0]);
            rows[1].push(pair[1]);
          }
        }
        const v = rows[0][0],
          roleMs = rows[0].map((r) =>
            r.phases.reduce((s, p) => s + p.duplicatedPureMs, 0),
          );
        output.paired.push({
          role,
          ms,
          n: 5,
          baseWall: summary(rows[0].map((r) => r.wallMs)),
          aheadWall: summary(rows[1].map((r) => r.wallMs)),
          pairedGain: summary(
            rows[0].map((r, i) => r.wallMs - rows[1][i].wallMs),
          ),
          duplicatedPureUpper: summary(roleMs),
          responseSha256: v.hash,
          wire: v.wire,
          r2Gets: v.r2Gets,
          r2Bytes: v.r2Bytes,
          stateReads: v.stateReads,
          phaseChecks: v.phases.map((p) => p.revocations),
          pureCounts: v.phases.map((p) => p.resolutions),
        });
      }
    const aggregate = JSON.parse(
      await (await get(manifest.masterDataControl.key)).text(),
    );
    const faultCases = [
      ['denied', 'denied', {}],
      ['between-phase approval grant removal', 'writer', { change: 'role' }],
      ['between-phase view', 'writer', { change: 'view' }],
      ['between-phase epoch', 'writer', { change: 'epoch' }],
      [
        'missing selected approved LINES body',
        'writer',
        { missingKey: aggregate.active.LINES.__immutableBody.key },
      ],
      [
        'corrupt selected AB.catalog body',
        'writer',
        { corruptKey: aggregate.active['AB.catalog'].__immutableBody.key },
      ],
      [
        'missing auth aggregate',
        'writer',
        { missingKey: manifest.platformUsers.key },
      ],
    ];
    for (const [name, id, o] of faultCases) {
      const pair = [];
      for (const j of [0, 1]) {
        await f.install(values);
        pair.push(await run(id, !!j, 0, o));
      }
      parity(...pair);
      assert.equal(
        pair[0].status,
        o.change === 'role' ? 200 : o.missingKey || o.corruptKey ? 503 : 403,
      );
      if (o.change === 'role') {
        assert.equal(pair[0].permissions.approve, false);
        assert.equal(pair[0].permissions.view, true);
      }
      output.faults.push({
        name,
        status: pair[0].status,
        error: pair[0].fault,
        trace: pair.map((p) => ({
          r2Gets: p.r2Gets,
          r2Bytes: p.r2Bytes,
          probes: p.probes,
        })),
      });
    }
    await f.install(values);
    for (const role of ['writer', 'reviewer', 'viewer']) {
      const start = await run(role, false, 0),
        statuses = {};
      for (let probe = 1; probe <= start.probes; probe++) {
        const pair = [];
        for (const j of [0, 1])
          pair.push(await run(role, !!j, 0, { failAt: probe }));
        parity(...pair);
        statuses[pair[0].status] = (statuses[pair[0].status] || 0) + 1;
      }
      output.faults.push({
        name:
          role + ' single revocation query failure at each temporal position',
        positions: start.probes,
        statuses,
        fullResponseAndCallOrderEqual: true,
      });
    }

    // Enterprise high-grant provenance, read-only capabilities and invalid policy.
    const { PRIMARY_ADMIN_ID } = require('../public/process/access-policy.mjs');
    const policy = {
      schemaVersion: 2,
      primaryAdminId: PRIMARY_ADMIN_ID,
      draftReviewPolicy: 'page-v1',
      audit: [],
    };
    const entry = {
      id: 'synthetic-proof',
      actor: { id: PRIMARY_ADMIN_ID, role: 'admin' },
      target: 'reviewer',
      action: 'update-user',
      before: { accessOverrides: { 'approval.approve': false } },
      after: { accessOverrides: { 'approval.approve': true } },
    };
    output.policy = [];
    for (const [label, marker, grant, expected] of [
      ['module grant only', policy, false, false],
      ['unproven high grant', policy, true, false],
      ['audited high grant', { ...policy, audit: [entry] }, true, true],
      [
        'malformed binding',
        { ...policy, primaryAdminId: 'fixture-mismatch', audit: [entry] },
        true,
        false,
      ],
    ]) {
      const list = structuredClone(users);
      const subject = list.find((u) => u.id === 'reviewer');
      subject.accessOverrides['approval.approve'] = grant;
      subject.accessOverrides['approval.view'] = true;
      await f.install({
        ...values,
        platformUsers: JSON.stringify(list),
        processAccessControl: JSON.stringify(marker),
      });
      const a = await run('reviewer', false, 0),
        b = await run('reviewer', true, 0);
      parity(a, b);
      assert.equal(a.status, 200);
      assert.equal(a.permissions.approve, expected);
      assert.equal(a.permissions.edit, false);
      output.policy.push({
        label,
        status: a.status,
        approve: a.permissions.approve,
        submit: a.permissions.submit,
        edit: a.permissions.edit,
        probes: a.probes,
        fullResponseAndCallOrderEqual: true,
      });
    }
    await f.install(values);
    console.log(JSON.stringify(output, null, 2));
  } finally {
    f.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
