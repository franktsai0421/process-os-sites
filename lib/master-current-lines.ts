import {createHash} from 'node:crypto';
import {approvedVersionEvidence} from './approved-history';
import type {VersionedControl, NumericVersion} from './versioned-shared-workflow';
import {masterCatalogRowId} from './master-document-boundary';
import {cloneDraft, DraftConflict, sameDraftValue, stableDraftJSON} from './shared-draft';
import {parseBeginIdentity} from './workflow-begin';

type Row = Record<string, unknown>;
const originalOwners = ['AB', 'C', 'PROCESS'] as const;
type Owner = typeof originalOwners[number];
const stageCount = new Map([['A', 6], ['B', 5], ['C', 11]]);
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const key = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v === v.trim();
const hash = (v: unknown) => createHash('sha256').update(stableDraftJSON(v)).digest('hex');
function requireProof(value: unknown): asserts value {
  if (!value) throw new DraftConflict('MASTER_PAGE_CUTOVER_REQUIRED', 409);
}
function rows(value: unknown): Row[] {
  requireProof(Array.isArray(value) && value.every(object));
  return value;
}
function reserve(set: Set<string>, id: unknown): string {
  requireProof(key(id) && !set.has(id));
  set.add(id);
  return id;
}
function currentBody(value: unknown): asserts value is Row {
  // Historic bodies may remain verified archive handles. Current evidence cannot.
  requireProof(object(value) && !Object.hasOwn(value, '__immutableBody') && !Object.hasOwn(value, '__liveContent'));
}
function hydrated(value: unknown): void {
  if (Array.isArray(value)) value.forEach(hydrated);
  else if (object(value)) {
    currentBody(value);
    Object.values(value).forEach(hydrated);
  }
}

// The original Begin adds selector IDs to working rows; the immutable source
// and its active mirror must agree verbatim before this comparison is used.
// Construct just the corresponding shallow view, retaining media and extensions.
function normalizedRow(collection: 'products'|'categoryGroups'|'lines', row: Row): Row {
  return {...row, id:masterCatalogRowId(collection, row), ...(collection === 'lines' ? {
    stages:rows(row.stages).map(stage => ({...stage, id:stage.id || 'stage:'+stage.code})),
  } : {})};
}
function nativeView(body: Row, owner: Owner): Row {
  if (owner === 'PROCESS') return Object.fromEntries(Object.entries(body).map(([stage, templates]) =>
    [stage, rows(templates).map(template => ['machine-setting','machine-assembly'].includes(String(template.presetKey)) &&
      !template.equipment ? {...template, equipment:[]} : template)]));
  return {...body, products:rows(body.products).map(row => normalizedRow('products', row)),
    categoryGroups:rows(body.categoryGroups || []).map(row => normalizedRow('categoryGroups', row)),
    lines:rows(body.lines).map(row => normalizedRow('lines', row))};
}

