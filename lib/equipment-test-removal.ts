import {
  fixtureStandardEvidence,
  type FixtureStandardEvidence,
} from './equipment-fixture-standards';
import {
  equipmentTestLineage,
  type EquipmentLineage,
} from './equipment-test-lineage';
import { createHash } from 'node:crypto';
import { env } from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import { RESET_ORIGIN, RESET_PROJECT } from './routine-reset-authority';
import { can, identity, type State } from './process-state';
import { stableDraftJSON } from './shared-draft';
import type { EquipmentSharedControl } from './equipment-workflow';
import {
  blockingEquipmentStandards,
  standardKeys,
} from './piece-calibration-master';
import { readLedger } from './piece-calibration.mjs';
import { maximumJsonBytes } from './snapshot-redaction.mjs';
import { importNamespace, manifestLimit } from './snapshot-hosted-transfer.mjs';
import {
  verifiedResetPredecessor,
  verifyResetArchiveMedia,
} from './piece-calibration-checkpoint.mjs';

const resetPurpose = 'remove-reset-verified-test-fixture-v1';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha = /^[0-9a-f]{64}$/;
const digest = (s: string | Uint8Array) =>
  createHash('sha256').update(s).digest('hex');
type Grant = {
  purpose: string;
  projectId: string;
  origin: string;
  dbTarget: string;
  transferId: string;
  ownerId: string;
  bootstrapAttemptId: string;
  programCommit: string;
  expiresAt: string;
  pieceId: string;
  creationCaseId: string;
  creationSaveOperationId: string;
  creationRowSha256: string;
  ledgerSha256: string;
  resetCheckpoints?: string[];
};

// Set only by the TEST environment owner after verifying the original fixture creation.
export function testRemovalGrant(request: Request): Grant | null {
  const config = env as typeof env & {
    PROCESS_EQUIPMENT_TEST_REMOVAL?: string;
    PROCESS_PROGRAM_COMMIT?: string;
  };
  return parseSelection(
    request,
    config.PROCESS_EQUIPMENT_TEST_REMOVAL,
    config.PROCESS_PROGRAM_COMMIT,
    false,
  );
}

// An owner acceptance selection can only be consumed by the dedicated GET.
// Its distinct purpose is invalid in the removal binding, even if copied there.
export function fixtureDiagnosticSelection(request: Request): Grant | null {
  const flags = env as typeof env & {
    PROCESS_EQUIPMENT_TEST_DIAGNOSTIC?: string;
    PROCESS_PROGRAM_COMMIT?: string;
  };
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.searchParams.size !== 1 ||
    !url.searchParams.has('fixtureDiagnostic') ||
    request.headers.has('Authorization') ||
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    (request.headers.has('Origin') &&
      request.headers.get('Origin') !== RESET_ORIGIN)
  )
    return null;
  return parseSelection(
    request,
    flags.PROCESS_EQUIPMENT_TEST_DIAGNOSTIC,
    flags.PROCESS_PROGRAM_COMMIT,
    true,
  );
}

function parseSelection(
  request: Request,
  raw: string | undefined,
  programCommit: string | undefined,
  diagnostic: boolean,
): Grant | null {
  if (
    !raw ||
    raw.length > 4096 ||
    hosting.project_id !== RESET_PROJECT ||
    new URL(request.url).origin !== RESET_ORIGIN
  )
    return null;
  try {
    const g = JSON.parse(raw) as Grant & { issuedAt?: string };
    const now = Date.now();
    if (diagnostic) {
      const from = Date.parse(g.issuedAt ?? ''),
        to = Date.parse(g.expiresAt);
      if (
        !(from <= now && now < to && to - from <= 15 * 60_000) ||
        g.pieceId !== new URL(request.url).searchParams.get('fixtureDiagnostic')
      )
        return null;
    }
    if (
      !(diagnostic
        ? g.purpose === 'inspect-unused-test-fixture-eligibility-v1' &&
          !Object.hasOwn(g, 'resetCheckpoints')
        : g.purpose === 'remove-verified-test-fixture-v1'
          ? !Object.hasOwn(g, 'resetCheckpoints')
          : g.purpose === resetPurpose &&
            Array.isArray(g.resetCheckpoints) &&
            g.resetCheckpoints.length > 0 &&
            g.resetCheckpoints.every(
              (h) => typeof h === 'string' && sha.test(h),
            ) &&
            new Set(g.resetCheckpoints).size === g.resetCheckpoints.length) ||
      g.projectId !== RESET_PROJECT ||
      g.origin !== RESET_ORIGIN ||
      !/^[a-f0-9]{40}$/.test(g.programCommit) ||
      /^0+$/.test(g.programCommit) ||
      g.programCommit !== programCommit ||
      !Number.isFinite(Date.parse(g.expiresAt)) ||
      Date.now() >= Date.parse(g.expiresAt) ||
      ![g.pieceId, g.creationCaseId, g.creationSaveOperationId].every(
        (v) => typeof v === 'string' && uuid.test(v),
      ) ||
      ![g.dbTarget, g.creationRowSha256, g.ledgerSha256].every(
        (v) => typeof v === 'string' && sha.test(v),
      ) ||
      ![g.transferId, g.ownerId, g.bootstrapAttemptId].every(
        (v) => typeof v === 'string' && v.length > 0 && v.length <= 200,
      )
    )
      return null;
    return g;
  } catch {
    return null;
  }
}

