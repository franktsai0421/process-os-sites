import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
const require = createRequire(import.meta.url);
const { fixture } = require('../scripts/equipment-atomic-fixture.cjs');
void test('all removal stages batch 53 active/open AB bodies and ignore archives', async () => {
  const baseline = process.env.EQUIPMENT_USAGE_V128_BASELINE === '1';
  // Recreate the observed request shape with invented contents only.
  const headerDelayMs = 30, bodyDelayMs = 5;
  for (let round = 0; round < 3; round++) {
    const h = await fixture();
    try {
      const selected = new Set(), old = new Set();
      let bytes = 0;
      function library(scope, withDraft = false) {
        const versions = (withDraft ? ['approved', 'draft', 'superseded'] : ['approved', 'superseded']).map((status) => {
          const equipmentId = status === 'superseded' ? 'source' : '';
          const snapshot = { items: [{ id: 'measure', name: scope + '/' + status, equipmentId }] };
          const body = JSON.stringify(snapshot);
          const key = 'state-records/v1/' + createHash('sha256').update(body).digest('hex') + '.json';
          (status === 'superseded' ? old : selected).add(key);
          if (status !== 'superseded') bytes += Buffer.byteLength(body);
          return { id: scope + '/' + status, status, snapshot };
        });
        return { activeVersionId: versions[0].id, versions };
      }
      await h.mutate((values) => {
        const scopes = Object.fromEntries(Array.from({ length: 29 }, (_, i) => ['A:' + i, library('A:' + i, i >= 5)]));
        Object.assign(values, {
          qualityMasterControl: JSON.stringify({ libraries: { fqc: library('FQC') } }),
          iqcMasterControl: JSON.stringify(library('IQC')),
          ipqcCMasterControl: JSON.stringify(library('C', true)),
          ipqcABMasterControl: JSON.stringify({ scopes }),
        });
      });
      assert.equal(selected.size, 57);
      let inFlight = 0,
        peak = 0,
        gets = 0;
      const original = h.env.STATE_ARCHIVE.get.bind(h.env.STATE_ARCHIVE);
      h.env.STATE_ARCHIVE.get = async (key) => {
        assert(!old.has(key), "archived standard should not be read");
        if (!selected.has(key)) return original(key);
        gets++;
        inFlight++;
        peak = Math.max(peak, inFlight);
        await delay(headerDelayMs);
        const object = await original(key),
          data = new Uint8Array(await object.arrayBuffer());
        return {
          ...object,
          body: new ReadableStream(
            {
              async pull(controller) {
                await delay(bodyDelayMs);
                controller.enqueue(data);
                controller.close();
                inFlight--;
              },
              cancel() {
                inFlight--;
              },
            },
            { highWaterMark: 0 },
          ),
        };
      };
      const io = { get: 0, head: 0, put: 0, d1Statements: 0 };
      for (const method of ['get', 'head', 'put']) {
        const original = h.env.STATE_ARCHIVE[method].bind(h.env.STATE_ARCHIVE);
        h.env.STATE_ARCHIVE[method] = (...args) => {
          io[method]++;
          return original(...args);
        };
      }
      const prepare = h.env.DB.prepare.bind(h.env.DB);
      h.env.DB.prepare = (...args) => {
        const statement = prepare(...args);
        for (const method of ['first', 'all', 'run']) {
          const original = statement[method].bind(statement);
          statement[method] = (...args) => {
            io.d1Statements++;
            return original(...args);
          };
        }
        return statement;
      };
      const timings = [];
      async function step(name, call) {
        for (const key of Object.keys(io)) io[key] = 0;
        gets = 0;
        peak = 0;
        const started = performance.now(),
          out = await call();
        timings.push({
          ...io,
          name,
          ms: Math.round(performance.now() - started),
          gets,
          peak,
        });
        assert.equal(gets, 57, name);
        assert.equal(inFlight, 0);
        assert(
          baseline ? peak === 2 : peak === 6,
          name + ' concurrency ' + peak,
        );
        return out;
      }
      const res = await step('eligibility', () =>
        h.call('/api/routine-equipment?deletionCheck=source'),
      );
      assert.equal(res.status, 200);
      assert.equal((await res.json()).eligible, true);
      let sequence = 0;
      async function command(action, extra = {}, who = 'editor') {
        const flow = (await h.state()).workflow;
        const body = {
          command: {
            action,
            operationId: randomUUID(),
            clientId: 'synthetic-latency',
            sequence: ++sequence,
            generation: flow.generation,
            expectedRevision: flow.revision,
            ...extra,
          },
        };
        const r = await step(action, () =>
          h.call(
            '/api/routine-equipment/workflow?caseMetadata=1',
            { method: 'POST', body: JSON.stringify(body) },
            who,
          ),
        );
        const json = await r.json();
        assert.equal(r.status, 200, JSON.stringify(json));
        return json.receipt;
      }
      const path = ['equipment', { id: 'source' }],
        row = (await h.state()).workflow.working.equipment.find(
          (r) => r.id === 'source',
        );
      const save = await command('save', {
        moduleAction: 'save-local-v1',
        patches: [{ op: 'remove', path }],
        guards: [{ path, value: row }],
      });
      const submitted = await command('submit', {
        savedId: save.savedId,
        reason: 'Isolated latency verification',
      });
      await command('approve', { caseId: submitted.caseId }, 'reviewer');
      assert(
        !(await h.state()).workflow.active.content.equipment.some(
          (r) => r.id === 'source',
        ),
      );
      console.info(
        '[equipment-usage-latency]',
        JSON.stringify({
          round,
          bytes,
          headerDelayMs,
          bodyDelayMs,
          timings,
        }),
      );
    } finally {
      h.close();
    }
  }
});

