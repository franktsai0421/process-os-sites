// Offline planning only. The caller supplies a separately verified, fully hydrated
// master and independent source pins. This module has no storage capability.
const {createHash} = require('node:crypto');
const load = require('./ipqc-ab-import-harness.cjs')();
const {previewMasterPageSplit} = load('lib/master-page-boundary.ts');
const {approvedMasterPageSource} = load('lib/master-approved-pages.ts');
const {normalizeMasterSnapshot} = load('lib/master-workflow.ts');
const {sameDraftValue, stableDraftJSON} = load('lib/shared-draft.ts');

const scopes = ['AB', 'C', 'PROCESS'];
const closedVersions = new Set(['approved', 'superseded', 'returned', 'withdrawn']);
const closedCases = new Set(['approved', 'returned', 'withdrawn']);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && value.trim().length > 0;
const hash = value => createHash('sha256').update(stableDraftJSON(value)).digest('hex');

function uniqueIds(rows) {
  if (!Array.isArray(rows)) throw Error('INVALID_ORIGINAL_HISTORY');
  const ids = new Set();
  for (const row of rows) {
    if (!record(row) || !id(row.id) || ids.has(row.id)) throw Error('AMBIGUOUS_ORIGINAL_ID');
    ids.add(row.id);
  }
  return ids;
}

function assertCleanOriginals(root, pins) {
  if (['linesDraftLayout', 'pageDraftLayout', 'page', 'legacyPageSources'].some(key => Object.hasOwn(root, key)) ||
      !record(root.active) || (Object.hasOwn(root, 'workflowScopes') && !record(root.workflowScopes)) ||
      [...Object.keys(root.active), ...Object.keys(root.workflowScopes || {})].some(scope => !scopes.includes(scope)))
    throw Error('UNRECOGNIZED_OR_ADOPTED_LAYOUT');
  const ids = uniqueIds(root.versions);
  for (const version of root.versions) {
    if (!scopes.includes(version.scope)) throw Error('UNRECOGNIZED_OR_ADOPTED_LAYOUT');
    if (!closedVersions.has(version.status) || !record(version.snapshot)) throw Error('OPEN_OR_UNKNOWN_LEGACY_VERSION');
  }
  for (const scope of scopes) {
    const active = root.active[scope], flow = root.workflowScopes?.[scope];
    const matches = root.versions.filter(v => v.scope === scope && v.status === 'approved' && sameDraftValue(v.snapshot, active));
    const approval = flow ? matches.find(v => v.id === flow.active?.id) : matches.length === 1 && matches[0];
    if (!record(active) || !approval || approval.id !== pins[scope]) throw Error('ORIGINAL_APPROVAL_PROOF_REQUIRED');
    if (!Object.hasOwn(root.workflowScopes || {}, scope)) continue;
    if (!record(flow) || flow.schemaVersion !== 3 || flow.scope !== 'master:'+scope || !id(flow.generation) ||
        !Number.isSafeInteger(flow.revision) || flow.revision < 0 || flow.baseId !== approval.id ||
        !sameDraftValue(flow.active?.content, active)) throw Error('ORIGINAL_APPROVAL_PROOF_REQUIRED');
    if (flow.saved !== null || flow.pendingId !== null || !sameDraftValue(flow.working, active)) throw Error('OPEN_LEGACY_WORK');
    for (const collection of [flow.saves, flow.cases]) {
      for (const historicalId of uniqueIds(collection)) ids.add(historicalId);
    }
    if (flow.saves.some(save => !record(save.content)) ||
        flow.cases.some(review => !closedCases.has(review.status) || !record(review.before) || !record(review.content)))
      throw Error('OPEN_OR_UNKNOWN_LEGACY_HISTORY');
  }
  return ids;
}

async function prepare({source, pins, outstandingOperations}) {
  if (!Array.isArray(outstandingOperations) || outstandingOperations.length) throw Error('ORIGINAL_RECEIPTS_REQUIRE_RECONCILIATION');
  const preview = await previewMasterPageSplit(source, pins);
  const root = preview.retainedSource.content, sourcePins = preview.sourcePins;
  if (!Number.isSafeInteger(sourcePins.revision + 1)) throw Error('MASTER_PAGE_SOURCE_CHANGED');
  const retainedIds = assertCleanOriginals(root, sourcePins.versions);
  if (preview.issues.length) throw Error(preview.issues[0].code);

  const snapshot = {};
  for (const [scope, expected] of [['AB', ['A', 'B']], ['C', ['C']]]) {
    // Existing row IDs survive verbatim; code-only legacy rows use the same
    // deterministic selectors already used by the original master editor.
    const {lines} = normalizeMasterSnapshot(root.active[scope], scope);
    if (lines.length !== expected.length || expected.some(code => !lines.some(line => line.code === code)))
      throw Error('LINES_PARTITION_MISMATCH');
    snapshot[scope] = {lines};
  }
  const sourceVersions = ['AB', 'C'].map(scope => ({scope, versionId:sourcePins.versions[scope]}));
  // Original AB/C writers stay live. Pin the original version membership once
  // so a later catalog-only approval cannot become historical LINES topology.
  const historicalIds = scope => root.versions.filter(version => version.scope === scope &&
    ['approved','superseded'].includes(version.status)).map(version => version.id);
  const legacyTopologyHistory = {AB:historicalIds('AB'), C:historicalIds('C'), topologyDigest:hash(snapshot)};
  const baselineId = 'page-baseline:LINES:'+hash({sourceVersions, legacyTopologyHistory});
  if (retainedIds.has(baselineId)) throw Error('BASELINE_ID_COLLISION');
  // These fields describe a derived baseline, with no invented review event.
  const baseline = {id:baselineId, scope:'LINES', number:1, status:'approved', snapshot, sourceVersions, legacyTopologyHistory,
    revision:0, creatorId:'', creatorName:'', createdAt:'', updatedAt:'', history:[]};
  root.active.LINES = structuredClone(snapshot);
  root.versions.push(baseline);
  root.linesDraftLayout = 'lines-v1';
  approvedMasterPageSource(root, 'LINES');
  return {sourcePins, candidateDigest:hash(root), root};
}

// Checks the logical master pins from a trusted plan. The storage integration
// independently fences the exact serialized envelope, native actor, and R2 graph.
function assertCurrent(plan, state, phase) {
  if (phase !== 'before-install' && phase !== 'before-rollback') throw Error('INVALID_PLAN_PHASE');
  if (!record(plan.root) || hash(plan.root) !== plan.candidateDigest) throw Error('LINES_CANDIDATE_CHANGED');
  const undo = phase === 'before-rollback';
  if (!record(state) || !record(state.root) || state.revision !== plan.sourcePins.revision + Number(undo) ||
      hash(state.root) !== (undo ? plan.candidateDigest : plan.sourcePins.rootDigest)) throw Error('MASTER_PAGE_SOURCE_CHANGED');
}

module.exports = {prepare, assertCurrent};
if (require.main === module) (async () => {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 256 * 1024 * 1024) throw Error('OFFLINE_INPUT_TOO_LARGE');
    chunks.push(chunk);
  }
  const result = await prepare(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  process.stdout.write(JSON.stringify(result)+'\n');
})().catch(error => {
  const code = error.code || error.message;
  console.error(/^[A-Z][A-Z0-9_]+$/.test(code) ? code : 'INVALID_OFFLINE_INPUT');
  process.exitCode = 1;
});