export function fixtureRemovalFence(g: Grant, lineage: EquipmentLineage) {
  return {
    predicate: `EXISTS (${lineage.sql}) AND unixepoch('now') < ?`,
    params: [...lineage.params, Math.floor(Date.parse(g.expiresAt) / 1000)],
  };
}
export async function fixtureRemovalActor(
  request: Request,
  state: State,
  g: Grant,
) {
  const actor = await identity(request, state);
  return (
    !!actor &&
    actor.role === 'admin' &&
    (await can(request, state, 'equipment.view')) &&
    (await can(request, state, 'equipment.delete')) &&
    (await equipmentTestLineage(g))
  );
}

// Use the shared-state revision actually installed at activation. A copied Reset
// receipt can be valid in its source database and still predate this generation.
async function importBoundary(g: Grant, lineage: EquipmentLineage) {
  const transfer = await env.DB.prepare(
    `
    SELECT t.created_at,t.manifest_key,t.manifest_sha,r.bytes,r.sha256
    FROM process_snapshot_transfers t
    JOIN process_snapshot_activations a ON a.transfer_id=t.id AND a.phase='active'
    JOIN process_snapshot_resource_audits r ON r.transfer_id=t.id AND r.resource='db/shared_state'
    WHERE t.id=? AND t.target=? AND t.phase='integrity-verified' AND EXISTS (${lineage.sql})`,
  )
    .bind(g.transferId, g.dbTarget, ...lineage.params)
    .first<{
      created_at: number;
      manifest_key: string;
      manifest_sha: string;
      bytes: number;
      sha256: string;
    }>();
  if (
    !transfer ||
    !Number.isSafeInteger(transfer.created_at) ||
    transfer.created_at <= 0 ||
    !Number.isSafeInteger(transfer.bytes) ||
    transfer.bytes < 1 ||
    transfer.bytes > maximumJsonBytes
  )
    return null;
  const prefix = importNamespace + g.transferId + '/';
  if (transfer.manifest_key !== prefix + 'manifest.json') return null;
  const readPinned = async (key: string, hash: string, max: number) => {
    const obj = await env.STATE_ARCHIVE.get(key);
    if (!obj || obj.size > max) return null;
    const bytes = new Uint8Array(await obj.arrayBuffer());
    return digest(bytes) === hash ? bytes : null;
  };
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const manifest = await readPinned(
    transfer.manifest_key,
    transfer.manifest_sha,
    manifestLimit,
  );
  if (!manifest) return null;
  const source = JSON.parse(decoder.decode(manifest));
  const raw = new Uint8Array(transfer.bytes);
  let offset = 0;
  for (const c of source.chunks) {
    if (c.resource !== 'db/shared_state') continue;
    if (
      !/^c[0-9]+$/.test(c.id) ||
      c.offset !== offset ||
      c.totalBytes !== raw.length ||
      !Number.isSafeInteger(c.bytes) ||
      c.bytes < 1 ||
      c.bytes > raw.length - offset
    )
      return null;
    const bytes = await readPinned(
      prefix + 'chunks/' + c.id,
      c.sha256,
      c.bytes,
    );
    if (!bytes || bytes.length !== c.bytes) return null;
    raw.set(bytes, offset);
    offset += bytes.length;
  }
  if (offset !== raw.length || digest(raw) !== transfer.sha256) return null;
  const rows = JSON.parse(decoder.decode(raw));
  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    rows[0].id !== 1 ||
    !Number.isSafeInteger(rows[0].revision) ||
    rows[0].revision < 0 ||
    rows[0].revision !== source.source?.revision
  )
    return null;
  return { revision: rows[0].revision, at: transfer.created_at };
}

