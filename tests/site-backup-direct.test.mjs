import { directAdmission } from '../lib/site-backup-direct-rate.mjs';
import { directBudget, directBudgetCode } from '../lib/site-backup-direct-budget.mjs';
import http from 'node:http';
import { Readable } from 'node:stream';
import { createReadStream } from 'node:fs';
import { createPrivateKey } from 'node:crypto';
import { build } from 'esbuild';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { nativeFixture } from './observation-authenticated-fixture.mjs';
import { createDotJob } from '../scripts/site-backup-dot-job.mjs';
import { disk } from '../scripts/site-backup-direct-disk.mjs';
const exec = promisify(execFile),
  home = '/api/site-backup-observation/private-file',
  route = home + '/direct';
const scope = {
  'X-Observation-Scope': 'v150-portable-business-v2',
  'X-Observation-Destination': 'private-offline-dot-receiver',
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const jars = (r) =>
  r.headers
    .getSetCookie()
    .map((s) => s.slice(0, s.indexOf(';')))
    .filter((s) => !s.endsWith('='))
    .join('; ');
test('Owner attachment through normal login, two isolates, repeat separate sealed files, interrupted receiver, complete canonical V2 and blank restore', async (t) => {
  const { isolated, seed, ok, jpeg, hash, program } = await nativeFixture(
    t,
    true,
    true,
    true,
  );
  const src = await isolated(
    t,
    'encryptedobs',
    {
      PROCESS_BACKUP_PRIVATE_FILE_ENABLED: '1',
      PROCESS_BACKUP_DIRECT_DOWNLOAD: '1',
      OBS_TEST_DIRECTORY_SHUFFLE: '1',
    },
    undefined,
    false,
    true,
  );
  const sample = await seed(src);
  const photo = Buffer.concat([jpeg, Buffer.alloc(2 * 1024 ** 2, 87)]);
  await src.bucket.put('routine-equipment/photos/' + hash(photo), photo, {
    httpMetadata: { contentType: 'image/jpeg' },
  });
  // A current records-v1 slot can contain many content-addressed business bodies.
  // Keep the first D1 row small while the complete graph exceeds one request.
  const publication = JSON.parse(sample.values.publishedProcess);
  const nested = [];
  for (let i = 0; i < 48; i++) {
    const snapshot = { id: 'history-' + i, report: 'inspection '.repeat(4096) };
    const text = JSON.stringify(snapshot);
    const digest = hash(text), key = 'state-records/v1/' + digest + '.json';
    publication.history.push({ snapshot });
    nested.push({ key, digest });
  }
  // Native short pages advance for several UI cycles before the first frame.
  for (let i = 0; i < 160; i++) {
    const text = JSON.stringify({ old: i });
    await src.bucket.put('state-records/v1/' + hash(text) + '.json', text);
  }
  sample.values.publishedProcess = JSON.stringify(publication);
  sample.nested = nested;
  const raw = await (
    await ok(
      await src.send('/synthetic/encode', {
        method: 'POST',
        body: sample.values,
      }),
    )
  ).text();
  await src.db
    .prepare('UPDATE shared_state SET "values"=? WHERE id=1')
    .bind(raw)
    .run();
  const scratch = await fs.mkdtemp(
    path.join(os.tmpdir(), 'site-direct-synthetic-'),
  );
  t.after(() => fs.rm(scratch, { recursive: true, force: true }));
  let steps = 0,
    peak = 0,
    observedAccesses = 0;
  async function request(m, p, cookie, body, extra = {}, worker = 1) {
    const h = {
      Cookie: cookie,
      Origin: src.origin,
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json',
      ...scope,
      'x-fixture-isolate': String(worker),
      ...extra,
    };
    let result;
    for (let i = 0; i < 5; i++) {
      result = await local(src.mf, p, {
        method: m,
        headers: h,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (result.status !== 429) break;
      await result.arrayBuffer();
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (p === home || p === route) {
      const meter = await local(src.mf, '/synthetic/obs-stats', {
        headers: { 'x-fixture-isolate': String(worker) },
      });
      const stats = await meter.json();
      assert.equal(stats.writes, 0);
      assert.equal(stats.dbWrites, 0);
      assert.equal(stats.objectWrites, 0);
      assert.equal(stats.cacheWrites, 0);
      observedAccesses++;
    }
    return result;
  }
  async function json(r) {
    if (!r.ok)
      throw Error(
        'expected success: ' +
          r.status +
          ' ' +
          (await r.json().catch(() => ({}))).error,
      );
    return r.json();
  }
  async function reg(owner) {
    const page = await (await ok(await request('GET', home, owner))).text();
    const challenge = page.match(/id="challenge">([-\w]+)</)[1],
      job = await createDotJob(challenge);
    t.after(() => fs.rm(job.directory, { recursive: true, force: true }));
    const [spki, proof] = job.publicReply.split('.');
    const r = await ok(
      await request('POST', home, owner, undefined, {
        'X-Job-Challenge': challenge,
        'X-Job-Recipient': spki,
        'X-Job-Proof': proof,
      }),
    );
    return { job, session: owner + '; ' + jars(r) };
  }
  const owner = await src.cookie('frank', sample.password),
    staff = await src.cookie('employee', sample.password);
  const { job, session } = await reg(owner);
  const control = (action, data, cookie = session, w = 1) =>
    request('POST', route, cookie, { ...data, action }, {}, w);
  const file = (cookie, w = 1, extra = {}) =>
    request(
      'GET',
      route,
      cookie,
      undefined,
      {
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document',
        Referer: src.origin + home,
        ...extra,
      },
      w,
    );
  await src.config({ PROCESS_BACKUP_DIRECT_DOWNLOAD: '0' });
  const disabled = await control('start', {});
  assert.equal(disabled.status, 404);
  const legacy = await (await ok(await request('GET', home, session))).text();
  assert(!legacy.includes('id="direct-panel"'));
  assert(legacy.includes('id="deliverycheck"'));
  await src.config({ PROCESS_BACKUP_DIRECT_DOWNLOAD: '1' });
  const bind = await json(await control('start', {}));
  await disk('bind', job.directory, bind);
  const page = await (await ok(await request('GET', home, session))).text();
  assert(page.includes('讀回附件收據') && page.includes('id="deliverycheck"'));
  for (const c of ['', staff]) assert(!(await control('start', {}, c)).ok);
  assert(
    !(
      await request(
        'POST',
        route,
        session,
        { action: 'start' },
        { Origin: 'https://elsewhere.invalid' },
      )
    ).ok,
  );
  const second = await reg(await src.cookie('frank', sample.password));
  const other = await json(await control('start', {}, second.session));
  assert.notEqual(other.id, bind.id);
  await disk('bind', second.job.directory, other);
  // Two independently authorized recipients can each hold their own first part.
  const owner2 = await src.cookie('manager', sample.password);
  assert(!(await control('start', {}, owner2)).ok);
  await assert.rejects(disk('bind', job.directory, other));
  const files = [];
  let base = bind.base,
    terminal,
    firstStats, firstReady, firstPageMaxR2 = 0, firstPageDirectoryLists = 0,
    wire = 0;
  const advance = async (data, c, w) => json(await control('ack', data, c, w));
  async function measuredGET(ticket, w) {
    const r = await file(session + '; ' + ticket, w);
    if (!r.ok)
      throw Error(
        'GET ' + r.status + ' ' + (await r.json().catch(() => ({}))).error,
      );
    assert.match(r.headers.get('Content-Disposition'), /^attachment;/);
    assert.match(r.headers.get('Cache-Control'), /no-store/);
    const f = path.join(scratch, randomBytes(12).toString('hex'));
    const fd = await fs.open(f, 'wx', 0o600);
    try {
      for await (const c of r.body) await fd.writeFile(c);
      await fd.sync();
    } finally {
      await fd.close();
    }
    const size = Number(r.headers.get('Content-Length'));
    assert.equal(size, (await fs.stat(f)).size);
    assert(size <= 12 * 1024 ** 2 + 1);
    return { f, c: session + '; ' + jars(r), size };
  }
  async function stats(w) {
    const r = await request(
      'GET',
      '/synthetic/obs-stats',
      '',
      undefined,
      {},
      w,
    );
    const s = await r.json();
    assert.equal(s.writes, 0);
    return s;
  }
  async function proposal(p, v, w) {
    const info = await json(
        await control('status', { base, attempt: p.attempt }, v.c, w),
      ),
      m = await disk('measure', job.directory, {}, v.f);
    const checked = {
      ...(await json(
        await control(
          'check',
          { ...m, base, attempt: p.attempt, landing: info.landing },
          v.c,
          w,
        ),
      )),
      base,
    };
    const candidate = await disk('propose', job.directory, checked, v.f);
    const approval = await json(
      await control('approve', candidate, session, w),
    );
    return { candidate, approval, info, m };
  }
  while (steps++ < 320) {
    let plan = await control('plan', { base });
    let p = await json(plan);
    const source = await stats(1);
    if (!files.length) {
      firstPageMaxR2 = Math.max(firstPageMaxR2, source.get + source.list + (source.head || 0));
      firstPageDirectoryLists += source.list;
    }
    if (p.advance) {
      base = p.advance;
      continue;
    }
    let ticket = jars(plan);
    const n = files.length;
    assert.equal(p.ordinal, n);
    let part, sub, frozen;
    if (n === 0) {
      firstReady = steps;
      assert(firstPageDirectoryLists > 16 && firstPageMaxR2 < 64);
      const denied = await file(session + '; ' + ticket, 1, {
        'Sec-Fetch-Site': 'cross-site',
      });
      assert(!denied.ok && !denied.headers.has('Content-Disposition'));
      await src.config({ OBS_TEST_CLOCK_MS: 46000 });
      assert(!(await file(session + '; ' + ticket)).ok);
      await src.config({ OBS_TEST_CLOCK_MS: 0 });
      plan = await control('plan', { base });
      p = await json(plan);
      ticket = jars(plan);
      const previous = await src.db
        .prepare('SELECT revision FROM shared_state WHERE id=1')
        .first();
      try {
        await src.db
          .prepare('UPDATE shared_state SET revision=revision+1 WHERE id=1')
          .run();
        const changed = await file(session + '; ' + ticket);
        assert.equal((await changed.json()).error, 'OBS_SOURCE_CHANGED');
        assert(!changed.headers.has('Content-Disposition'));
      } finally {
        await src.db
          .prepare('UPDATE shared_state SET revision=? WHERE id=1')
          .bind(previous.revision)
          .run();
      }
      const dropped = await file(session + '; ' + ticket);
      assert(dropped.ok);
      await dropped.body.cancel(); // sender had headers; no disk or ACK
      await assert.rejects(disk('recover', job.directory, { ordinal: 0 }), {
        code: 'ENOENT',
      });
      const [a, b] = await Promise.all([
        measuredGET(ticket, 1),
        measuredGET(ticket, 2),
      ]);
      firstStats = await stats(2);
      await stats(1);
      const A = await proposal(p, a, 1),
        B = await proposal(p, b, 2);
      assert.notEqual(A.m.sha256, B.m.sha256);
      assert.notEqual(A.info.landing, B.info.landing);
      assert(
        !(
          await control(
            'check',
            { base, attempt: p.attempt, landing: A.info.landing, ...B.m },
            a.c,
          )
        ).ok,
      );
      assert(
        !(
          await control(
            'check',
            {
              base,
              attempt: p.attempt,
              landing: A.info.landing,
              ...A.m,
              bytes: A.m.bytes - 1,
            },
            a.c,
          )
        ).ok,
      );
      assert(
        !(
          await control(
            'check',
            {
              base: other.base,
              attempt: p.attempt,
              landing: A.info.landing,
              ...A.m,
            },
            a.c,
          )
        ).ok,
      );
      assert(
        !(
          await control('approve', {
            ...A.candidate,
            voucher: B.candidate.voucher,
          })
        ).ok,
      );
      await assert.rejects(
        disk('commit', job.directory, {
          ...A.approval,
          approval: 'x'.repeat(43),
        }),
      );
      const broken = path.join(scratch, 'partial');
      await fs.writeFile(broken, (await fs.readFile(a.f)).subarray(0, 41));
      await assert.rejects(disk('propose', job.directory, A.candidate, broken));
      assert(
        !(await file(session + '; ' + ticket, 1, { Range: 'bytes=0-1' })).ok,
      );
      const later = await measuredGET(ticket, 2),
        C = await proposal(p, later, 2);
      assert.notEqual(C.m.sha256, A.m.sha256);
      assert(
        !(
          await control('approve', {
            ...C.candidate,
            run: '0'.repeat(32),
            signature: A.candidate.signature,
          })
        ).ok,
      );
      assert(!(await file(staff + '; ' + ticket)).ok);
      assert(!(await file(second.session + '; ' + ticket)).ok);
      const results = await Promise.allSettled([
        disk('select', job.directory, A.approval),
        disk('select', job.directory, B.approval),
      ]);
      assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
      const ix = results.findIndex((x) => x.status === 'fulfilled');
      assert.equal(results[ix].value.selected, true);
      await assert.rejects(fs.stat(path.join(job.directory, 'winner-0')), {
        code: 'ENOENT',
      });
      // Process ends after durable choice, before any final signature exists.
      const recovery = await exec(process.execPath, [
        'scripts/site-backup-direct-disk.mjs',
        'recover',
        job.directory,
        '0',
      ]);
      frozen = JSON.parse(recovery.stdout);
      part = [a, b][ix];
      sub = [A, B][ix];
      await advance(frozen, session, 1); // accepted; simulated response loss before receiver sees a byte
      // A separately started process recovers the selected receipt/proof from private disk.
      const { stdout } = await exec(
        process.execPath,
        ['scripts/site-backup-direct-disk.mjs', 'recover', job.directory, '0'],
        { cwd: process.cwd() },
      );
      const after = JSON.parse(stdout);
      assert.deepEqual(after, frozen);
      const again = await advance(after, session, 2);
      assert.deepEqual(again, await advance(after, session, 1));
      await assert.rejects(
        disk('advance', job.directory, {
          ordinal: n,
          response: { ...again, chain: '1'.repeat(64) },
        }),
      );
      const done = await disk('advance', job.directory, {
        ordinal: n,
        response: again,
      });
      assert.equal(done.chain, after.chain);
      base = done.base;
      terminal = done;
      assert(
        !(await advance({ ...after, sha256: '0'.repeat(64) }, session, 1).catch(
          () => null,
        )),
      );
      assert(!(await control('ack', after, second.session)).ok);
      assert(!(await control('ack', { ...after, id: '0'.repeat(32) })).ok);
      assert(!(await control('ack', { ...after, ordinal: 1 })).ok);
      assert(!(await control('ack', after, staff)).ok);
    } else {
      const w = (n % 2) + 1;
      part = await measuredGET(ticket, w);
      const s = await stats(w);
      peak = Math.max(peak, s.sql + s.get + s.list + (s.head || 0));
      sub = await proposal(p, part, w);
      if (n === 1) {
        const stale = await disk('recover', job.directory, { ordinal: 0 });
        assert(!(await control('ack', { ...stale, base })).ok);
        await assert.rejects(
          disk('propose', second.job.directory, sub.candidate, part.f),
          /DOT_OTHER_RUN/,
        );
        const torn = path.join(scratch, 'one-byte-missing');
        const bytes = await fs.readFile(part.f);
        await fs.writeFile(torn, bytes.subarray(0, -1));
        await assert.rejects(
          disk('propose', job.directory, sub.candidate, torn),
        );
      }
      frozen = await disk('commit', job.directory, sub.approval);
      terminal = await disk('advance', job.directory, {
        ordinal: n,
        response: await advance(frozen, session, w),
      });
      base = terminal.base;
    }
    wire += part.size;
    files.push(path.join(job.directory, frozen.file));
    if (terminal.complete) break;
  }
  assert(terminal?.complete && files.length > 3);
  const pem = await fs.readFile(path.join(job.directory, 'transport.pem'));
  // Independent recipient can produce a valid batch for its own scope, but
  // the first run's journal and final offline reader must both refuse it.
  let base2 = other.base,
    foreign;
  for (let i = 0; i < 40; i++) {
    const r = await control('plan', { base: base2 }, second.session, 2);
    const q = await json(r);
    if (q.advance) {
      base2 = q.advance;
      continue;
    }
    const f = await file(second.session + '; ' + jars(r), 2);
    assert(f.ok);
    const fpath = path.join(scratch, 'foreign-completed');
    await fs.writeFile(fpath, Buffer.from(await f.arrayBuffer()), {
      mode: 0o600,
    });
    const c = second.session + '; ' + jars(f),
      s = await json(
        await control('status', { base: base2, attempt: q.attempt }, c),
      ),
      m = await disk('measure', second.job.directory, {}, fpath);
    const checked = {
      ...(await json(
        await control(
          'check',
          { ...m, attempt: q.attempt, landing: s.landing, base: base2 },
          c,
        ),
      )),
      base: base2,
    };
    const pp = await disk('propose', second.job.directory, checked, fpath),
      ap = await json(await control('approve', pp, second.session));
    foreign = await disk('commit', second.job.directory, ap);
    assert((await advance(foreign, second.session, 2)).ordinal === 1);
    break;
  }
  assert(foreign);
  const foreignFile = path.join(second.job.directory, foreign.file);
  await assert.rejects(
    restore({
      t,
      scratch,
      files: [foreignFile, ...files.slice(1)],
      src,
      program,
      pem,
      id: bind.id,
      chain: terminal.chain,
      isolated,
      ok,
      sample,
      photoSha: hash(photo),
    }),
    /OBS_PART_ORDER/,
  );
  const catalog = await disk('catalog', job.directory, {
    ordinal: files.length - 1,
  });
  assert.deepEqual(catalog.files, files);
  assert.equal(catalog.chain, terminal.chain);
  await assert.rejects(
    disk('catalog', job.directory, { ordinal: files.length - 2 }),
  );
  const restored = await restore({
    t,
    scratch,
    files: catalog.files,
    src,
    program,
    pem,
    id: bind.id,
    chain: terminal.chain,
    isolated,
    ok,
    sample,
    photoSha: hash(photo),
  });
  const last = await disk('recover', job.directory, {
    ordinal: files.length - 1,
  });
  await src.config({ OBS_TEST_CLOCK_MS: 9 * 3600000 });
  assert(!(await control('ack', last)).ok);
  await src.config({ OBS_TEST_CLOCK_MS: 0 });
  await ok(
    await src.send('/api/platform-login', {
      method: 'POST',
      cookie: session,
      body: { action: 'logout' },
    }),
  );
  assert(!(await control('ack', last)).ok);
  assert(!(await control('plan', { base })).ok);
  console.log(
    JSON.stringify({
      restored,
      files: files.length,
      logicalSteps: steps, firstReady, firstPageMaxR2, firstPageDirectoryLists,
      restoredNestedBodies: nested.length,
      cipherBytes: wire,
      firstGetStats: firstStats,
      peakObservedSourceOps: peak,
      sourceWrites: 0,
      observedAccesses,
      cutCertified: false,
      isolates: 2,
      independentReceiverProcess: true,
      canonicalAfterLostACK: true,
    }),
  );
});

// Test client only: undici's fetch() rewrites Sec-Fetch-Mode to cors.
// The native node:http client passes the isolated harness navigation headers unchanged.
// upstream in Miniflare rewrites ONLY the request URL to the synthetic HTTPS origin.

async function local(w, pathname, { method = 'GET', headers = {}, body } = {}) {
  const url = await w.ready;
  assert.equal(url.hostname, '127.0.0.1');
  return new Promise((resolve, reject) => {
    const req = http.request(
      new URL(pathname, url),
      { method, headers },
      (res) => {
        const h = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2)
          h.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
        resolve(
          new Response(
            [204, 304].includes(res.statusCode) ? null : Readable.toWeb(res),
            { status: res.statusCode, headers: h },
          ),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

async function restore({
  t,
  scratch,
  files,
  src,
  program,
  pem,
  id,
  chain,
  isolated,
  ok,
  sample,
  photoSha,
}) {
  const module = path.join(scratch, 'parts.mjs');
  await build({
    entryPoints: ['scripts/site-backup-observation-parts.mjs'],
    outfile: module,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  const { receiveCipherParts } = await import(module);
  const capture = await receiveCipherParts(files, {
    privateDirectory: scratch,
    id,
    chain,
    origin: src.origin,
    project: src.project,
    program,
    destination: 'private-offline-dot-receiver',
    privateKey: createPrivateKey(pem),
  });
  const receipt = capture.receipt,
    file = path.join(capture.directory, 'observed.backup'),
    h = createHash('sha256');
  for await (const b of createReadStream(file)) h.update(b);
  assert.equal(h.digest('hex'), receipt.fileSha256);
  const exact = await fs.readFile(file);
  for (const secret of [
    sample.password,
    'synthetic-excluded',
    'passwordHash',
    'oldPassword',
    'serviceAccountKey',
  ])
    assert.equal(exact.includes(Buffer.from(secret)), false);
  assert.equal(exact.includes(Buffer.from('synthetic historic report')), true);
  assert(receipt.archiveValidated);
  assert.equal(receipt.cutCertified, false);
  const name = 'directblank',
    project = 'appgprj_synthetic_' + name,
    origin = 'https://' + name + '.synthetic.invalid',
    boot = randomBytes(32).toString('hex'),
    password = randomBytes(32).toString('hex');
  const dst = await isolated(t, name, {
    PROCESS_BACKUP_FRESH_PROJECT_ID: project,
    PROCESS_IMPORT_ENABLED: '1',
    PROCESS_IMPORT_ORIGIN: origin,
    PROCESS_IMPORT_MANIFEST_SHA256: receipt.manifestSha256,
    PROCESS_IMPORT_TARGET_FINGERPRINT: randomBytes(32).toString('hex'),
    PROCESS_OWNER_BOOTSTRAP_ENABLED: '1',
    PROCESS_OWNER_BOOTSTRAP_SECRET: boot,
    PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT: new Date(
      Date.now() + 300000,
    ).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON: JSON.stringify({
      projectId: project,
      targetFingerprint: '',
      checkedAt: new Date().toISOString(),
      reference: 'isolated',
      d1AvailableBytes: 1e8,
      r2AvailableBytes: 3e9,
    }),
  });
  await dst.config({
    PROCESS_IMPORT_CAPACITY_JSON: JSON.stringify({
      projectId: project,
      targetFingerprint: dst.values.PROCESS_IMPORT_TARGET_FINGERPRINT,
      checkedAt: new Date().toISOString(),
      reference: 'isolated',
      d1AvailableBytes: 1e8,
      r2AvailableBytes: 3e9,
    }),
  });
  await ok(
    await dst.send('/api/setup/owner', {
      method: 'POST',
      body: { bootstrapKey: boot, password, confirmation: password },
    }),
  );
  await dst.config({
    PROCESS_OWNER_BOOTSTRAP_ENABLED: '0',
    PROCESS_OWNER_BOOTSTRAP_SECRET: '',
  });
  const cookie = await dst.cookie('frank', password),
    headers = {
      'Content-Type': 'application/octet-stream',
      'X-Backup-Mode': 'fresh',
      'X-Backup-Confirm-Site': origin,
    };
  const post = async (a) =>
    (
      await ok(
        await dst.send('/api/site-backup?action=' + a, {
          method: 'POST',
          cookie,
          headers,
          body: createReadStream(file),
        }),
      )
    ).json();
  const preview = await post('preview');
  assert.equal(preview.digest, receipt.manifestSha256);
  headers['X-Backup-Confirmation'] = preview.confirmation;
  assert((await post('restore')).restored);
  const keys = [
    'routine-equipment/photos/' + photoSha,
    'mold-inspection/photos/' + sample.oldId,
    'piece-calibration/photos/' + sample.docId,
  ];
  for (const k of keys) {
    const media = await dst.bucket.get(k);
    assert(media);
    assert.equal(
      createHash('sha256')
        .update(Buffer.from(await media.arrayBuffer()))
        .digest('hex'),
      k.split('/').at(-1),
    );
  }
  const current = await dst.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first();
  const processRef = JSON.parse(current.payload).__processRecords.values.publishedProcess;
  const restoredProcess = JSON.parse(await (await dst.bucket.get(processRef.key)).text());
  assert.deepEqual(restoredProcess.history.slice(1).map(entry => entry.snapshot.__immutableBody.key),
    sample.nested.map(entry => entry.key));
  for (const { key, digest } of sample.nested) {
    const obj = await dst.bucket.get(key);
    assert(obj);
    assert.equal(sha(Buffer.from(await obj.arrayBuffer())), digest);
  }
  const history = (
    await dst.db
      .prepare('SELECT id,revision FROM state_backups ORDER BY id')
      .all()
  ).results;
  assert.deepEqual(
    history,
    (
      await src.db
        .prepare('SELECT id,revision FROM state_backups ORDER BY id')
        .all()
    ).results,
  );
  return {
    sha256: receipt.fileSha256,
    bytes: (await fs.stat(file)).size,
    manifest: preview.digest,
    verifiedPhotoCount: keys.length,
    historyRows: history.length,
    historicReportVerified: true,
    credentialSentinelsAbsent: true,
    restored: true,
  };
}

test('bounded warm isolate refuses overlapping work, token bursts, recovers; fresh isolate independent', () => {
  let now = 0;
  const init = () =>
    directAdmission({ burst: 3, interval: 100, parallel: 2, clock: () => now });
  const a = init(),
    b = init(),
    one = a.enter(),
    two = a.enter();
  assert(one && two);
  assert.equal(a.enter(), null);
  assert(b.enter());
  one();
  one();
  assert(a.enter());
  two();
  assert.equal(a.enter(), null);
  now = 100;
  assert(a.enter());
});
test('enforced source wrapper counts native statements, R2 calls and bounded content, no spill', async () => {
  let sql = 0,
    r2 = 0,
    cancel = 0;
  const st = {
    first: async () => {
      sql++;
      return 1;
    },
  };
  const raw = {
    DB: {
      prepare: () => st,
      batch: async (s) => {
        sql += s.length;
        return [];
      },
    },
    STATE_ARCHIVE: {
      head: async () => {
        r2++;
        return { etag: 'x' };
      },
      list: async () => {
        r2++;
        return {};
      },
      get: async () => {
        r2++;
        return {
          size: 40 * 1048576 + 1,
          body: {
            cancel: async () => {
              cancel++;
            },
          },
        };
      },
    },
  };
  let b = directBudget(raw),
    db = b.env.DB;
  b.stage('SCHEMA');
  await db.batch(Array.from({ length: 27 }, () => db.prepare('SELECT 1')));
  await assert.rejects(db.prepare('SELECT 1').first(), { message: 'DIRECT_BUDGET_SCHEMA_SQL_CALLS' });
  assert.equal(sql, 27);
  b = directBudget(raw);
  b.stage('ROW');
  for (let i = 0; i < 64; i++) await b.env.STATE_ARCHIVE.head('x');
  await assert.rejects(b.env.STATE_ARCHIVE.head('x'), { message: 'DIRECT_BUDGET_ROW_R2_CALLS' });
  assert.equal(r2, 64);
  b = directBudget(raw);
  b.stage('MEMBERS');
  await assert.rejects(b.env.STATE_ARCHIVE.get('x'), { message: 'DIRECT_BUDGET_MEMBERS_R2_BYTES' });
  assert.equal(cancel, 1);
  assert.throws(() => db.prepare('UPDATE x'), /DIRECT_BUDGET/);
  assert.equal(b.env.STATE_ARCHIVE.put, undefined);
  b = directBudget(raw);
  b.stage('SLOT');
  for (let i = 0; i < 4; i++) await b.env.STATE_ARCHIVE.list();
  await assert.rejects(b.env.STATE_ARCHIVE.list(), {message: 'DIRECT_BUDGET_SLOT_LIST_CALLS'});
  b = directBudget(raw);
  b.stage('AUTH');
  for (let i = 0; i < 64; i++) await b.env.STATE_ARCHIVE.head('x');
  for (let i = 0; i < 7; i++) b.auth();
  assert.throws(() => b.auth(), {message: 'DIRECT_BUDGET_AUTH_TOTAL_CALLS'});
  const oversized = 'x'.repeat(12 * 1048576 + 1);
  b = directBudget({
    DB: { prepare: () => ({ first: async () => oversized }) },
    STATE_ARCHIVE: { head: async () => ({ customMetadata: oversized }) },
  });
  b.stage('ROW');
  await assert.rejects(b.env.DB.prepare('SELECT 1').first(), {message: 'DIRECT_BUDGET_ROW_SQL_BYTES'});
  await assert.rejects(b.env.STATE_ARCHIVE.head('x'), {message: 'DIRECT_BUDGET_ROW_META_BYTES'});
  assert(directBudgetCode('DIRECT_BUDGET_ROW_R2_CALLS'));
  assert(!directBudgetCode('DIRECT_BUDGET_private_R2_CALLS'));
  assert(!directBudgetCode('DIRECT_BUDGET_ROW_object_name'));
  b = directBudget(raw);
  b.stage('untrusted-stage');
  for (let i = 0; i < 4; i++) await b.env.STATE_ARCHIVE.list();
  await assert.rejects(b.env.STATE_ARCHIVE.list(), {message:'DIRECT_BUDGET'});
});
