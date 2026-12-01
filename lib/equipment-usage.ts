import { env } from 'cloudflare:workers';
import type { State } from './process-state';
import { DraftConflict } from './shared-draft';
import { isImmutableRecordBody } from './state-records';
import {
  checkedEquipmentRecord,
  visitEquipmentRecords,
  type EquipmentRecordRef,
} from './equipment-record-reader';
import {
  standardKeys,
  standardLibraries,
  liveSnapshots,
} from './piece-calibration-master';
import { readLedger } from './piece-calibration.mjs';
import { readRecoveryManifest } from './piece-calibration-checkpoint.mjs';
import { resetLedger } from './routine-reset-ledger';

type Row = Record<string, unknown>;
const unknown = (): never => {
  throw new DraftConflict('EQUIPMENT_REFERENCES_UNVERIFIED', 503);
};
const record = (v: unknown): Row =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : unknown();
const rows = (v: unknown): Row[] =>
  Array.isArray(v) ? v.map(record) : unknown();
const text = (v: unknown): string =>
  typeof v === 'string' && v.length > 0 ? v : unknown();
type Reason =
  | 'FQC'
  | 'IQC'
  | 'IPQC_AB'
  | 'IPQC_C'
  | 'ROUTINE_FQC'
  | 'ROUTINE_IQC'
  | 'CALIBRATION'
  | 'CALIBRATION_RESET';
type IdentifierSet = ReadonlySet<string>;