// Full decoded immutable records only. A UUID anywhere in a standard or transfer
// is conservatively treated as use, including older workflow bodies and receipts.
export async function verifyFixtureRemoval(
  request: Request,
  state: State,
  control: EquipmentSharedControl,
  g: Grant,
  standardEvidence?: FixtureStandardEvidence,
) {
  const lineage = await fixtureRemovalActor(request, state, g);
  if (!lineage) return false;
  const id = g.pieceId,
    flow = control.workflow;
  const birth = flow?.cases.find(
    (c) => c.id === g.creationCaseId && c.status === 'approved',
  );
  const receipt = flow?.receipts[g.creationSaveOperationId];
  const firstSave = flow?.saves.find((save) =>
    save.content.equipment.some((row) => row.id === id),
  );
  if (
    !birth ||
    !firstSave ||
    !receipt ||
    receipt.result.operationId !== g.creationSaveOperationId ||
    receipt.result.savedId !== firstSave.id ||
    receipt.result.unchanged !== false ||
    receipt.result.caseId !== null ||
    receipt.result.revision !== firstSave.revision + 1 ||
    firstSave.actor.id !== receipt.actorId ||
    !Object.values(flow!.receipts).some(
      (entry) =>
        entry.result.caseId === birth.id &&
        entry.result.savedId === birth.savedId &&
        entry.result.generation === receipt.result.generation,
    ) ||
    birth.before.equipment.some((row) => row.id === id)
  )
    return false;
  const newRow = birth.content.equipment.find((e) => e.id === id);
  if (!newRow || digest(stableDraftJSON(newRow)) !== g.creationRowSha256)
    return false;
  const initial = control.versions.find((v) => v.id === birth.id);
  const current = control.versions
    .find((v) => v.id === control.activeVersionId)
    ?.equipment.find((e) => e.id === id);
  if (
    !initial ||
    !current ||
    current.enabled !== false ||
    !initial.equipment.some((row) => row.id === id)
  )
    return false;
  if (
    control.versions.some((v) =>
      v.equipment.some(
        (e) =>
          e.id === id &&
          (e.sourceRow != null ||
            e.effectiveAt ||
            e.photoSource ||
            e.sourceReference ||
            e.sourceStandardLinks ||
            (v.number < initial.number &&
              v.history.some(
                (h) => h.action === 'approved' || h.action === 'approve',
              ))),
      ),
    )
  )
    return false;
  if (
    [
      control.pendingReplacements,
      control.issues,
      (
        control as EquipmentSharedControl & {
          calibrationApprovedDates?: unknown;
        }
      ).calibrationApprovedDates,
      (control as EquipmentSharedControl & { calibrationUnavailable?: unknown })
        .calibrationUnavailable,
    ].some((v) => JSON.stringify(v ?? null).includes(id))
  )
    return false;
  if (state.recordStorage) {
    const evidence =
      standardEvidence ?? (await fixtureStandardEvidence(state, id));
    if (evidence.state !== state || evidence.piece !== id || evidence.mentioned)
      return false;
  } else {
    if (
      standardKeys.some((key) => !state.values[key]) ||
      blockingEquipmentStandards(state.values, id).length
    )
      return false;
    for (const key of standardKeys) {
      const value = JSON.parse(state.values[key]);
      if (
        key === 'qualityMasterControl' &&
        !Array.isArray(value.libraries?.fqc?.versions)
      )
        return false;
      if (
        key === 'ipqcABMasterControl' &&
        (!value.scopes ||
          typeof value.scopes !== 'object' ||
          Array.isArray(value.scopes))
      )
        return false;
      if (
        key !== 'ipqcABMasterControl' &&
        key !== 'qualityMasterControl' &&
        !Array.isArray(value.versions)
      )
        return false;
      const text = state.values[key];
      if (text.includes('__immutableBody') || text.includes(id)) return false;
    }
  }
  if (!state.values.pieceCalibrationLedger) return false;
  const ledger = readLedger(state.values.pieceCalibrationLedger);
  if (
    digest(stableDraftJSON(ledger)) !== g.ledgerSha256 ||
    JSON.stringify(ledger).includes(id)
  )
    return false;
  const resetPins = g.resetCheckpoints;
  const remaining = new Set(resetPins);
  let predecessor = ledger;
  let nextRevision = state.revision;
  const boundary = resetPins && (await importBoundary(g, lineage));
  const created = Date.parse(firstSave.at);
  const approved = Date.parse(birth.result?.at || '');
  if (
    resetPins &&
    (!boundary ||
      !(created > boundary.at && approved >= created) ||
      Object.keys(ledger).some(
        (key) =>
          ![
            'schema',
            'plans',
            'docs',
            'retired',
            'audit',
            'revokedPhotos',
          ].includes(key),
      ) ||
      ledger.plans.length ||
      ledger.docs.length ||
      ledger.retired.length ||
      ledger.audit.at(-1)?.scope !== 'all')
  )
    return false;
  // Walk evicted audit entries too. Missing recovery evidence blocks admission.
  const audits = resetPins ? [...ledger.audit].reverse() : [...ledger.audit],
    seen = new Set<string>();
  for (let i = 0; i < audits.length; i++) {
    const a = audits[i];
    if (
      resetPins &&
      (a.action !== 'calibration-reset' || seen.has(a.checkpoint))
    )
      return false;
    if (
      a.action !== 'calibration-reset' &&
      a.action !== 'calibration-reset-recovered'
    )
      continue;
    if (!sha.test(a.checkpoint) || seen.size >= 128) return false;
    if (seen.has(a.checkpoint)) continue;
    seen.add(a.checkpoint);
    const obj = await env.STATE_ARCHIVE.get(
      'piece-calibration/recovery/v1/' + a.checkpoint + '.json',
    );
    if (!obj || obj.size > 4_000_000) return false;
    const bytes = new Uint8Array(await obj.arrayBuffer());
    if (digest(bytes) !== a.checkpoint) return false;
    const point = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    );
    if (
      point.schema !== 1 ||
      point.intent !== a.intentDigest ||
      !Array.isArray(point.ids) ||
      !Array.isArray(point.delta?.evictedAudit) ||
      !['plans', 'docs', 'retired'].every((k) => Array.isArray(point.delta[k]))
    )
      return false;
    const mentioned =
      JSON.stringify(point.ids).includes(id) ||
      JSON.stringify(point.delta).includes(id);
    if (resetPins) {
      if (point.delta.evictedAudit.length) return false;
      // Earlier, unrelated receipts are still scanned for any unlisted use.
      // Reconstruct the consecutive tail up to the oldest enumerated Reset.
      if (remaining.size) {
        if (
          !boundary ||
          !Number.isSafeInteger(a.baseRevision) ||
          a.baseRevision < boundary.revision ||
          a.resultRevision !== a.baseRevision + 1 ||
          a.resultRevision > nextRevision ||
          typeof a.actorId !== 'string' ||
          !a.actorId ||
          !(a.scope === 'all'
            ? a.planId === null
            : a.scope === 'round' &&
              point.delta.plans.length === 1 &&
              point.delta.plans[0][1].id === a.planId) ||
          a.counts?.plans !== point.delta.plans.length ||
          a.counts?.documents !== point.delta.docs.length ||
          !(Date.parse(a.at) >= approved) ||
          a.counts?.pending !== 0 ||
          point.delta.docs.some(
            ([, d]: [number, { status: string; flow: number; kind: string }]) =>
              d.flow !== 2 ||
              ![
                'plan',
                'initial',
                'retest',
                'failure',
                'retestRequest',
                'scrapRequest',
              ].includes(d.kind) ||
              !['draft', 'approved', 'discarded', 'resolved'].includes(
                d.status,
              ),
          ) ||
          predecessor.audit.at(-1)?.checkpoint !== a.checkpoint
        )
          return false;
        try {
          if (remaining.has(a.checkpoint))
            await verifyResetArchiveMedia(env.STATE_ARCHIVE, point);
          predecessor = await verifiedResetPredecessor(
            point,
            predecessor,
            a.checkpoint,
          );
        } catch (error) {
          if (
            error instanceof Error &&
            error.message === 'RESET_CHECKPOINT_UNVERIFIED'
          )
            return false;
          throw error;
        }
        nextRevision = a.baseRevision;
      }
      if (
        mentioned &&
        (!remaining.delete(a.checkpoint) ||
          !point.ids.includes(id) ||
          !point.delta.plans.some(
            ([, p]: [number, { pieces: { id: string }[] }]) =>
              p.pieces.some((row) => row.id === id),
          ) ||
          !point.delta.docs.some(
            ([, d]: [number, { ids: string[]; kind: string }]) =>
              d.kind === 'plan' && d.ids.includes(id),
          ))
      )
        return false;
    } else if (mentioned) return false;
    audits.push(...point.delta.evictedAudit);
  }
  if (remaining.size || Date.now() >= Date.parse(g.expiresAt)) return false;
  // Eligibility is also a public read. Match the revision, lineage and expiry
  // in one final D1 read, even if authorization changed during object reads.
  const fence = fixtureRemovalFence(g, lineage);
  const verified = await env.DB.prepare(
    `SELECT 1 AS ok FROM shared_state WHERE id=1 AND revision=? AND ${fence.predicate}`,
  )
    .bind(state.revision, ...fence.params)
    .first<{ ok: number }>();
  return verified?.ok === 1 && lineage;
}
