// Offline only. Reads an independently pinned, fully hydrated snapshot from stdin.
// The caller controls staging, CAS and rollback. This command has no storage binding.
const {createHash} = require('node:crypto');
const load = require('./ipqc-ab-import-harness.cjs')();
const {previewMasterPageSplit} = load('lib/master-page-boundary.ts');
const {masterPageWorkflowAdapter} = load('lib/master-page-workflow.ts');
const {normalizeMasterSnapshot} = load('lib/master-workflow.ts');
const {approvedMasterProcessSource} = load('lib/master-approved-pages.ts');
const {sameDraftValue, stableDraftJSON} = load('lib/shared-draft.ts');
const hash = value => createHash('sha256').update(stableDraftJSON(value)).digest('hex');
const scopes = ['AB', 'C', 'PROCESS'];

async function prepare({source, pins, outstandingOperations}) {
  if (!Array.isArray(outstandingOperations) || outstandingOperations.length)
    throw Error('ORIGINAL_RECEIPTS_REQUIRE_RECONCILIATION');
  const preview = await previewMasterPageSplit(source, pins);
  const root = preview.retainedSource.content;
  if (Object.hasOwn(root, 'pageDraftLayout') || Object.hasOwn(root, 'page') || Object.hasOwn(root, 'legacyPageSources') ||
      [...Object.keys(root.active), ...Object.keys(root.workflowScopes || {}), ...root.versions.map(v => v.scope)]
        .some(scope => !scopes.includes(scope))) throw Error('UNRECOGNIZED_OR_ADOPTED_LAYOUT');

  const ids = new Set();
  for (const version of root.versions) {
    if (typeof version.id !== 'string' || !version.id || ids.has(version.id)) throw Error('AMBIGUOUS_VERSION_ID');
    ids.add(version.id);
    if (['pending', 'pending-test'].includes(version.status) || version.scope !== 'PROCESS' && version.status === 'draft')
      throw Error('OPEN_LEGACY_VERSION');
  }
  for (const scope of scopes) {
    const flow = root.workflowScopes?.[scope];
    const matches = root.versions.filter(v => v.scope === scope && v.status === 'approved' && sameDraftValue(v.snapshot, root.active[scope]));
    const chosen = flow ? matches.find(v => v.id === flow.active?.id) : matches.length === 1 && matches[0];
    if (!chosen || chosen.id !== preview.sourcePins.versions[scope] || flow && (flow.scope !== 'master:'+scope ||
        !sameDraftValue(flow.active.content, chosen.snapshot))) throw Error('ORIGINAL_APPROVAL_PROOF_REQUIRED');
  }
  // A PROCESS-only draft stays under its original writer. An open catalog draft
  // would lose its editing entry after cutover and must be resolved there first.
  const blocking = preview.issues.find(i => !(i.scope === 'PROCESS' &&
    ['LEGACY_WORKING_REQUIRES_EXPLICIT_CUTOFF_DECISION','LEGACY_SAVED_REQUIRES_RETENTION_PLAN'].includes(i.code)));
  if (blocking) throw Error(blocking.code);
  approvedMasterProcessSource(root);
  const normalized = Object.fromEntries(['AB','C'].map(scope => [scope, normalizeMasterSnapshot(root.active[scope], scope)]));
  for (const doc of preview.documents) {
    const scope = doc.page === 'LINES' ? 'LINES' : doc.page+'.catalog';
    const snapshot = doc.page === 'LINES'
      ? {AB:{lines:normalized.AB.lines}, C:{lines:normalized.C.lines}}
      : {products:normalized[doc.page].products, categoryGroups:normalized[doc.page].categoryGroups};
    const sourceVersions = doc.sources.map(({scope,versionId}) => ({scope,versionId}));
    const id = 'page-baseline:'+scope+':'+hash({sourceVersions,snapshot});
    if (ids.has(id)) throw Error('BASELINE_ID_COLLISION');
    // Derived formal baseline. No invented review, person, timestamp or case.
    root.versions.push({id,scope,number:1,status:'approved',snapshot,sourceVersions,
      revision:0,creatorId:'',creatorName:'',createdAt:'',updatedAt:'',history:[]});
    root.active[scope] = structuredClone(snapshot);
  }
  root.legacyPageSources = {AB: preview.sourcePins.versions.AB, C: preview.sourcePins.versions.C};
  root.pageDraftLayout = 'page-v1';
  for (const page of ['AB','C','LINES']) masterPageWorkflowAdapter(page).parse(JSON.stringify(root));
  return {sourcePins:preview.sourcePins, candidateDigest:hash(root), root};
}
module.exports = {prepare};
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