function receiptIntent(receipt: Row): Row {
  requireProof(typeof receipt.fingerprint === 'string');
  let intent: unknown;
  try { intent=JSON.parse(receipt.fingerprint); } catch { requireProof(false); }
  requireProof(object(intent) && key(intent.action));
  if (Object.hasOwn(intent,'commandDigestV1')) {
    requireProof(Object.keys(intent).length === 2 && typeof intent.commandDigestV1 === 'string' &&
      /^[0-9a-f]{64}$/.test(intent.commandDigestV1));
  } else if (intent.action !== 'begin-v1') {
    requireProof(object(receipt.result) && intent.operationId === receipt.result.operationId &&
      key(intent.generation) && key(intent.clientId) && Number.isSafeInteger(intent.sequence) && Number(intent.sequence)>0);
  }
  return intent;
}
function nativeTime(stamp: unknown) {
  requireProof(typeof stamp === 'string');
  const value = Date.parse(stamp);
  requireProof(Number.isFinite(value) && new Date(value).toISOString() === stamp);
  return value;
}
/** A numeric PROCESS draft can be the projection of merely opening the original editor. */
function proveUntouchedProcessDraft(draft: Row, flow: Row, versions: Row[], flows: Row, currentReview?: Row) {
  const previousNumber = versions.reduce((max,v)=>{
    if (v===draft || v.scope!=='PROCESS') return max;
    requireProof(v.number == null || typeof v.number === 'number' || typeof v.number === 'string');
    return Math.max(max,Number(v.number)||0);
  },0);
  requireProof(draft.status === 'draft' && draft.id === 'shared-'+flow.generation &&
    draft.baseVersionId === flow.baseId && (!Object.hasOwn(draft,'parentVersionId') || draft.parentVersionId === flow.baseId) &&
    Number.isSafeInteger(draft.number) && draft.number === previousNumber+1 &&
    draft.revision === flow.revision && key(draft.creatorId) && typeof draft.creatorName === 'string' && draft.creatorName.trim().length>0 &&
    nativeTime(draft.updatedAt) >= nativeTime(draft.createdAt) && sameDraftValue(draft.snapshot,flow.working) &&
    Array.isArray(draft.history) && !draft.history.length &&
    !['submittedAt','submittedBy','reviewedAt','reviewedBy','reviewComment','contentIssues','linkedCaseId'].some(k=>Object.hasOwn(draft,k)) &&
    object(flow.contributors) && !Object.keys(flow.contributors).length && object(flow.receipts));

  const refers = (value: unknown) => value === draft.id || value === flow.generation;
  const linked = (row: Row) => ['id','generation','baseId','baseVersionId','parentVersionId','savedId','linkedCaseId'].some(k=>refers(row[k]));
  requireProof(!versions.some(version => version !== draft && linked(version)));
  for (const source of Object.values(flows)) {
    requireProof(object(source));
    if (source !== flow) requireProof(!refers(source.generation) && !refers(source.baseId) && !refers(source.pendingId));
    for (const entry of [...rows(source.saves),...rows(source.cases)]) {
      requireProof(!linked(entry) && (!Object.hasOwn(entry,'linkedProcess') ||
        object(entry.linkedProcess) && !linked(entry.linkedProcess)));
    }
  }

  // Begin on an empty basis or the preceding approval can prove the generation
  // boundary. A plain Begin can also adopt an existing numeric legacy draft.
  let opened = false, genesis = false, approval: Row | undefined;
  const prior: Row[] = [];
  for (const [operation,receipt] of Object.entries(flow.receipts)) {
    requireProof(object(receipt) && key(receipt.actorId) && object(receipt.result));
    const result = receipt.result;
    requireProof(result.operationId === operation && key(result.generation) && Number.isSafeInteger(result.revision) &&
      Number(result.revision) >= 0 && Number(result.revision) <= Number(flow.revision) &&
      (result.savedId === null || key(result.savedId)) && (result.caseId === null || key(result.caseId)) &&
      !refers(result.savedId) && !refers(result.caseId));
    if (result.generation !== flow.generation) {
      requireProof(Number(result.revision) < Number(flow.revision));
      prior.push(receipt);
      continue;
    }
    requireProof(result.savedId === null && result.caseId === null && result.revision === flow.revision);
    const fingerprint = receiptIntent(receipt);
    if (fingerprint.action === 'begin-v1') {
      let begin;
      try { begin = parseBeginIdentity(fingerprint); } catch { requireProof(false); }
      requireProof(begin && begin.operationId === operation && begin.basis.activeVersionId === flow.baseId &&
        (begin.basis.generation === flow.generation || begin.basis.generation === null) &&
        stableDraftJSON(fingerprint) === receipt.fingerprint);
      if (!begin.basis.openVersionId && result.unchanged === false) {
        requireProof(!opened && receipt.actorId === draft.creatorId);
        opened = true;
        genesis = begin.basis.generation === null;
      } else requireProof(begin.basis.generation === flow.generation && begin.basis.openVersionId === draft.id && begin.basis.openVersionStatus === 'draft' &&
        begin.basis.openVersionRevision === draft.revision && result.unchanged === true);
    } else if (fingerprint.action === 'approve') {
      // Approval changes generation before recording its receipt.
      requireProof(!approval && currentReview && object(currentReview.result) && object(currentReview.result.actor) &&
        currentReview.result.actor.id === receipt.actorId && result.unchanged === false &&
        (Object.hasOwn(fingerprint,'commandDigestV1') || fingerprint.caseId === currentReview.id));
      approval = fingerprint;
    } else {
      requireProof((fingerprint.action === 'apply' || fingerprint.action === 'restore') && result.unchanged === true &&
        (Object.hasOwn(fingerprint,'commandDigestV1') || fingerprint.generation === flow.generation));
    }
  }
  const saves = rows(flow.saves), cases = rows(flow.cases);
  requireProof(opened || approval);
  if (genesis) requireProof(flow.revision === 0 && !prior.length && !cases.length && !saves.length && !approval);
  if (approval) {
    requireProof(currentReview && object(currentReview.actor));
    const submitter = currentReview.actor.id;
    const submits = prior.filter(receipt => object(receipt.result) && receipt.actorId === submitter &&
      receipt.result.revision === Number(flow.revision)-1 && receipt.result.caseId === currentReview.id &&
      receipt.result.savedId === currentReview.savedId && receipt.result.unchanged === false &&
      (Object.hasOwn(approval,'commandDigestV1') || approval.generation === receipt.result.generation));
    requireProof(submits.length === 1);
    const submit = receiptIntent(submits[0]);
    requireProof(submit.action === 'submit' && (Object.hasOwn(submit,'commandDigestV1') ||
      object(submits[0].result) && submit.generation === submits[0].result.generation && submit.savedId === currentReview.savedId));
  }
  const olderSaves = new Set<string>();
  // The writer records pre-Save revisions, which are strictly earlier than a
  // later clean opening. Read only metadata even for immutable archived bodies.
  for (const save of saves) {
    requireProof(key(save.id) && Number.isSafeInteger(save.revision) && Number(save.revision) >= 0 && Number(save.revision) < Number(flow.revision));
    olderSaves.add(save.id);
  }
  for (const review of cases)
    requireProof(key(review.savedId) && olderSaves.has(review.savedId));
}

