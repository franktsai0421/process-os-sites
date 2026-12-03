import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import operations from '../scripts/ipqc-c-operation-fixture.cjs';
import {pngFixture} from './photo-fixtures.mjs';

const bytes = pngFixture({width: 8, height: 8});
const id = createHash('sha256').update(bytes).digest('hex');
const photoKey = `routine-equipment/photos/${id}`;
const url = 'http://fixture/api/routine-equipment/photo';
const authorities = ['platformUsers', 'processCustomRoles', 'processRoleTemplateOverrides', 'maintenanceMode', 'processAccessControl'];

async function photos(t) {
  const f = await operations.fixture({processCustomRoles: '[]', processRoleTemplateOverrides: '{"staff":{}}',
    maintenanceMode: '0', processAccessControl: '{}', unrelated: '"Synthetic unrelated record"'});
  t.after(() => f.close());
  const records = JSON.parse(f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').get().values).__processRecords.values;
  const bucket = f.env.STATE_ARCHIVE;
  const handler = f.load('app/api/routine-equipment/photo/route.ts');
  const mediaCalls = [];
  // The shared in-memory bucket stores bytes. Retain submitted R2 HTTP metadata for GET, too.
  let metadata;
  for (const operation of ['get', 'head', 'put']) {
    const original = bucket[operation].bind(bucket);
    bucket[operation] = async (key, ...args) => {
      if (key === photoKey) mediaCalls.push(operation);
      const result = await original(key, ...args);
      if (key === photoKey && operation === 'put') metadata = args[1]?.httpMetadata;
      if (key === photoKey && operation === 'get' && result) result.httpMetadata = metadata;
      return result;
    };
  }
  function call(method, who = 'editor', headers = {}) {
    return handler[method](new Request(method === 'GET' ? `${url}?id=${id}` : url, {
      method, headers: {...f.sessions[who], 'Content-Type': 'image/png', ...headers},
      ...(method === 'PUT' ? {body: bytes} : {}),
    }));
  }
  return {f, bucket, records, mediaCalls, call};
}

// Block the first aggregate GET. Before it completes, all five selected auth
// objects (including readState's access policy) must have started and only those.
async function checkOverlap(p, method) {
  const sorted = keys => keys.toSorted((a, b) => a.localeCompare(b));
  const keys = sorted(authorities.map(name => p.records[name].key));
  const seen = [];
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const original = p.bucket.get.bind(p.bucket);
  p.bucket.get = async key => {
    seen.push(key);
    if (seen.length === 1) {
      started.resolve();
      await release.promise;
    }
    return original(key);
  };
  const work = p.call(method, method === 'GET' ? 'viewer' : 'editor');
  try {
    await Promise.race([started.promise, work.then(() => assert.fail('No authority read'))]);
    await tick();
    const blocked = [...seen];
    release.resolve();
    const response = await work;
    assert.deepEqual(sorted(blocked), keys);
    assert.deepEqual(sorted(seen.filter(key => key !== photoKey)), keys);
    return response;
  } finally {
    release.resolve();
    p.bucket.get = original;
  }
}

test('photo PUT and GET overlap only their selected authority reads and preserve content-addressed bytes', async t => {
  const p = await photos(t);
  const upload = await checkOverlap(p, 'PUT');
  assert.equal(upload.status, 200);
  assert.deepEqual(await upload.json(), {id, url: `/api/routine-equipment/photo?id=${id}`});
  assert.deepEqual(p.f.objects.get(photoKey), bytes);
  assert.deepEqual(p.mediaCalls.splice(0), ['head', 'put']);
  const repeated = await p.call('PUT');
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).id, id);
  assert.deepEqual(p.mediaCalls.splice(0), ['head']);
  const read = await checkOverlap(p, 'GET');
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('Content-Type'), 'image/png');
  assert.equal(read.headers.get('Cache-Control'), 'no-store');
  assert.equal(read.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);
  assert.deepEqual(p.mediaCalls, ['get']);
});

test('denied roles, revoked sessions and corrupt selected authorization cannot access the photo object', async t => {
  const p = await photos(t);
  p.f.objects.set(photoKey, bytes);
  assert.equal((await p.call('PUT', 'viewer')).status, 403);
  assert.equal((await p.call('GET', 'anonymous')).status, 403);
  assert.equal((await p.call('PUT', 'editor', {Origin: 'https://other.invalid'})).status, 403);
  assert.equal((await p.call('PUT', 'editor', {'Content-Type': 'text/plain'})).status, 415);
  assert.equal((await p.call('PUT', 'editor', {'Content-Length': '5000001'})).status, 413);
  p.f.env.PROCESS_SESSION_REVOCATION_ENABLED = '1';
  const token = p.f.sessions.editor.Cookie.split('=').slice(1).join('=');
  const original = p.bucket.get.bind(p.bucket);
  p.bucket.get = async key => {
    const object = await original(key);
    if (key === p.records.platformUsers.key) {
      await p.f.load('lib/session-revocation.ts').revokeSession(token, Date.now() + 60000);
      p.bucket.get = original;
    }
    return object;
  };
  assert.equal((await p.call('PUT')).status, 403);
  assert.equal((await p.call('GET')).status, 403);
  p.f.objects.set(p.records.processRoleTemplateOverrides.key, Buffer.from('[]'));
  assert.equal((await p.call('GET', 'viewer')).status, 503);
  assert.equal((await p.call('PUT', 'viewer')).status, 503);
  assert.deepEqual(p.mediaCalls, []);
});
