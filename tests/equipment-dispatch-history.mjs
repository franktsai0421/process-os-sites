import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const json = { httpMetadata: { contentType: 'application/json' } };

// Invent all keys and contents locally. No exported catalog or archive is used.
export async function installDispatchHistory(f) {
  const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
  async function store(value, prefix = 'state-records/v1/') {
    const raw = JSON.stringify(value);
    const sha256 = digest(raw);
    const key = prefix + sha256 + '.json';
    await bucket.put(key, raw, json);
    return { key, sha256 };
  }
  let ordinal = 0,
    historyBytes = 0,
    lastBody,
    lastCheckpoint;
  const distinct = new Set();
  async function library(count) {
    const versions = [];
    for (let i = 0; i < count; i++) {
      const revision = ordinal++;
      const items = Array.from({ length: 192 }, (_, j) => ({
        id: 'item-' + j,
        inspectionMode: i === 0 ? 'manual' : 'equipment',
        equipmentId: i === 0 ? '' : 'other-' + (j % 31),
        name: 'Synthetic inspection ' + j,
        drawing: 'fixture-' + revision,
        tolerance: '±0.02 mm',
        method:
          'Inspect mating faces and record the largest measured deviation.',
      }));
      const ref = await store({ items });
      historyBytes += Buffer.byteLength(JSON.stringify({ items }));
      distinct.add(ref.sha256);
      if (i === 0) lastBody = ref;
      versions.push({
        id: 'revision-' + revision,
        status: i === 0 ? 'approved' : 'superseded',
        snapshot: { __immutableBody: ref },
      });
    }
    return { activeVersionId: versions[0].id, versions };
  }
  const empty = { schemaVersion: 1, jobs: [], documents: [], cases: [] };
  const records = {
    routineFqcControl: await store(empty),
    routineIqcControl: await store({
      schemaVersion: 1,
      calendar: empty,
      documents: [],
      cases: [],
    }),
    qualityMasterControl: await store({
      libraries: { fqc: await library(100) },
    }),
    iqcMasterControl: await store(await library(44)),
    ipqcCMasterControl: await store(await library(38)),
  };
  const scopes = {};
  for (let remaining = 245, i = 0; remaining; i++) {
    const count = Math.min(remaining, 1 + (i % 5));
    scopes['scope-' + i] = await library(count);
    remaining -= count;
  }
  records.ipqcABMasterControl = await store({ scopes });
  const audit = [];
  for (let i = 0; i < 12; i++) {
    const id = 'prior-' + i,
      revision = 400 + i,
      intent = digest('intent-' + i);
    const plan = { id: 'plan-' + i, pieces: [{ id }] };
    const doc = { id: 'report-' + i, plan: plan.id, ids: [id], rows: [{ id }] };
    lastCheckpoint = await store(
      {
        schema: 1,
        intent,
        revision,
        beforeHash: digest('before-' + i),
        afterHash: digest('after-' + i),
        ids: [id],
        delta: {
          plans: [[0, plan]],
          docs: [[0, doc]],
          retired: [],
          evictedAudit: [],
        },
        media: [],
      },
      'piece-calibration/recovery/v1/',
    );
    audit.push({
      action: 'calibration-reset',
      intentDigest: intent,
      checkpoint: lastCheckpoint.sha256,
      baseRevision: revision,
      counts: { plans: 1, documents: 1 },
    });
  }
  records.pieceCalibrationLedger = await store({
    schema: 1,
    plans: [],
    docs: [],
    retired: [],
    audit,
  });
  assert.equal(distinct.size, 427);
  const row = await f.db
    .prepare('SELECT revision,"values" FROM shared_state WHERE id=1')
    .first();
  const envelope = JSON.parse(row.values);
  Object.assign(envelope.__processRecords.values, records);
  const result = await f.db
    .prepare(
      'UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?',
    )
    .bind(JSON.stringify(envelope), row.revision)
    .run();
  assert.equal(result.meta.changes, 1);
  return { records, lastBody, lastCheckpoint, historyBytes };
}