function proveOriginal(owner: Owner, body: unknown, versions: Row[], flows: Row, retained: Set<string>): string {
  const flow = flows[owner];
  hydrated(body);
  currentBody(body);
  const approved = versions.filter(v => v.scope === owner && v.status === 'approved');
  if (flow !== undefined) requireProof(object(flow) && object(flow.active) && key(flow.active.id));
  const pointer = object(flow) && object(flow.active) ? flow.active.id : undefined;
  const version = pointer ? approved.find(v => v.id === pointer) : approved.length === 1 ? approved[0] : null;
  requireProof(version && key(version.id) && sameDraftValue(version.snapshot, body));
  const open = versions.filter(v => v.scope === owner && ['draft','pending'].includes(String(v.status)));
  if (!object(flow)) {
    requireProof(!open.length);
    return version.id;
  }

  requireProof(flow.schemaVersion === 3 && flow.scope === 'master:'+owner && key(flow.generation) &&
    Number.isSafeInteger(flow.revision) && Number(flow.revision) >= 0 && flow.baseId === version.id &&
    object(flow.active) && object(flow.active.content) && object(flow.receipts));
  retained.add(flow.generation);
  const live = flow.active.content;
  requireProof(sameDraftValue(live, body) || sameDraftValue(live, nativeView(body, owner)));
  const cases = rows(flow.cases), saves = rows(flow.saves);
  const currentReview = cases.find(review => review.id === version.id);
  if (currentReview) {
    requireProof(object(currentReview.actor) && currentReview.status === 'approved' && sameDraftValue(currentReview.content,version.snapshot));
    const control = {versions:[version],activeVersionId:version.id,workflow:flow};
    requireProof(approvedVersionEvidence(control as unknown as VersionedControl<Row>,
      version as unknown as NumericVersion<Row>,true)?.kind === 'approved-case');
  }
  const pending = cases.filter(review => review.status === 'pending');
  requireProof(open.length <= 1 && (flow.pendingId === null ? !pending.length :
    pending.length === 1 && pending[0].id === flow.pendingId && open[0]?.id === flow.pendingId));
  if (owner === 'PROCESS') {
    requireProof(!pending.length && flow.pendingId === null && flow.saved === null && sameDraftValue(flow.working, live));
    if (open.length) proveUntouchedProcessDraft(open[0],flow,versions,flows,currentReview);
  } else {
    // Legacy catalogs can retain work in their own products/groups. Only live
    // rows whose entire topology is provably unchanged may cross this boundary.
    const sameLines = (content: unknown) => {
      currentBody(content);
      requireProof(Array.isArray(content.lines) && (sameDraftValue(content.lines,body.lines) ||
        sameDraftValue(content.lines,live.lines) || sameDraftValue(content.lines,rows(body.lines).map(row => normalizedRow('lines',row)))));
    };
    sameLines(flow.working);
    if (flow.saved !== null) {
      requireProof(object(flow.saved) && key(flow.saved.id));
      const savedId = flow.saved.id;
      const retainedSave = saves.find(row => row.id === savedId);
      requireProof(retainedSave && sameDraftValue(flow.saved.content,retainedSave.content));
      sameLines(flow.saved.content);
    }
    for (const review of pending) {
      requireProof(!Object.hasOwn(review,'linkedProcess') && review.baseId === version.id &&
        object(flow.saved) && review.savedId === flow.saved.id && sameDraftValue(review.content,flow.saved.content) &&
        sameDraftValue(review.before,live));
      sameLines(review.content);
    }
    for (const row of open) {
      requireProof(row.baseVersionId === version.id && (row.status === 'pending' ? pending.length === 1 &&
        sameDraftValue(row.snapshot,pending[0].content) : !pending.length && row.id === 'shared-'+flow.generation &&
        row.revision === flow.revision && sameDraftValue(row.snapshot,flow.working)));
    }
  }
  for (const [collection, reviews] of [[flow.saves, false], [flow.cases, true]] as const) {
    const seen = new Set<string>();
    for (const item of rows(collection)) {
      retained.add(reserve(seen, item.id));
      requireProof(object(item.content));
      if (reviews) requireProof(['approved','returned','withdrawn','pending'].includes(String(item.status)) && object(item.before));
    }
  }
  for (const [operation, receipt] of Object.entries(flow.receipts)) {
    requireProof(object(receipt) && object(receipt.result));
    retained.add(operation);
    for (const id of [receipt.result.operationId, receipt.result.savedId, receipt.result.caseId, receipt.result.generation])
      if (typeof id === 'string') retained.add(id);
  }
  return version.id;
}

