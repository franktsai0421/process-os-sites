import { createHash } from 'node:crypto';
import { env } from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {
  RESET_ORIGIN,
  RESET_PROJECT,
  resetDbProofSQL,
} from './routine-reset-authority';
import { can, identity, type State } from './process-state';
import { stableDraftJSON } from './shared-draft';
import type { EquipmentSharedControl } from './equipment-workflow';
import {
  blockingEquipmentStandards,
  standardKeys,
} from './piece-calibration-master';
import { readLedger } from './piece-calibration.mjs';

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
};

// Set only by the TEST environment owner after verifying the original fixture creation.
export function testRemovalGrant(request: Request): Grant | null {
  const config = env as typeof env & {
    PROCESS_EQUIPMENT_TEST_REMOVAL?: string;
    PROCESS_PROGRAM_COMMIT?: string;
  };
  const raw = config.PROCESS_EQUIPMENT_TEST_REMOVAL;
  if (
    !raw ||
    raw.length > 4096 ||
    hosting.project_id !== RESET_PROJECT ||
    new URL(request.url).origin !== RESET_ORIGIN
  )
    return null;
  try {
    const g = JSON.parse(raw) as Grant;
    if (
      g.purpose !== 'remove-verified-test-fixture-v1' ||
      g.projectId !== RESET_PROJECT ||
      g.origin !== RESET_ORIGIN ||
      !/^[a-f0-9]{40}$/.test(g.programCommit) ||
      /^0+$/.test(g.programCommit) ||
      g.programCommit !== config.PROCESS_PROGRAM_COMMIT ||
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

export function fixtureRemovalFence(g: Grant) {
  return {
    predicate: `EXISTS (${resetDbProofSQL}) AND unixepoch('now') < ?`,
    params: [
      g.dbTarget,
      g.transferId,
      g.projectId,
      g.ownerId,
      g.bootstrapAttemptId,
      Math.floor(Date.parse(g.expiresAt) / 1000),
    ],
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
    (
      await env.DB.prepare(resetDbProofSQL)
        .bind(
          g.dbTarget,
          g.transferId,
          g.projectId,
          g.ownerId,
          g.bootstrapAttemptId,
        )
        .first<{ ok: number }>()
    )?.ok === 1
  );
}

// Full decoded immutable records only. A UUID anywhere in a standard or transfer
// is conservatively treated as use, including older workflow bodies and receipts.
export async function verifyFixtureRemoval(
  request: Request,
  state: State,
  control: EquipmentSharedControl,
  g: Grant,
) {
  if (!(await fixtureRemovalActor(request, state, g))) return false;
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
  if (!state.values.pieceCalibrationLedger) return false;
  const ledger = readLedger(state.values.pieceCalibrationLedger);
  if (
    digest(stableDraftJSON(ledger)) !== g.ledgerSha256 ||
    JSON.stringify(ledger).includes(id)
  )
    return false;
  // Walk evicted audit entries too. Missing recovery evidence blocks admission.
  const audits = [...ledger.audit],
    seen = new Set<string>();
  for (let i = 0; i < audits.length; i++) {
    const a = audits[i];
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
      !['plans', 'docs', 'retired'].every((k) =>
        Array.isArray(point.delta[k]),
      ) ||
      JSON.stringify(point.ids).includes(id) ||
      JSON.stringify(point.delta).includes(id)
    )
      return false;
    audits.push(...point.delta.evictedAudit);
  }
  return Date.now() < Date.parse(g.expiresAt);
}
