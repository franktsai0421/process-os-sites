// Isolated service-worker event contract. The virtual browser can discard an
// idle worker; it honors ExtendableMessageEvent promises unless explicitly reset.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createWriteStream, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { nativeFixture } from './observation-authenticated-fixture.mjs';
import { createDotJob } from '../scripts/site-backup-dot-job.mjs';
import { serveCipherBatch } from '../lib/site-backup-observation-batch-download.mjs';
import {
  approvedRecipient,
  sealObservationFrame,
} from '../lib/site-backup-observation-seal.mjs';

const origin = 'https://fixture.invalid',
  api = '/api/site-backup-observation/private-file';
const id = '1'.repeat(32),
  token = 'aa9ff14a-20b0-4ecf-91bc-ca40a4d153d4',
  dest = 'private-offline-dot-receiver';
const pattern = /^[a-f0-9]{64}$/;
function dispatch(
  worker,
  kid,
  frames,
  valid,
  stages,
  start = 0,
  job = { id, cursor: 's'.repeat(40) },
) {
  let clock = start,
    serial = 0,
    reads = 0,
    pending = 0,
    receive;
  const timers = new Map(),
    listeners = {},
    source = { type: 'window', url: origin + api };
  const scope = vm.createContext({
    Uint8Array,
    Headers,
    Response,
    ReadableStream,
    URL,
    btoa,
    Date: class extends Date {
      static now() {
        return clock;
      }
    },
    setTimeout: (fn, ms) => {
      timers.set(++serial, { at: clock + ms, fn });
      return serial;
    },
    clearTimeout: (n) => timers.delete(n),
    self: {
      location: { origin },
      addEventListener: (name, fn) => (listeners[name] = fn),
    },
    fetch: async (url, init) => {
      assert.equal(url, api);
      assert.equal(init.method, 'POST');
      assert.equal(init.credentials, 'same-origin');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.referrerPolicy, 'same-origin');
      assert.equal(init.headers['X-Observation-Batch-Check'], '1');
      reads++;
      return Response.json(
        { id: job.id },
        { status: (await valid(reads, init.headers)) ? 200 : 403 },
      );
    },
  });
  receive = vm.runInContext('(' + worker + ')', scope)(api, dest, kid);
  const ticket = {
    op: 'cipher-batch-v1',
    ...job,
    token,
    kid,
    count: frames.length,
    name: 'observation-' + job.id + '-0-' + token + '.jwel-part',
    bytes: frames.reduce((n, f) => n + f.length, 0),
  };
  function arm() {
    const port = {
      postMessage(message) {
        if (message?.index !== undefined)
          queueMicrotask(() => port.onmessage({ data: frames[message.index] }));
        else stages.push(typeof message === 'string' ? message : message.stage);
      },
      close() {},
    };
    listeners.message({
      data: ticket,
      source,
      ports: [port],
      waitUntil(p) {
        pending++;
        p.finally(() => pending--);
      },
    });
  }
  async function advance(ms) {
    clock += ms;
    for (const [n, t] of timers) {
      if (t.at <= clock) {
        timers.delete(n);
        t.fn();
      }
    }
    await Promise.resolve();
  }
  const claim = (over = {}) =>
    receive(
      {
        method: 'GET',
        mode: 'navigate',
        referrer: origin + api,
        headers: new Headers({ 'Sec-Fetch-Site': 'same-origin' }),
        ...over,
      },
      new URL(origin + api + '/transfer/batch/' + token),
    );
  return {
    arm,
    advance,
    claim,
    ticket,
    idle: () => pending === 0,
    reads: () => reads,
  };
}

// Each JWE encrypts actual synthetic JSON with the approved envelope adapter.
// Split into two large frames; adjust only synthetic padding for an exact wire size.
async function fixture() {
  const key = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const rec = approvedRecipient(
    key.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
  );
  const seal = (i, n) =>
    sealObservationFrame(rec, i, { id, page: { pad: 'x'.repeat(n) } });
  const base = await Promise.all([seal(0, 0), seal(1, 0)]);
  const bodyBytes = Buffer.from(base[0].split('.')[3], 'base64url').length;
  const staticSize = base[0].length + 1 - base[0].split('.')[3].length;
  const target = 17483374,
    half = Math.floor((target / 2 - staticSize) * 0.75) - bodyBytes;
  const length = (n) => staticSize + Math.ceil(((n + bodyBytes) * 4) / 3);
  for (let a = half - 4; a <= half + 4; a++)
    for (let b = half - 4; b <= half + 4; b++)
      if (length(a) + length(b) === target) {
        const frames = (await Promise.all([seal(0, a), seal(1, b)])).map((s) =>
          new TextEncoder().encode(s + '\n'),
        );
        assert.equal(frames[0].length + frames[1].length, target);
        return { frames, kid: rec.kid };
      }
  throw Error('fixture size');
}
test('idle eviction/expiry, original owner authorization and exact landed ciphertext', async (t) => {
  const { kid, frames } = await fixture(),
    stages = [];
  const impl = serveCipherBatch.toString();
  const newWorker = (valid = () => true, at = 0) =>
    dispatch(impl, kid, frames, valid, stages, at);
  let sw = newWorker();
  sw.arm();
  assert.equal(stages.pop(), 'ready');
  await sw.advance(31000);
  if (sw.idle()) sw = newWorker(() => true, 31000);
  const r = await sw.claim();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'batch-handoff-proof-'));
  const file = path.join(dir, sw.ticket.name);
  try {
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('content-length'), '17483374');
    assert.match(r.headers.get('content-disposition'), /attachment/);
    assert(stages.includes('accepted'));
    await pipeline(
      Readable.fromWeb(r.body),
      createWriteStream(file, { mode: 0o600, flags: 'wx' }),
    );
    const disk = createHash('sha256');
    for await (const part of createReadStream(file)) disk.update(part);
    const digest = disk.digest('hex'),
      expected = createHash('sha256');
    for (const frame of frames) expected.update(frame);
    assert.equal(digest, expected.digest('hex'));
    assert.match(digest, pattern);
    assert.equal((await fs.stat(file)).size, 17483374);
    assert.equal(stages.at(-1), 'streamed');
    assert.equal(sw.reads(), 3);
    assert.equal((await sw.claim()).status, 403);
    t.diagnostic(
      JSON.stringify({
        sink: 'isolated POSIX receiver',
        bytes: 17483374,
        sha256: digest,
        authReads: sw.reads(),
      }),
    );
    const expired = newWorker();
    expired.arm();
    await expired.advance(45000);
    assert.equal((await expired.claim()).status, 403);
    const denied = newWorker(() => false);
    denied.arm();
    assert.equal((await denied.claim()).status, 403);
    assert.equal(stages.at(-1), 'refused');
    const middle = newWorker((n) => n < 3);
    middle.arm();
    const stopped = await middle.claim();
    await assert.rejects(stopped.arrayBuffer());
    assert.equal(stages.at(-1), 'failed');
    const replaced = newWorker();
    assert.equal((await replaced.claim()).status, 403);
    const forbidden = newWorker();
    forbidden.arm();
    assert.equal((await forbidden.claim({ referrer: '' })).status, 403);
    assert.equal(stages.at(-1), 'request-refused');
    await forbidden.advance(45000);
  } finally {
    await fs.rm(dir, { recursive: true });
    await assert.rejects(fs.stat(dir), { code: 'ENOENT' });
  }
});