void test('concurrent history reads honor the byte budget and release remaining streams after failure', async () => {
  const harness = require('../scripts/ipqc-ab-import-harness.cjs');
  const MiB = 1024 * 1024,
    objects = new Map(),
    entries = [];
  for (const [i, size] of [
    5 * MiB,
    3 * MiB,
    5 * MiB,
    3 * MiB,
    2 * MiB,
    6 * MiB,
    8 * MiB,
    8 * MiB + 1,
  ].entries()) {
    const raw = Buffer.from(
      JSON.stringify({ x: String(i) + 'x'.repeat(size - 9) }),
    );
    assert.equal(raw.length, size);
    const hash = createHash('sha256').update(raw).digest('hex'),
      key = 'state-records/v1/' + hash + '.json';
    objects.set(key, raw);
    entries.push({ ref: { key, sha256: hash } });
  }
  let reads = 0,
    opened = 0,
    peak = 0,
    bytes = 0,
    peakBytes = 0,
    cancelled = 0,
    corrupt = false;
  const reader = harness({
    STATE_ARCHIVE: {
      async get(key) {
        const raw = objects.get(key);
        reads++;
        opened++;
        peak = Math.max(peak, opened);
        if (corrupt && key === entries[0].ref.key) {
          opened--;
          return null;
        }
        return {
          size: raw.length,
          body: new ReadableStream(
            {
              async pull(controller) {
                bytes += raw.length;
                peakBytes = Math.max(peakBytes, bytes);
                await delay(4);
                controller.enqueue(raw);
                controller.close();
                bytes -= raw.length;
                opened--;
              },
              cancel() {
                cancelled++;
                opened--;
              },
            },
            { highWaterMark: 0 },
          ),
        };
      },
    },
  })('lib/equipment-record-reader.ts');
  const verified = [];
  await reader.visitEquipmentRecords(
    entries.slice(0, 6),
    async (entry) => {
      verified.push(entry.ref.sha256);
    },
    undefined,
    6,
  );
  assert.equal(reads, 6);
  assert.equal(peak, 6);
  assert.equal(peakBytes, 8 * MiB);
  assert.equal(opened, 0);
  assert.equal(verified.length, 6);
  corrupt = true;
  await assert.rejects(
    reader.visitEquipmentRecords(
      entries.slice(0, 6),
      async () => assert.fail('invalid batch visited'),
      undefined,
      6,
    ),
    /MISSING/,
  );
  assert.equal(opened, 0);
  assert.equal(cancelled, 5);
  corrupt = false;
  peak = 0;
  await reader.visitEquipmentRecords(entries.slice(0, 7), async () => {});
  assert.equal(peak, 4);
  assert.equal(opened, 0);
  await assert.rejects(
    reader.visitEquipmentRecords(
      entries.slice(7),
      async () => assert.fail('oversize object visited'),
      undefined,
      6,
    ),
    /SIZE/,
  );
  assert.equal(cancelled, 6);
  assert.equal(opened, 0);
});
