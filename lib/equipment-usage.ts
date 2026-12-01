import type { State } from './process-state';
import { DraftConflict, sameDraftValue } from './shared-draft';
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
  | 'CALIBRATION';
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
  async function flowValues(flow: Row, visit: (value: unknown, draft: boolean) => Promise<void>, working: boolean) {
    if (flow.schemaVersion !== 3 || !('working' in flow) || !flow.active) return unknown();
    const active = record(flow.active), pending = rows(flow.cases).filter(c=>c.status==='pending');
    if (pending.length!==(flow.pendingId?1:0)||pending.some(c=>c.id!==flow.pendingId)) return unknown();
    if (active.id) await visit(active.content, false);
    if (working || !active.id || pending.length) {
      await visit(flow.working, true);
      if (flow.saved) await visit(record(flow.saved).content, true);
    }
    for (const review of pending) await visit(review.content, true);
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
    const documents = rows(r.documents), cases = rows(r.cases);
    const caseIds = new Set<string>(), liveCases = new Set<string>(), liveJobs = new Set<string>();
    for (const c of cases) {
      const id = text(c.id), status = text(c.status);
      if (caseIds.has(id) || !['open','retest','ready-close','closed','disposed','waived'].includes(status)) return unknown();
      caseIds.add(id);
      if (c.lineageJobIds !== undefined && !Array.isArray(c.lineageJobIds)) return unknown();
      const ids = scope === 'iqc' ? c.jobIds : [c.jobId, ...(c.lineageJobIds ?? [])];
      if (!Array.isArray(ids) || !ids.length) return unknown();
      for (const job of ids) {
        const jobId=text(job);
        if (scope==='fqc'&&!jobIds.has(jobId)) return unknown();
        if (['open','retest','ready-close'].includes(status)) {liveCases.add(id);liveJobs.add(jobId);}
      }
    }
    for (const job of jobs) {
      if (!job.completion && (!job.calendar || !record(job.calendar).stopped)) liveJobs.add(text(job.id));
      if (liveJobs.has(text(job.id))) source(record(job.source), reason);
    }
    for (const policy of [calendar.itemPeriodPolicy, calendar.calendarPolicy])
      if (policy) for (const v of Object.values(record(record(policy).scopes))) {
        const entry=record(v);
        if (entry.until===undefined) source(record(entry.source), reason);
        else text(entry.until);
      }
    const checkContent = (v: unknown, doc: Row, draft: boolean) => {
      const cancelled=doc.cancelledJobIds===undefined?[]:doc.cancelledJobIds;
      if (!Array.isArray(cancelled)) return unknown();
      const skipped=new Set(cancelled.map(text));
      return inspect(v,key+'/document/'+(draft?'draft':'active'),(body)=>{
        for (const line of rows(body.lines)) {
          const id=text(line.jobId);
          if (!skipped.has(id)&&(draft||liveJobs.has(id)||typeof doc.caseId==='string'&&liveCases.has(doc.caseId)))
            source(record(line.source),reason);
        }
      },true);
    };
    for (const doc of documents) {
      if (scope==='iqc') {
        const frozen=rows(doc.jobs),pinned=new Set(frozen.map(j=>text(j.id)));
        if (pinned.size!==frozen.length||!pinned.size) return unknown();
        for (const id of pinned) jobIds.add(id);
        if (doc.cancelledAt) continue;
        const flow=record(doc.flow),draft=!!flow.pendingId||!record(flow.active).id;
        for (const job of frozen) if (draft||liveJobs.has(text(job.id))||typeof doc.caseId==='string'&&liveCases.has(doc.caseId))
          source(record(job.source),reason);
        if (draft||frozen.some(job=>liveJobs.has(text(job.id)))||typeof doc.caseId==='string'&&liveCases.has(doc.caseId))
          await flowValues(flow,(v)=>inspect(v,key+'/'+text(doc.id),(body)=>{
            if (!Array.isArray(body.lots)) return unknown();
            for (const line of rows(body.inspections)) if (!pinned.has(text(line.jobId))) return unknown();
          }),draft);
      } else if (!doc.cancelled) {
        await flowValues(record(doc.flow),(v,draft)=>checkContent(v,doc,draft),!!doc.reopened);
      }
    }
    if (scope==='iqc'&&cases.some(c=>(c.jobIds as unknown[]).some(id=>!jobIds.has(text(id))))) return unknown();
    if (r.page || r.pageDraftLayout) {
      if (r.pageDraftLayout !== 'page-v1' || scope !== 'fqc') return unknown();
      const page=record(r.page),flow=record(page.workflow),states=record(page.documentState);
      if(flow.schemaVersion!==3||!('working' in flow)) return unknown();
      const approved=new Map<string,Row>();
      const visitPage=(v:unknown,pass:'active'|'working')=>inspect(v,key+'/page/'+pass,async body=>{
        for(const v of rows(body.documents)){
          const id=text(v.id),metadata=record(v.metadata),state=states[id]?record(states[id]):{};
          if(pass==='active'&&!v.cancelled&&!state.cancelled){
            if(approved.has(id)) return unknown();
            approved.set(id,v);
          }
          if(!v.cancelled&&!state.cancelled)
            await checkContent(v.content,metadata,pass==='working'&&(!sameDraftValue(approved.get(id)??null,v)||!!state.reopened));
        }
      },true);
      // Resolve the current approval's IDs before interpreting working rows.
      await visitPage(record(flow.active).content,'active');
      await flush();
      await visitPage(flow.working,'working');
      const pending=rows(flow.cases).filter(c=>c.status==='pending');
      if(pending.length!==(flow.pendingId?1:0)||pending.some(c=>c.id!==flow.pendingId))return unknown();
      if(flow.saved) await visitPage(record(flow.saved).content,'working');
      for(const c of pending) await visitPage(c.content,'working');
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
      const visit = (v: unknown, effective = false, requested?: Set<string>) => {
        const role = [key, whole ? 'module' : 'items', effective ? 'active' : 'live'].join('/');
        return inspect(v, role, (body) => {
          for (const snapshot of whole ? Object.values(record(body.scopes)) : [body]) {
            // Item IDs identify a row within its own scope, not across the AB aggregate.
            const seenRows = new Set<string>();
            for (const row of rows(record(snapshot).items)) {
              const id = text(row.id);
              if (seenRows.has(id)) return unknown();
              seenRows.add(id);
              if (requested) {
                if (requested.delete(id))
                  item(row, key === 'qualityMasterControl' ? 'ROUTINE_FQC' : 'ROUTINE_IQC');
              } else if (!row.deleted && !row.isDeleted) item(row, reason, effective);
            }
          }
        }, !!requested);
      };
      for (const v of liveSnapshots(lib, !whole)) await visit(v);
      for (const v of lib.versions) {
        if (!whole && v.id === lib.activeVersionId) await visit(v.snapshot, true);
        if (name !== 'FQC' && key !== 'iqcMasterControl') continue;
        const reason = key === 'iqcMasterControl' ? 'ROUTINE_IQC' : 'ROUTINE_FQC';
        const ids = legacy.get(reason + '/' + v.id);
        // A historical standard is only business evidence if live work pins
        // this exact version AND row. Unrelated rows in that version stay archival.
        if (ids?.size) await visit(v.snapshot, false, ids);
      }
      // AB scopes share an inspection policy. Coalesce small scopes while
      // bounding queued work independently of the reader's byte budget.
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
  function calibration(data: Row) {
    const membership = new Map<string, Set<string>>();
    const documents = new Set<string>();
    for (const p of rows(data.plans)) {
      const id = text(p.id), pieces = rows(p.pieces);
      const members = new Set(pieces.map((row) => text(row.id)));
      if (membership.has(id) || !members.size || members.size !== pieces.length)
        return unknown();
      membership.set(id, members);
      for (const piece of pieces) {
        const stage = text(piece.stage);
        if (!['plan','initial','failure','retest','closed'].includes(stage)) return unknown();
        if (stage !== 'closed') hit(piece.id, 'CALIBRATION');
      }
    }
    for (const d of rows(data.docs)) {
      const id = text(d.id), members = membership.get(text(d.plan));
      if (documents.has(id) || !members || !Array.isArray(d.ids) || !d.ids.length)
        return unknown();
      documents.add(id);
      const status=text(d.status);
      if (!['draft','pending','approved','resolved','discarded'].includes(status)) return unknown();
      for (const member of d.ids) {
        if (!members.has(text(member))) return unknown();
        if (status==='draft'||status==='pending') hit(member,'CALIBRATION');
      }
      for (const row of rows(d.rows)) if (!d.ids.includes(text(row.id))) return unknown();
    }
    for (const row of rows(data.retired)) text(row.id);
  }
  calibration(ledger);
  // Reset manifests are immutable recovery evidence, not current use. They
  // are read and checked by the recovery path, which still fences removed IDs.
  // Do not fetch or rewrite them during a catalog deletion.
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