test('claimed transfer checks the real isolated owner route before every released frame', async (t) => {
  const { isolated, seed, ok } = await nativeFixture(t, true);
  const src = await isolated(t, 'encryptedobs', {}, undefined, false, true),
    sample = await seed(src);
  await src.config({ PROCESS_BACKUP_PRIVATE_FILE_ENABLED: '1' });
  // Normal local platform logins, against an ephemeral synthetic store.
  const owner = await src.cookie('frank', sample.password),
    staff = await src.cookie('employee', sample.password);
  const call = (cookie, method, headers = {}) =>
    src.send(api, {
      method,
      cookie,
      headers: {
        'X-Observation-Scope': 'v150-portable-business-v2',
        'X-Observation-Destination': dest,
        ...headers,
      },
    });
  const page = await (await ok(await call(owner, 'GET'))).text();
  const challenge = page.match(/id="challenge">([-\w]+)</)[1],
    job = await createDotJob(challenge);
  t.after(() => fs.rm(job.directory, { recursive: true, force: true }));
  const [spki, proof] = job.publicReply.split('.');
  const grant = await ok(
    await call(owner, 'POST', {
      'X-Job-Challenge': challenge,
      'X-Job-Recipient': spki,
      'X-Job-Proof': proof,
    }),
  );
  const binding = grant.headers.get('set-cookie').split(';')[0];
  const session = owner + '; ' + binding;
  const html = await ok(await call(session, 'GET'));
  assert.equal(html.headers.get('referrer-policy'), 'no-referrer');
  const script = await src.send(api + '/transfer/worker.js', {
    cookie: session,
    headers: { 'Service-Worker': 'script' },
  });
  assert.equal(script.status, 200);
  assert.equal(script.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(script.headers.get('service-worker-allowed'), null);
  assert.equal(
    script.headers.get('content-security-policy'),
    "default-src 'none'; connect-src 'self'",
  );
  for (const Origin of ['null', 'https://wrong.synthetic.invalid']) {
    const blocked = await call(session, 'POST', { Origin });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error, 'OBS_ORIGIN');
  }
  const first = await (await ok(await call(session, 'POST'))).json();
  const frames = [];
  let cursor = first.next,
    steps = 0;
  while (frames.length < 2 && cursor) {
    assert(++steps <= 512);
    const next = await (
      await ok(
        await call(session, 'POST', { 'X-Observation-Continuation': cursor }),
      )
    ).json();
    assert.equal(next.id, first.id);
    if (next.frame) frames.push(new TextEncoder().encode(next.frame + '\n'));
    cursor = next.next;
  }
  assert.equal(frames.length, 2);
  assert(cursor);
  const attach = (valid, stages) =>
    dispatch(serveCipherBatch.toString(), job.kid, frames, valid, stages, 0, {
      id: first.id,
      cursor,
    });
  const authorized = async (cookie, h) => {
    const r = await call(cookie, 'POST', h);
    return r.ok && (await r.json()).id === first.id;
  };
  const stages = [];
  const sw = attach((n, h) => authorized(session, h), stages);
  sw.arm();
  const bytes = Buffer.from(await (await sw.claim()).arrayBuffer());
  assert.deepEqual(bytes, Buffer.concat(frames));
  assert.equal(sw.reads(), 3);
  assert(stages.includes('streamed'));
  const lost = attach(
    (n, h) => authorized(n === 1 ? session : staff + '; ' + binding, h),
    [],
  );
  lost.arm();
  const response = await lost.claim();
  await assert.rejects(response.arrayBuffer());
  const stats = await (await src.send('/synthetic/obs-stats')).json();
  assert.deepEqual(
    [stats.writes, stats.dbWrites, stats.objectWrites, stats.cacheWrites],
    [0, 0, 0, 0],
  );
});