type ReadContext = {
  module: string;
  stage: 'aggregate' | 'body' | 'checkpoint' | 'validate';
  aggregates: number;
  bodies: number;
  bodiesVerified: number;
  checkpoints: number;
  operation: string;
  requestId: string;
};
async function equipmentUsage(
  state: State,
  candidates: IdentifierSet,
  trace: ReadContext,
) {
  const blocked = new Map<string, Reason>(),
    effectiveIds = new Set<string>();
  const seen = new Map<string, Set<string>>();
  const manifest = state.recordStorage?.envelope.__processRecords.values;
  function enter(module: string) {
    trace.module = module;
    trace.stage = 'aggregate';
    console.info('[equipment-reference-read]', JSON.stringify(trace));
  }
  async function root(key: string, required: boolean) {
    enter(key);
    if (manifest && Object.hasOwn(manifest, key)) {
      trace.aggregates++;
      return record(await checkedEquipmentRecord(manifest[key]));
    }
    if (!manifest && Object.hasOwn(state.values, key))
      return record(JSON.parse(state.values[key]));
    if (
      required ||
      state.recordStorage?.envelope.__processRecords.legacySources?.[key]
    )
      return unknown();
    // The canonical manifest contains every initialized aggregate, including empty modules.
    return undefined;
  }
  type Work = {
    ref: EquipmentRecordRef;
    checks: { role: string; run: (body: Row) => void | Promise<void> }[];
    roles: Set<string>;
  };
  const pending = new Map<string, Work>();
  async function inspect(
    value: unknown,
    role: string,
    fn: (body: Row) => void | Promise<void>,
    revisit = false,
  ) {
    trace.stage = 'validate';
    if (!isImmutableRecordBody(value)) {
      const body = record(value);
      if ('__immutableBody' in body) return unknown();
      await fn(body);
      return;
    }
    const ref = value.__immutableBody,
      prior = seen.get(ref.sha256),
      queued = pending.get(ref.sha256);
    if (!revisit && (prior?.has(role) || queued?.roles.has(role))) return;
    if (!prior && !queued && seen.size + pending.size >= 8192) return unknown();
    const work = queued ?? { ref, checks: [], roles: new Set<string>() };
    work.roles.add(role);
    work.checks.push({ role, run: fn });
    pending.set(ref.sha256, work);
  }
  async function flush() {
    while (pending.size) {
      const batch = [...pending.values()];
      pending.clear();
      trace.stage = 'body';
      console.info(
        '[equipment-reference-read]',
        JSON.stringify({ ...trace, requiredBodies: batch.length }),
      );
      await visitEquipmentRecords(
        batch,
        async (entry, body) => {
          const verified = seen.get(entry.ref.sha256) ?? new Set<string>();
          trace.bodiesVerified++;
          trace.stage = 'validate';
          for (const check of entry.checks) {
            await check.run(record(body));
            verified.add(check.role);
          }
          seen.set(entry.ref.sha256, verified);
          trace.stage = 'body';
        },
        (count) => {
          trace.bodies += count;
        },
        6,
      );
    }
  }
  function hit(id: unknown, reason: Reason) {
    const key = text(id);
    if (candidates.has(key) && !blocked.has(key)) blocked.set(key, reason);
  }
  function item(row: Row, reason: Reason, effective = false) {
    // The field and its display snapshot refer to the same selected piece.
    const explicit = row.equipmentId,
      copied = row.equipmentSnapshot;
    if (explicit != null && typeof explicit !== 'string') return unknown();
    const snapshot = copied == null ? null : text(record(copied).id);
    if (explicit && snapshot && explicit !== snapshot) return unknown();
    const id = explicit || snapshot;
    if (!id) {
      if (row.inspectionMode === 'equipment') return unknown();
      return;
    }
    hit(id, reason);
    if (effective) {
      effectiveIds.add(id);
      if (effectiveIds.size > 100000) return unknown();
    }
  }
  async function flowValues(
    flow: Row,
    visit: (value: unknown) => Promise<void>,
  ) {
    if (flow.schemaVersion !== 3 || !('working' in flow) || !flow.active)
      return unknown();
    await visit(flow.working);
    await visit(record(flow.active).content);
    if (flow.saved) await visit(record(flow.saved).content);
    for (const save of rows(flow.saves)) await visit(save.content);
    const cases = rows(flow.cases);
    if (
      flow.pendingId &&
      !cases.some((c) => c.id === flow.pendingId && c.status === 'pending')
    )
      return unknown();
    for (const review of cases) {
      await visit(review.before);
      await visit(review.content);
    }
  }
  // Older jobs without a frozen inspection item must resolve to their exact original
  // standard version and item. A label or today's equipment selection cannot prove this.
  const legacy = new Map<string, Set<string>>();
  function source(src: Row, reason: 'ROUTINE_FQC' | 'ROUTINE_IQC') {
    if (reason === 'ROUTINE_FQC' && src.standardSnapshot) {
      item(record(src.standardSnapshot), reason);
      return;
    }
    if (
      reason === 'ROUTINE_IQC' &&
      src.iqc &&
      record(src.iqc).equipment != null
    ) {
      hit(record(record(src.iqc).equipment).id, reason);
      return;
    }
    const version = text(src.versionId),
      id = text(reason === 'ROUTINE_IQC' ? record(src.iqc).itemId : src.id);
    const k = reason + '/' + version,
      ids = legacy.get(k) ?? new Set<string>();
    ids.add(id);
    legacy.set(k, ids);
  }
  for (const [key, reason, scope] of [
    ['routineFqcControl', 'ROUTINE_FQC', 'fqc'],
    ['routineIqcControl', 'ROUTINE_IQC', 'iqc'],
  ] as const) {
    const r = await root(key, false);
    trace.stage = 'validate';
    if (!r) continue;
    if (r.schemaVersion !== 1) return unknown();
    const calendar = scope === 'iqc' ? record(r.calendar) : r;
    if (calendar.schemaVersion !== 1) return unknown();
    const jobs = rows(calendar.jobs),
      jobIds = new Set(jobs.map((j) => text(j.id)));
    if (jobIds.size !== jobs.length) return unknown();
    if (
      scope === 'iqc' &&
      (rows(calendar.documents).length || rows(calendar.cases).length)
    )
      return unknown();
    for (const job of jobs) source(record(job.source), reason);
    for (const policy of [calendar.itemPeriodPolicy, calendar.calendarPolicy])
      if (policy)
        for (const entry of Object.values(record(record(policy).scopes)))
          source(record(record(entry).source), reason);
    const documents = rows(r.documents);
    const content = (body: Row) => {
      for (const line of rows(body.lines)) source(record(line.source), reason);
    };
    const checkContent = (v: unknown) => inspect(v, key + '/document', content);
    if (scope === 'iqc') {
      // IQC freezes each selected source on the document; historical content
      // records point to those jobs, even if the current calendar changed.
      for (const doc of documents) {
        const frozen = rows(doc.jobs),
          pinned = new Set(frozen.map((j) => text(j.id)));
        if (pinned.size !== frozen.length || !pinned.size) return unknown();
        for (const job of frozen) source(record(job.source), reason);
        await flowValues(record(doc.flow), (v) =>
          inspect(v, key + '/' + text(doc.id), (body) => {
            if (!Array.isArray(body.lots)) return unknown();
            for (const line of rows(body.inspections))
              if (!pinned.has(text(line.jobId))) return unknown();
          }),
        );
        for (const id of pinned) jobIds.add(id);
      }
    } else
      for (const doc of documents)
        await flowValues(record(doc.flow), checkContent);
    for (const c of rows(r.cases)) {
      if (c.lineageJobIds !== undefined && !Array.isArray(c.lineageJobIds))
        return unknown();
      const ids =
        scope === 'iqc' ? c.jobIds : [c.jobId, ...(c.lineageJobIds ?? [])];
      if (!Array.isArray(ids) || ids.some((id) => !jobIds.has(text(id))))
        return unknown();
    }
    if (r.page || r.pageDraftLayout) {
      if (r.pageDraftLayout !== 'page-v1' || scope !== 'fqc') return unknown();
      const page = record(r.page);
      const checkPage = (v: unknown) =>
        inspect(v, key + '/page', async (body) => {
          for (const doc of rows(body.documents))
            await checkContent(doc.content);
        });
      await checkPage(record(page.baseline).content);
      await flowValues(record(page.workflow), checkPage);
    }
    await flush();
    // Routine Reset preserves settlement metadata only. It has no archived inspection payload.
    if (resetLedger(r).entries.some((e) => e.scope !== scope)) return unknown();
  }
  const moduleReason = {
    qualityMasterControl: 'FQC',
    iqcMasterControl: 'IQC',
    ipqcABMasterControl: 'IPQC_AB',
    ipqcCMasterControl: 'IPQC_C',
  } as const;
  for (const key of standardKeys) {
    const r = (await root(key, true))!,
      reason = moduleReason[key];
    trace.stage = 'validate';
    if (key === 'qualityMasterControl' && !record(r.libraries).fqc)
      return unknown();
    if (key === 'ipqcABMasterControl') record(r.scopes);
    for (const { lib, whole, name } of standardLibraries(key, r)) {
      if (
        !Array.isArray(lib.versions) ||
        new Set(lib.versions.map((v) => text(v.id))).size !==
          lib.versions.length
      )
        return unknown();
      const visit = (v: unknown, effective = false, old?: Set<string>) => {
        const role = [
          key,
          whole ? 'module' : 'items',
          effective ? 'active' : 'history',
        ].join('/');
        return inspect(
          v,
          role,
          (body) => {
            const resolved = new Set<string>();
            for (const snapshot of whole
              ? Object.values(record(body.scopes))
              : [body]) {
              for (const row of rows(record(snapshot).items)) {
                const rowId = text(row.id);
                if (resolved.has(rowId)) return unknown();
                if (old?.has(rowId)) {
                  resolved.add(rowId);
                  item(
                    row,
                    key === 'qualityMasterControl'
                      ? 'ROUTINE_FQC'
                      : 'ROUTINE_IQC',
                  );
                  old.delete(rowId);
                }
                if (!row.deleted && !row.isDeleted)
                  item(row, reason, effective);
              }
            }
          },
          !!old,
        );
      };
      for (const v of liveSnapshots(lib, !whole)) await visit(v);
      for (const v of lib.versions) {
        const k =
          (key === 'qualityMasterControl' && name === 'FQC'
            ? 'ROUTINE_FQC'
            : key === 'iqcMasterControl'
              ? 'ROUTINE_IQC'
              : '') +
          '/' +
          v.id;
        const ids = legacy.get(k);
        await visit(v.snapshot, !whole && v.id === lib.activeVersionId, ids);
      }
      if (lib.workflow) await flowValues(lib.workflow, (v) => visit(v));
      // IPQC-AB scopes share an inspection policy. Avoid a partial last group
      // per small scope; keep queued work bounded independently of network I/O.
      if (key !== 'ipqcABMasterControl' || pending.size >= 48) await flush();
    }
    await flush();
  }
  for (const [key, ids] of legacy)
    if (ids.size) {
      trace.module = key.startsWith('ROUTINE_FQC/')
        ? 'routineFqcControl'
        : 'routineIqcControl';
      trace.stage = 'validate';
      return unknown();
    }
  enter('pieceCalibrationLedger');
  trace.stage = 'validate';
  // Legacy replacement queue entries are proposals. The coordinator always
  // requires a fresh explicit edit; the resulting standard snapshot is read above.
  if (
    (manifest?.pieceCalibrationLedger ||
      state.recordStorage?.envelope.__processRecords.legacySources
        ?.pieceCalibrationLedger) &&
    !Object.hasOwn(state.values, 'pieceCalibrationLedger')
  )
    return unknown();
  const ledger = readLedger(state.values.pieceCalibrationLedger);
  function calibration(data: Row, reason: Reason) {
    const membership = new Map<string, Set<string>>();
    const documents = new Set<string>();
    for (const p of rows(data.plans)) {
      const id = text(p.id),
        pieces = rows(p.pieces),
        members = new Set(pieces.map((row) => text(row.id)));
      if (membership.has(id) || !members.size || members.size !== pieces.length)
        return unknown();
      membership.set(id, members);
      for (const member of members) hit(member, reason);
    }
    for (const d of rows(data.docs)) {
      const id = text(d.id),
        members = membership.get(text(d.plan));
      if (
        documents.has(id) ||
        !members ||
        !Array.isArray(d.ids) ||
        !d.ids.length
      )
        return unknown();
      documents.add(id);
      for (const member of d.ids) {
        if (!members.has(text(member))) return unknown();
        hit(member, reason);
      }
      for (const row of rows(d.rows))
        if (!d.ids.includes(text(row.id))) return unknown();
    }
    for (const r of rows(data.retired)) hit(r.id, reason);
  }
  calibration(ledger, 'CALIBRATION');
  const audit = rows(ledger.audit),
    checked = new Set<string>();
  for (let i = 0; i < audit.length; i++) {
    const e = audit[i];
    if (
      !['calibration-reset', 'calibration-reset-recovered'].includes(
        text(e.action),
      )
    )
      return unknown();
    const hash = text(e.checkpoint);
    if (checked.has(hash)) continue;
    if (checked.size >= 256) return unknown();
    trace.stage = 'checkpoint';
    trace.checkpoints++;
    const point = await readRecoveryManifest(env.STATE_ARCHIVE, hash);
    if (
      point.intent !== e.intentDigest ||
      (e.action === 'calibration-reset' && point.revision !== e.baseRevision) ||
      !Array.isArray(point.ids) ||
      !point.ids.every((id: unknown) => typeof id === 'string' && id) ||
      ![point.beforeHash, point.afterHash].every(
        (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h),
      )
    )
      return unknown();
    checked.add(hash);
    const removed: Record<string, Row[]> = {};
    for (const key of ['plans', 'docs', 'retired']) {
      if (!Array.isArray(point.delta[key])) return unknown();
      removed[key] = point.delta[key].map((pair: unknown) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        Number.isSafeInteger(pair[0])
          ? record(pair[1])
          : unknown(),
      );
    }
    calibration(removed, 'CALIBRATION_RESET');
    if (
      e.action === 'calibration-reset' &&
      (record(e.counts).plans !== removed.plans.length ||
        record(e.counts).documents !== removed.docs.length)
    )
      return unknown();
    for (const older of rows(point.delta.evictedAudit)) audit.push(older);
  }
  return { blocked, effectiveIds };
}

