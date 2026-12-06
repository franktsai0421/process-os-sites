import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  constants,
} from 'node:crypto';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel } from 'miniflare';
import { nativeFixture } from './observation-authenticated-fixture.mjs';
import { allowsMode } from '../lib/site-backup-stage-protocol.mjs';
import { stageRelease } from '../lib/site-backup-stage-release.mjs';
const hash = (b) => createHash('sha256').update(b).digest('hex');
const mkPair = () => generateKeyPairSync('rsa', { modulusLength: 3072 });
const der = (k) => k.export({ format: 'der', type: 'spki' });
test('private staged observation, replacement and delivery from the same retained capture', async (t) => {
  assert.equal(stageRelease, null);
  for (const mode of ['private-v1', 'probe-v1', undefined])
    assert.equal(allowsMode(stageRelease, mode), false);
  assert.equal(allowsMode({ transfer: false }, 'private-v1'), false);
  assert.equal(allowsMode({ transfer: false }, 'probe-v1'), true);
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'stage-route-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const scale = process.env.STAGE_SCALE === '1',
    rsa = mkPair(),
    service = randomBytes(32).toString('hex'),
    signing = randomBytes(32).toString('hex');
  const sweeper = randomBytes(32).toString('hex');
  const p = {
    transfer: true,
    sourceProject: 'appgprj_6ad9abaff47c8191846eb9821034696b',
    sourceOrigin: 'https://process-os-test.franktsai0421.chatgpt.site',
    receiverProject: 'appgprj_synthetic_receiver',
    receiverOrigin: 'https://stage.synthetic.invalid',
    program: '7'.repeat(40),
    run: randomBytes(16).toString('hex'),
    keyVersion: 3,
    kid: hash(der(rsa.publicKey)),
  };
  const plugin = {
    name: 'compile-disposable-pair',
    setup(b) {
      b.onLoad({ filter: /site-backup-stage-release\.mjs$/ }, () => ({
        contents: 'export const stageRelease=' + JSON.stringify(p),
      }));
    },
  };
  const worker = await build({
    entryPoints: ['receivers/private-backup/receiver.mjs'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    plugins: [plugin],
  });
  const receiverOptions = {
    modules: true,
    script: worker.outputFiles[0].text,
    host: '127.0.0.1',
    port: 0,
    cf: false,
    cachePersist: false,
    defaultPersistRoot: path.join(work, 'private-service'),
    d1Databases: { DB: 'private' },
    r2Buckets: { BUCKET: 'private' },
    bindings: {
      STAGE_MODE: 'private-v1',
      STAGE_PROJECT: p.receiverProject,
      STAGE_SOURCE_PROGRAM: p.program,
      STAGE_SWEEP_SHA256: hash(sweeper),
      STAGE_SIGNING_HEX: signing,
      STAGE_RECIPIENT_PRIVATE_JWK: JSON.stringify(
        rsa.privateKey.export({ format: 'jwk' }),
      ),
    },
    log: new Log(LogLevel.NONE),
    outboundService: () => new Response(null, { status: 403 }),
  };
  let receiver = new Miniflare(receiverOptions);
  t.after(() => receiver.dispose());
  let store = await receiver.getD1Database('DB'),
    bucket = await receiver.getR2Bucket('BUCKET');
  const applyMigration = async (name) => {
    const source = await fs.readFile(
      'receivers/private-backup/drizzle/' + name,
      'utf8',
    );
    for (const stmt of source
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean))
      await store.prepare(stmt).run();
  };
  const migrationDir = 'receivers/private-backup/drizzle';
  assert.equal(
    hash(await fs.readFile(migrationDir + '/0000_receiver.sql')),
    '365370d2456c820d1b557135056cff72e92cd4df2d07871a5c38b4655a34ab47',
  );
  assert.equal(
    hash(await fs.readFile(migrationDir + '/meta/0000_snapshot.json')),
    'fc69a7a27e9b448170cb5e9c98d2e062026198f7efe61b23d943e1756c8cefa7',
  );
  const journal = JSON.parse(
    await fs.readFile(migrationDir + '/meta/_journal.json', 'utf8'),
  );
  assert.deepEqual(journal.entries[0], {
    idx: 0,
    version: '6',
    when: 1796565713074,
    tag: '0000_receiver',
    breakpoints: true,
  });
  await applyMigration('0000_receiver.sql');
  await store
    .prepare('INSERT INTO receiver_job(id,scope,expires) VALUES(?,?,?)')
    .bind('old-synthetic', 'old-scope', 1)
    .run();
  await applyMigration('0001_stage.sql');
  assert.equal(
    (
      await store
        .prepare('SELECT scope FROM receiver_job WHERE id=?')
        .bind('old-synthetic')
        .first()
    ).scope,
    'old-scope',
  );
  const marks = {};
  let dropAppend = false,
    dropConfirm = false,
    requests = 0;
  const relay = async (req) => {
    requests++;
    const url = new URL(req.url);
    assert.equal(url.origin, p.receiverOrigin);
    const h = new Headers(req.headers);
    assert.equal(h.get('OAI-Sites-Authorization'), 'Bearer ' + service);
    assert(
      !h.has('Cookie') &&
        !h.has('Authorization') &&
        !h.has('oai-authenticated-user-id'),
    );
    h.delete('OAI-Sites-Authorization');
    const r = await receiver.dispatchFetch(req.url, {
      method: 'POST',
      headers: h,
      body: req.body,
      duplex: 'half',
    });
    if (
      r.ok &&
      ((url.pathname.endsWith('/append') && dropAppend) ||
        (url.pathname.endsWith('/delivered') && dropConfirm))
    ) {
      dropAppend = dropConfirm = false;
      await r.body?.cancel();
      return new Response(null, { status: 503 });
    }
    return new Response(await r.arrayBuffer(), {
      headers: r.headers,
      status: r.status,
    });
  };
  const { isolated, seed, secret, ok, api } = await nativeFixture(
    t,
    true,
    true,
  );
  const s = await isolated(
    t,
    'encryptedobs',
    {
      PROCESS_BACKUP_PRIVATE_FILE_ENABLED: '1',
      OBS_TEST_DIRECTORY_SHUFFLE: '1',
      PROCESS_STAGE_MODE: 'private-v1',
      PROCESS_STAGE_PROGRAM: p.program,
      PROCESS_STAGE_SERVICE_TOKEN: service,
      PROCESS_STAGE_SIGNING_HEX: signing,
      PROCESS_STAGE_CURSOR_HEX: secret(),
      PROCESS_STAGE_RECIPIENT_SPKI: der(rsa.publicKey).toString('base64url'),
    },
    null,
    false,
    true,
    { plugin, relay },
  );
  const sample = await seed(s),
    photos = new Map();
  for (let i = 0; i < (scale ? 68 : 2); i++) {
    const b = Buffer.alloc((scale ? 4 : 1) * 1024 ** 2, i + 1);
    b.set([255, 216, 255, 224]);
    b.set([255, 217], b.length - 2);
    const key = hash(b);
    photos.set('routine-equipment/photos/' + key, key);
    await s.bucket.put('routine-equipment/photos/' + key, b, {
      httpMetadata: { contentType: 'image/jpeg' },
    });
  }
  const route = '/api/site-backup-observation/private-file',
    destination = 'private-offline-dot-receiver';
  await assert.rejects(() =>
    import('../lib/site-backup-stage-protocol.mjs').then(({ privateCall }) =>
      privateCall(
        { ...p, run: 'e'.repeat(32) },
        { sign: signing, service },
        'status',
        {},
        async (url, init) => relay(new Request(url, init)),
      ),
    ),
  );
  const denied = await receiver.dispatchFetch(
    p.receiverOrigin + '/private-stage/v1/status',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  assert.equal(denied.status, 409);
  requests = 0;
  let cookie = await s.cookie('frank', sample.password),
    observations = 0,
    readOnlyWindow = false,
    postDiskDataScans = 0;
  const call = async (op, state, extra = {}, who = cookie) => {
    const r = await s.send(route, {
      method: 'POST',
      cookie: who,
      headers: {
        'X-Observation-Scope': 'v150-portable-business-v2',
        'X-Observation-Destination': destination,
        'X-Stage-Action': op,
        ...(state
          ? {
              'X-Stage-Revision': String(state.rev),
              'X-Stage-Generation': String(state.generation),
            }
          : {}),
        ...extra,
      },
    });
    const content = await r.arrayBuffer();
    const stats = await (await s.send('/synthetic/obs-stats')).json();
    assert.equal(stats.writes, 0);
    observations++;
    if (readOnlyWindow) postDiskDataScans += stats.list;
    return new Response(content, { status: r.status, headers: r.headers });
  };
  const good = async (...args) => {
    const r = await call(...args);
    try {
      return await (await ok(r)).json();
    } catch (e) {
      throw Error(
        'synthetic ' +
          args[0] +
          ' rev ' +
          (args[1]?.rev ?? 0) +
          ' frames ' +
          (args[1]?.frames ?? 0) +
          ' HTTP ' +
          r.status +
          ': ' +
          e.message,
      );
    }
  };
  const bad = async (...args) => assert(!(await call(...args)).ok);
  await bad('open', null, {}, '');
  await bad('open', null, {}, await s.cookie('manager', sample.password));
  assert.equal(requests, 0);
  assert.match(await (await s.send(route, { cookie })).text(), /id="stage"/);
  await s.config({ OBS_TEST_OWNER_GONE_ON_RECHECK: '1' });
  await bad('open');
  assert.equal(requests, 0);
  await s.config({ OBS_TEST_OWNER_GONE_ON_RECHECK: '' });
  await s.config({ PROCESS_STAGE_MODE: 'probe-v1' });
  await receiver.setOptions({
    ...receiverOptions,
    bindings: { ...receiverOptions.bindings, STAGE_MODE: 'probe-v1' },
  });
  store = await receiver.getD1Database('DB');
  bucket = await receiver.getR2Bucket('BUCKET');
  const beforeProbe = requests;
  assert.deepEqual(await good('probe'), { transportVerified: true });
  assert.equal(requests, beforeProbe + 1);
  await bad('open');
  assert.equal(requests, beforeProbe + 1);
  assert.equal(
    (await store.prepare('SELECT COUNT(*) n FROM stage_job').first()).n,
    0,
  );
  assert.equal((await bucket.list()).objects.length, 0);
  await receiver.setOptions(receiverOptions);
  store = await receiver.getD1Database('DB');
  bucket = await receiver.getR2Bucket('BUCKET');
  await s.config({ PROCESS_STAGE_MODE: 'private-v1' });
  await bad('probe');
  await store
    .prepare('INSERT INTO stage_generation(version,kid) VALUES(?,?)')
    .bind(p.keyVersion + 1, hash('synthetic-newer'))
    .run();
  await bad('open');
  assert.equal(
    (await store.prepare('SELECT COUNT(*) n FROM stage_job').first()).n,
    0,
  );
  await store.prepare('DELETE FROM stage_generation').run(); // Reset the negative fixture before enrollment.
  let state = await good('open');
  assert.equal(state.id, p.run);
  await bad('disk', state, { 'X-Stage-File-SHA': hash('unearned') });
  dropAppend = true;
  await bad('step', state);
  state = await good('step', state);
  assert.equal(state.rev, 1);
  assert.equal(state.frames, 0);
  while (state.rev < 2) {
    state = await good('step', state);
    assert.equal(state.frames, 0);
  }
  const durableRevision = state.rev;
  marks.beforeFirstFile = Date.now();
  const older = cookie;
  await ok(
    await s.send('/api/platform-login', {
      method: 'POST',
      cookie: older,
      body: { action: 'logout' },
    }),
  );
  cookie = await s.cookie('frank', sample.password);
  await bad('status');
  state = await good('resume');
  assert.equal(state.rev, durableRevision);
  await bad('resume', null, {}, older);
  // Two contenders at the identical fence may both see the prior state, but
  // the revision advances at most once; a lost response can be retried.
  const concurrent = await Promise.all([
    call('step', state),
    call('step', state),
  ]);
  assert(concurrent.some((r) => r.ok));
  const latest = await good('status');
  assert.equal(latest.rev, state.rev + 1);
  state = latest;
  await store
    .prepare('UPDATE stage_job SET reserved=?')
    .bind(512 * 1024 ** 2)
    .run();
  let blocked = false;
  for (let n = 0; n < 100 && !blocked; n++) {
    const res = await call('step', state);
    if (!res.ok) {
      assert.equal((await res.json()).error, 'OBS_STAGE_REFUSED');
      blocked = true;
    } else state = await res.json();
  }
  assert(blocked);
  assert.equal(state.frames, 0);
  assert.equal((await bucket.list()).objects.length, 0);
  await store.prepare('UPDATE stage_job SET reserved=0').run(); // Reset only the synthetic quota injection.
  while (!state.frames) state = await good('step', state);
  const frameCheckpoint = { ...state },
    superseded = cookie;
  cookie = await s.cookie('frank', sample.password);
  state = await good('resume');
  assert.equal(state.rev, frameCheckpoint.rev);
  assert.equal(state.head, frameCheckpoint.head);
  await bad('status', null, {}, superseded);
  await bad('resume', null, {}, superseded);
  while (!state.finished) state = await good('step', state);
  marks.ready = Date.now();
  assert(state.frames > 5 && state.cutCertified === false);
  if (scale) assert(state.bytes > 281111182);
  const sweepRequest = (cap) =>
    receiver.dispatchFetch(p.receiverOrigin + '/private-stage/v1/sweep', {
      method: 'POST',
      headers: { 'X-Stage-Sweep': cap },
    });
  const original = { ...state },
    loader = path.join(work, 'reader.mjs');
  await build({
    entryPoints: ['scripts/site-backup-staged-receive.mjs'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: loader,
  });
  const { receiveStaged } = await import(loader);
  const landed = [];
  async function output(useBrowser = process.env.STAGE_BROWSER === '1') {
    const pair = mkPair(),
      spki = der(pair.publicKey).toString('base64url');
    const proof = sign(
      'sha256',
      Buffer.from(
        JSON.stringify(['process-dot-export-v1', state.challenge, spki]),
      ),
      {
        key: pair.privateKey,
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: 32,
      },
    ).toString('base64url');
    const headers = {
      'X-Stage-Output-SPKI': spki,
      'X-Stage-Output-Proof': proof,
    };
    await bad('read', state, {
      ...headers,
      'X-Stage-Output-Proof': 'A'.repeat(512),
      'X-Stage-Ordinal': '0',
    });
    const dir = await fs.mkdtemp(path.join(work, 'receiver-')),
      parts = [];
    if (useBrowser) {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        headless: true,
      });
      try {
        const context = await browser.newContext({
          acceptDownloads: true,
          serviceWorkers: 'block',
        });
        await context.route('**/*', async (intercepted) => {
          const req = intercepted.request();
          if (req.url() !== s.origin + route) return intercepted.abort();
          const res = await s.send(route, {
            method: req.method(),
            cookie,
            headers: req.headers(),
          });
          const body = Buffer.from(await res.arrayBuffer()),
            headers = Object.fromEntries(res.headers);
          delete headers['content-encoding'];
          delete headers['content-length'];
          await intercepted.fulfill({ status: res.status, headers, body });
        });
        const page = await context.newPage();
        await page.goto(s.origin + route);
        await page.locator('#stage [data-op="resume"]').click();
        await page.waitForFunction(
          () =>
            document.querySelector('#stage-proof')?.textContent?.length === 64,
        );
        assert.equal(
          await page.locator('#stage-proof').textContent(),
          state.challenge,
        );
        await page.locator('#stage summary').click();
        await page.locator('#stage-key').fill(spki + '.' + proof);
        let start = 0;
        while (start < state.frames) {
          await page.locator('#stage-index').fill(String(start));
          await page.locator('#stage [data-op="read"]').click();
          const btn = page.locator('#stage-save');
          await btn.waitFor();
          const [d] = await Promise.all([
            page.waitForEvent('download'),
            btn.click(),
          ]);
          const filename = d.suggestedFilename(),
            match = /^stage-([a-f0-9]{32})-(\d+)-(\d+)\.sealed$/.exec(filename);
          assert(
            match &&
              match[1] === state.id &&
              Number(match[2]) === start &&
              Number(match[3]) > start,
          );
          start = Number(match[3]);
          const file = path.join(dir, filename);
          await d.saveAs(file);
          parts.push(file);
          await page.waitForFunction(() =>
            document
              .querySelector('#stage-state')
              .textContent.includes('瀏覽器下載'),
          );
        }
      } finally {
        await browser.close();
      }
    } else {
      let lines = [],
        size = 0,
        first = 0;
      for (let n = 0; n < state.frames; n++) {
        const value = await good('read', state, {
          ...headers,
          'X-Stage-Ordinal': String(n),
        });
        const line = JSON.stringify(value) + '\n';
        lines.push(line);
        size += line.length;
        if (
          size >= 8 * 1024 ** 2 ||
          lines.length === 32 ||
          n + 1 === state.frames
        ) {
          const file = path.join(
            dir,
            'stage-' + state.id + '-' + first + '-' + (n + 1) + '.sealed',
          );
          await fs.writeFile(file, lines.join(''), { mode: 0o600, flag: 'wx' });
          parts.push(file);
          first = n + 1;
          size = 0;
          lines = [];
        }
      }
    }
    const out = await receiveStaged(parts, {
      privateDirectory: dir,
      id: state.id,
      chain: state.head,
      kid: p.kid,
      privateKey: pair.privateKey,
      origin: s.origin,
      project: s.project,
      program: p.program,
      destination,
    });
    landed.push(out.receipt);
    return { dir, file: path.join(out.directory, 'observed.backup') };
  }
  let disk = await output();
  marks.firstDiskVerified = Date.now();
  // A storage error on the receiver must not disclose a damaged frame.
  const damaged = await store
    .prepare('SELECT gen,rev FROM stage_frame WHERE job=? AND ordinal=0')
    .bind(state.id)
    .first();
  const affected =
    'private-stage/v1/' + state.id + '/' + damaged.gen + '/' + damaged.rev;
  const originalFrame = await (await bucket.get(affected)).text();
  await bucket.put(affected, 'tamper');
  await assert.rejects(() => output(false));
  await bucket.put(affected, originalFrame);
  const proof = { 'X-Stage-File-SHA': landed[0].fileSha256 };
  state = await good('disk', state, proof);
  assert.equal((await good('disk', state, proof)).disk, state.disk);
  await bad('disk', state, { 'X-Stage-File-SHA': hash('different') });
  assert.equal(state.delivered, null);
  assert.equal((await sweepRequest(sweeper)).status, 204);
  assert.equal((await good('status')).expires, original.expires);
  readOnlyWindow = true;
  marks.ack = Date.now();
  const authRef = JSON.parse(
    (await s.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first())
      .values,
  ).__processRecords.values.platformUsers.key;
  await s.config({ OBS_TEST_STAGE_AUTH_REF: authRef });
  await fs.rm(disk.dir, { recursive: true });
  await receiver.dispose();
  receiver = new Miniflare(receiverOptions);
  store = await receiver.getD1Database('DB');
  bucket = await receiver.getR2Bucket('BUCKET');
  await ok(
    await s.send('/api/platform-login', {
      method: 'POST',
      cookie,
      body: { action: 'logout' },
    }),
  );
  cookie = await s.cookie('frank', sample.password);
  state = await good('resume');
  assert.equal(state.head, original.head);
  disk = await output();
  marks.secondDiskVerified = Date.now();
  assert.equal(landed[0].captureFile.sha256, landed[1].captureFile.sha256);
  assert.equal(landed[0].fileSha256, landed[1].fileSha256);
  const h = createHash('sha256');
  for await (const b of createReadStream(disk.file)) h.update(b);
  assert.equal(h.digest('hex'), landed[0].fileSha256);
  dropConfirm = true;
  await bad('delivered', state, proof);
  const accepted = await good('delivered', state, proof);
  assert.equal(accepted.delivered, accepted.disk);
  assert.equal(accepted.expires, original.expires);
  marks.delivered = Date.now();
  assert.deepEqual(await good('delivered', state, proof), accepted);
  await bad('delivered', state, { 'X-Stage-File-SHA': hash('different') });
  assert.equal(postDiskDataScans, 0);
  readOnlyWindow = false;
  const name = 'stageblank',
    origin = 'https://stageblank.synthetic.invalid',
    project = 'appgprj_synthetic_stageblank',
    fp = secret(),
    pass = secret(),
    setup = secret(),
    receipt = landed[1];
  const target = await isolated(t, name, {
    PROCESS_BACKUP_FRESH_PROJECT_ID: project,
    PROCESS_IMPORT_ENABLED: '1',
    PROCESS_IMPORT_ORIGIN: origin,
    PROCESS_IMPORT_MANIFEST_SHA256: receipt.manifestSha256,
    PROCESS_IMPORT_TARGET_FINGERPRINT: fp,
    PROCESS_OWNER_BOOTSTRAP_ENABLED: '1',
    PROCESS_OWNER_BOOTSTRAP_SECRET: setup,
    PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT: new Date(
      Date.now() + 300000,
    ).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON: JSON.stringify({
      projectId: project,
      targetFingerprint: fp,
      checkedAt: new Date().toISOString(),
      reference: 'isolated',
      d1AvailableBytes: 1e8,
      r2AvailableBytes: 3e9,
    }),
  });
  assert.equal((await target.bucket.list()).objects.length, 0);
  assert.equal(
    (await target.db.prepare('SELECT count(*) n FROM shared_state').first()).n,
    0,
  );
  await ok(
    await target.send('/api/setup/owner', {
      method: 'POST',
      body: { bootstrapKey: setup, password: pass, confirmation: pass },
    }),
  );
  await target.config({
    PROCESS_OWNER_BOOTSTRAP_ENABLED: '0',
    PROCESS_OWNER_BOOTSTRAP_SECRET: '',
  });
  const owner = await target.cookie('frank', pass),
    hdr = {
      'Content-Type': 'application/octet-stream',
      'X-Backup-Mode': 'fresh',
      'X-Backup-Confirm-Site': origin,
    };
  const upload = async (method) =>
    (
      await ok(
        await target.send(api + method, {
          method: 'POST',
          headers: hdr,
          cookie: owner,
          body: createReadStream(disk.file),
        }),
      )
    ).json();
  const prev = await upload('preview');
  hdr['X-Backup-Confirmation'] = prev.confirmation;
  assert((await upload('restore')).restored);
  for (const [key, expected] of photos)
    assert.equal(
      hash(Buffer.from(await (await target.bucket.get(key)).arrayBuffer())),
      expected,
    );
  assert.equal(
    (await target.db.prepare('SELECT count(*) n FROM state_backups').first()).n,
    4,
  );
  const restoredState = JSON.parse(
    (await target.db.prepare('SELECT "values" FROM shared_state').first())
      .values,
  );
  const { values } = restoredState.__processRecords;
  const restoredProcess = JSON.parse(
    await (await target.bucket.get(values.publishedProcess.key)).text(),
  );
  assert.equal(restoredProcess.workflow.cases[0].actor.id, 'employee');
  assert(!JSON.stringify(restoredState).includes(sample.password));
  assert.equal(
    hash(
      Buffer.from(
        await (
          await target.bucket.get('mold-inspection/photos/' + sample.oldId)
        ).arrayBuffer(),
      ),
    ),
    sample.oldId,
  );
  const end = await store
    .prepare('SELECT head,rev,expires,closed FROM stage_job')
    .first();
  assert.equal(end.head, state.head);
  assert.equal(end.closed, 0);
  assert.equal(end.expires, original.expires);
  const allocation = await store
    .prepare(
      'SELECT reserved,(SELECT SUM(size) FROM stage_slot WHERE job=stage_job.id) AS used FROM stage_job',
    )
    .first();
  assert.equal(allocation.used, allocation.reserved);
  assert.equal(
    (
      await store
        .prepare('SELECT COUNT(*) n FROM stage_slot WHERE charged!=1')
        .first()
    ).n,
    0,
  );
  await bucket.put('unrelated/sentinel', 'unrelated');
  const keys = (await bucket.list()).objects
    .map((o) => o.key)
    .filter((k) => k.startsWith('private-stage/'));
  await store
    .prepare('UPDATE stage_job SET expires=? WHERE id=?')
    .bind(Date.now() - 1, state.id)
    .run();
  await bad('status');
  await bad('resume');
  const maintenance = sweepRequest;
  assert(!(await maintenance('untrusted')).ok);
  for (let i = 0; i < keys.length + 5; i++) {
    assert.equal((await maintenance(sweeper)).status, 204);
    if ((await store.prepare('SELECT closed FROM stage_job').first()).closed)
      break;
  }
  assert.equal(
    (await store.prepare('SELECT closed FROM stage_job').first()).closed,
    1,
  );
  for (const k of keys) assert.equal((await bucket.head(k)).size, 0);
  assert(await bucket.head('unrelated/sentinel'));
  t.diagnostic(
    JSON.stringify({
      marks,
      cipherBytes: state.bytes,
      v2Bytes: receipt.fileBytes,
      frames: state.frames,
      sourceRequests: observations,
      sourceWrites: 0,
      postAckDirectoryReads: postDiskDataScans,
      cipherSHA256: receipt.captureFile.sha256,
      v2SHA256: receipt.fileSha256,
      restoredAddedPhotos: photos.size,
      history: 4,
      readyRetainedAfterDisk: true,
      finalConfirmationReplay: true,
      cutCertified: receipt.cutCertified,
    }),
  );
});
