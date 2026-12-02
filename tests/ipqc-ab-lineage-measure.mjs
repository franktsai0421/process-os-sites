// Repeated read-only page GETs against isolated records-v1, SQLite and Map R2.
// Run the same file on both source trees and compare the complete response hash.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fixture } from '../scripts/quality-replacement-preview-fixture.cjs';

const load = createRequire(import.meta.url)('../scripts/ipqc-ab-import-harness.cjs')();
const { captureAbColdOrigin } = load('lib/ipqc-ab-local-lineage.ts');
const { createSharedDraft } = load('lib/shared-draft.ts');
const control = load('lib/ipqc-ab.ts').emptyAbControl();
const catalog = { lines: [], products: [], categoryGroups: [] };
const groupCount = 8, itemsPerGroup = 40;
const date = '2026-11-01T00:00:00.000Z';
for (const line of ['A', 'B']) {
  const stage = line + '-ST';
  catalog.lines.push({ code: line, name: line, stages: [{ code: stage, name: 'Synthetic stage' }] });
  for (let index = 1; index <= groupCount / 2; index++) {
    const group = 'G' + index, key = line + ':' + group, product = line + index;
    catalog.categoryGroups.push({ line, name: group, defaultStages: [stage] });
    catalog.products.push({ code: product, name: 'Synthetic product', line, category: group, stages: [stage] });
    const error = { id: key + '-error', code: line + '-' + group + '-ST-L001', line, group,
      stageCode: stage, name: 'Synthetic error', sourceRows: [index], deleted: false };
    const items = Array.from({ length: itemsPerGroup }, (_, i) => ({
      id: key + '-item-' + i, code: error.code + '-' + (i + 1), errorId: error.id,
      standard: 'Synthetic standard ' + i, methodText: 'Synthetic visual check ' + i,
      inspectionMode: 'visual', equipmentId: '', equipmentSnapshot: null, isEnabled: true,
      rules: [{ id: 'rule-' + i, cadence: 'batch', kind: 'custom', name: 'Synthetic sample', value: '3 / lot' }],
      standardPhotos: [], methodPhotos: [], productCodes: [product], sourceRows: [i + 1],
      sourceTool: '', sourceMethod: 'visual', sourceFrequency: '3 / lot', reason: '', deleted: false,
    }));
    const active = { id: key + '-v1', number: 1, status: 'approved', revision: 1,
      snapshot: { errors: [error], items }, baseVersionId: null, creatorId: 'synthetic',
      creatorName: 'Synthetic', createdAt: date, updatedAt: date, history: [] };
    const scope = { line, group, activeVersionId: active.id, versions: [active] };
    control.scopes[key] = scope;
    // Half use adopted groups with historical first access. Both use the
    // production records encoder/decoder to reproduce actual snapshot sharing.
    if (index % 2 === 0) {
      const witness = captureAbColdOrigin(control, key, scope);
      assert.ok(witness);
      const generation = key + '-generation';
      scope.coldOrigin = { ...witness, generation };
      scope.workflow = createSharedDraft('ipqc-ab:' + key, active.snapshot, active.id, generation);
    }
  }
}
const f = await fixture({ masterDataControl: JSON.stringify({ active: { AB: catalog } }),
  ipqcABMasterControl: JSON.stringify(control) });
try {
  const endpoint = 'http://fixture/api/ipqc-ab?caseMetadata=1&equipment=deferred&localLineage=1';
  const { GET } = f.load('app/api/ipqc-ab/route.ts');
  const lineage = f.load('lib/ipqc-ab-local-lineage.ts'), original = lineage.abLocalLineage;
  const shared = f.load('lib/shared-draft.ts'), canonicalize = shared.stableDraftJSON;
  const readObject = f.env.STATE_ARCHIVE.get.bind(f.env.STATE_ARCHIVE);
  let sample, duringLineage = false;
  lineage.abLocalLineage = async (...args) => {
    const start = performance.now();
    duringLineage = true;
    try { return await original(...args); }
    finally { sample.lineageMs = performance.now() - start; duringLineage = false; }
  };
  shared.stableDraftJSON = value => {
    if (duringLineage && Array.isArray(value?.items) && Array.isArray(value?.errors)) sample.snapshotHashes++;
    return canonicalize(value);
  };
  f.env.STATE_ARCHIVE.get = async key => { sample.r2Gets++; return readObject(key); };
  const samples = [];
  let expectedHash;
  for (let round = 0; round <= 11; round++) {
    sample = { snapshotHashes: 0, r2Gets: 0 };
    const start = performance.now();
    const response = await GET(new Request(endpoint, { headers: f.sessions.editor }));
    assert.equal(response.status, 200);
    const raw = await response.text(), body = JSON.parse(raw);
    sample.totalMs = performance.now() - start;
    const hash = createHash('sha256').update(raw).digest('hex');
    expectedHash ??= hash;
    assert.equal(hash, expectedHash);
    assert.equal(Object.keys(body.control.scopes).length, groupCount);
    assert.equal(Object.keys(body.localLineage.groups).length, groupCount);
    for (const [key, scope] of Object.entries(body.control.scopes)) {
      assert.equal(scope.versions[0].snapshot.items.length, itemsPerGroup);
      assert.equal(body.localLineage.groups[key].reason, null);
    }
    sample.responseBytes = Buffer.byteLength(raw);
    if (round) samples.push(sample);
  }
  console.log(JSON.stringify({ kind: 'Synthetic complete AB page GET, in-process handler and JSON readback',
    groupCount, itemsPerGroup, warmups: 1, measured: samples.length, responseSha256: expectedHash, samples }));
} finally { f.close(); }