export async function verifiedEquipmentUsage(
  state: State,
  candidates: IdentifierSet,
  operation:
    | 'eligibility'
    | 'apply'
    | 'save'
    | 'submit'
    | 'approve'
    | 'restore',
  requestId = crypto.randomUUID(),
) {
  const trace: ReadContext = {
    module: 'catalog',
    stage: 'validate',
    aggregates: 0,
    bodies: 0,
    bodiesVerified: 0,
    checkpoints: 0,
    operation,
    requestId,
  };
  const started = Date.now();
  try {
    const result = await equipmentUsage(state, candidates, trace);
    console.info(
      '[equipment-reference-complete]',
      JSON.stringify({
        ...trace,
        elapsedMs: Date.now() - started,
        outcome: result.blocked.size ? 'referenced' : 'clear',
      }),
    );
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const reasons: Record<string, string> = {
      FIXTURE_STANDARD_RECORD_SIZE: 'object-size',
      SNAPSHOT_JSON_LIMIT: 'object-size',
      FIXTURE_STANDARD_RECORD_MISSING: 'missing-object',
      FIXTURE_STANDARD_RECORD_INTEGRITY: 'digest-mismatch',
      FIXTURE_STANDARD_RECORD_REFERENCE: 'invalid-reference',
      FIXTURE_STANDARD_RECORD_ENCODING: 'invalid-encoding',
      FIXTURE_STANDARD_RECORD_SHAPE: 'invalid-shape',
      EQUIPMENT_REFERENCES_UNVERIFIED: 'invalid-shape',
      RESET_CHECKPOINT_UNVERIFIED: 'unverified-checkpoint',
    };
    const reason =
      reasons[message] ??
      (error instanceof SyntaxError
        ? 'invalid-json'
        : error instanceof Error &&
            ['TimeoutError', 'AbortError'].includes(error.name)
          ? 'interrupted'
          : 'read-failed');
    const details = { ...trace, reason };
    console.info(
      '[equipment-reference-incomplete]',
      JSON.stringify({ ...details, elapsedMs: Date.now() - started }),
    );
    throw new DraftConflict('EQUIPMENT_REFERENCES_UNVERIFIED', 503, details);
  }
}