function partition(scope: 'AB'|'C', body: Row, stageCodes: Set<string>, productCodes: Set<string>) {
  const expected = scope === 'AB' ? ['A','B'] : ['C'];
  const lines = rows(body.lines);
  requireProof(lines.length === expected.length && expected.every(code => lines.some(line => line.code === code)));
  const routes = new Map<string, Set<string>>(), lineIds = new Set<string>();
  for (const line of lines) {
    requireProof(key(line.code) && typeof line.name === 'string');
    reserve(lineIds, Object.hasOwn(line,'id') ? line.id : masterCatalogRowId('lines',line));
    const stages = rows(line.stages);
    requireProof(stages.length === stageCount.get(line.code));
    const ids = new Set<string>(), codes = new Set<string>();
    for (const stage of stages) {
      requireProof(typeof stage.name === 'string');
      codes.add(reserve(stageCodes, stage.code));
      // Patch paths qualify stage IDs by their parent line. Stage codes are global.
      reserve(ids, Object.hasOwn(stage,'id') ? stage.id : 'stage:'+stage.code);
    }
    routes.set(line.code, codes);
  }
  function route(line: unknown, codes: unknown) {
    const allowed = typeof line === 'string' && routes.get(line);
    requireProof(allowed && Array.isArray(codes) && new Set(codes).size === codes.length && codes.every(code => allowed.has(code)));
  }
  const groups = new Map<string, Row>(), groupIds = new Set<string>();
  for (const group of rows(Object.hasOwn(body,'categoryGroups') ? body.categoryGroups : [])) {
    requireProof(key(group.line) && routes.has(group.line) && typeof group.name === 'string');
    const groupKey = JSON.stringify([group.line,group.name]);
    requireProof(!groups.has(groupKey));
    groups.set(groupKey, group);
    reserve(groupIds, Object.hasOwn(group,'id') ? group.id : masterCatalogRowId('categoryGroups',group));
    if (group.defaultStages != null) route(group.line, group.defaultStages);
  }
  const productIds = new Set<string>();
  for (const product of rows(body.products)) {
    reserve(productCodes, product.code);
    reserve(productIds, Object.hasOwn(product,'id') ? product.id : masterCatalogRowId('products',product));
    route(product.line, product.stages);
    const group = groups.get(JSON.stringify([product.line,product.category]));
    requireProof(product.routeMode === undefined ? !Array.isArray(group?.defaultStages) :
      product.routeMode === 'exception' || product.routeMode === 'group' && Array.isArray(group?.defaultStages) &&
        sameDraftValue(product.stages,group.defaultStages));
  }
  return {lines:cloneDraft(lines.map(line => normalizedRow('lines',line)))};
}

// Only a trusted, unprojected server read may supply this proof. No persistence,
// workflow generation, receipt or review is created here. Original owner values
// and every archive slot keep their object identities even on the success path.
export function currentLinesFirstUse<T>(input: T): T & {linesDraftLayout:'lines-v1'};
export function currentLinesFirstUse(input: unknown) {
  requireProof(object(input) && object(input.active) && Array.isArray(input.versions) &&
    !['linesDraftLayout','pageDraftLayout','legacyPageSources','page'].some(k => Object.hasOwn(input,k)));
  const active = input.active, flows = Object.hasOwn(input,'workflowScopes') ? input.workflowScopes : {};
  requireProof(object(flows) && [...Object.keys(active),...Object.keys(flows)].every(k => originalOwners.some(owner => owner === k)));
  const versions = rows(input.versions), retained = new Set<string>();
  for (const v of versions) {
    reserve(retained, v.id);
    requireProof(originalOwners.some(owner => owner === v.scope) &&
      ['approved','superseded','returned','withdrawn','draft','pending'].includes(String(v.status)) && object(v.snapshot) &&
      !['legacyTopologyHistory','linesHistoryMode','sourceTopologyDigest'].some(k => Object.hasOwn(v,k)));
  }
  const proof = new Map<Owner,string>();
  for (const owner of originalOwners) proof.set(owner, proveOriginal(owner,active[owner],versions,flows,retained));
  const stageCodes = new Set<string>(), productCodes = new Set<string>();
  const snapshot = {AB:partition('AB',active.AB as Row,stageCodes,productCodes),
    C:partition('C',active.C as Row,stageCodes,productCodes)};
  for (const [stage, templates] of Object.entries(active.PROCESS as Row)) {
    requireProof(stageCodes.has(stage));
    rows(templates);
  }
  const sourceVersions = (['AB','C'] as const).map(scope => ({scope,versionId:proof.get(scope)!}));
  const provenance = {linesHistoryMode:'current-only',sourceVersions,sourceTopologyDigest:hash(snapshot)};
  const id = 'page-baseline:LINES:'+hash(provenance);
  requireProof(!retained.has(id));
  const baseline = {id,scope:'LINES',number:1,status:'approved',revision:0,snapshot:cloneDraft(snapshot),...provenance,
    creatorId:'',creatorName:'',createdAt:'',updatedAt:'',history:[]};
  return {...input, linesDraftLayout:'lines-v1', active:{...active,LINES:snapshot}, versions:[...versions,baseline]};
}
