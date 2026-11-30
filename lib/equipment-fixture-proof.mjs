// Read-only projection over the canonical TEST records. No writer or grant builder.
import { createHash } from 'node:crypto';
import { stableDraftJSON } from './shared-draft';
export const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha = /^[a-f0-9]{64}$/;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = () => {
  throw Error('FIXTURE_PROOF_INCOMPLETE');
};
const need = (x) => {
  if (!x) fail();
};
const one = (items) => {
  need(items.length === 1);
  return items[0];
};
const text = (v, max) =>
  typeof v === 'string' && v.length > 0 && v.length <= max;
const interval = (a, b, max) =>
  Number.isFinite(a) && Number.isFinite(b) && a <= b && b - a <= max;
export function proofSelection(raw, site, program, origin, requested, now) {
  try {
    if (!text(raw, 4096)) return null;
    const g = JSON.parse(raw),
      from = Date.parse(g.creationFrom),
      to = Date.parse(g.creationThrough);
    if (
      g.purpose !== 'inspect-test-fixture-pins-v1' ||
      g.projectId !== site ||
      g.origin !== origin ||
      !/^(?!0{40}$)[a-f0-9]{40}$/.test(program) ||
      g.programCommit !== program ||
      !interval(from, to, 2 * 3600_000) ||
      to > now ||
      !Array.isArray(g.witnessedResets) ||
      g.witnessedResets.length < 1 ||
      g.witnessedResets.length > 8 ||
      g.witnessedResets.at(-1)?.scope !== 'all' ||
      !g.witnessedResets.every(
        (r) =>
          r &&
          ['round', 'all'].includes(r.scope) &&
          typeof r.includesPiece === 'boolean',
      ) ||
      !interval(Date.parse(g.issuedAt), Date.parse(g.expiresAt), 15 * 60_000) ||
      !(Date.parse(g.issuedAt) <= now && now < Date.parse(g.expiresAt)) ||
      !uuid.test(requested) ||
      g.pieceId !== requested ||
      !sha.test(g.dbTarget) ||
      ![
        g.adminActorId,
        g.transferId,
        g.ownerId,
        g.bootstrapAttemptId,
        g.assetCode,
        g.pieceMark,
      ].every((v) => text(v, 200))
    )
      return null;
    return g;
  } catch {
    return null;
  }
}
export function proofReader(bucket) {
  let reads = 0,
    remaining = 32 * 1024 * 1024;
  const parsed = new Map();
  async function read(key, hash, limit) {
    need(sha.test(hash));
    if (parsed.has(key)) return parsed.get(key);
    need(++reads <= 64);
    const object = await bucket.get(key);
    if (
      !object ||
      !Number.isSafeInteger(object.size) ||
      object.size < 1 ||
      object.size > Math.min(limit, remaining)
    ) {
      if (object?.body) void object.body.cancel().catch(() => {});
      fail();
    }
    remaining -= object.size;
    const bytes = new Uint8Array(await object.arrayBuffer());
    need(bytes.length === object.size && digest(bytes) === hash);
    const value = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    );
    parsed.set(key, value);
    return value;
  }
  async function record(ref) {
    need(
      ref &&
        sha.test(ref.sha256) &&
        ref.key === 'state-records/v1/' + ref.sha256 + '.json',
    );
    return read(ref.key, ref.sha256, 8 * 1024 * 1024);
  }
  return {
    record,
    body: (value) =>
      value?.__immutableBody ? record(value.__immutableBody) : value,
    checkpoint: (id) =>
      read('piece-calibration/recovery/v1/' + id + '.json', id, 4_000_000),
  };
}
export async function fixturePins(
  g,
  revision,
  importedAt,
  control,
  ledger,
  reader,
) {
  const id = g.pieceId,
    flow = control.workflow;
  need(
    control.schemaVersion === 1 &&
      flow?.scope === 'routine-equipment' &&
      flow.schemaVersion === 3,
  );
  const matched = (rows) => {
    need(Array.isArray(rows));
    const matches = rows.filter((r) => r.id === id);
    need(matches.length <= 1);
    return matches[0];
  };
  const exact = (row) =>
    row &&
    row.assetCode === g.assetCode &&
    row.pieceMark === g.pieceMark &&
    row.sourceRow == null &&
    !row.effectiveAt &&
    !row.photoSource &&
    !row.sourceReference &&
    !row.sourceStandardLinks;
  const effective = one(
    control.versions.filter(
      (v) => v.id === control.activeVersionId && v.status === 'approved',
    ),
  );
  need(
    !Object.hasOwn(control.fixtureRemovals || {}, id) &&
      exact(matched(await reader.body(effective.equipment))),
  );
  const from = Date.parse(g.creationFrom),
    through = Date.parse(g.creationThrough);
  const cases = flow.cases.filter(
    (c) =>
      c.status === 'approved' &&
      Date.parse(c.result?.at) >= from &&
      Date.parse(c.result.at) <= through,
  );
  need(cases.length > 0 && cases.length <= 5);
  const births = [];
  for (const c of cases) {
    if (matched((await reader.body(c.before)).equipment)) continue;
    const row = matched((await reader.body(c.content)).equipment);
    if (row) {
      need(exact(row));
      births.push({ c, row });
    }
  }
  const { c, row } = one(births);
  need(
    uuid.test(c.id) &&
      control.versions.filter(
        (v) => v.id === c.id && ['approved', 'superseded'].includes(v.status),
      ).length === 1,
  );
  const receipts = Object.entries(flow.receipts);
  need(receipts.length <= 25_000);
  const candidates = receipts.filter(
    ([, r]) =>
      r.result.caseId === c.id &&
      r.result.savedId === c.savedId &&
      JSON.parse(r.fingerprint).action === 'submit',
  );
  const [submitId, submit] = one(candidates);
  need(
    submitId === submit.result.operationId &&
      submit.actorId === c.actor.id &&
      submit.result.unchanged === false,
  );
  const generation = submit.result.generation;
  const inGeneration = receipts.filter(
    ([, r]) => r.result.generation === generation,
  );
  const boundaries = inGeneration.filter(([, r]) =>
    ['approve', 'withdraw', 'return'].includes(
      JSON.parse(r.fingerprint).action,
    ),
  );
  need(
    boundaries.length === 1 ||
      (!boundaries.length && flow.cases[0]?.id === c.id),
  );
  const floor = boundaries[0]?.[1].result.revision ?? 0;
  // Select saved bodies independently of receipt presence. A missing original
  // receipt cannot make a later save appear to be the original operation.
  const saves = flow.saves.filter(
    (save) => save.revision >= floor && save.revision < submit.result.revision,
  );
  need(saves.length > 0 && saves.length <= 24 && saves.at(-1).id === c.savedId);
  let previous = -1,
    original;
  for (const save of saves) {
    need(
      Number.isSafeInteger(save.revision) &&
        save.revision > previous &&
        Date.parse(save.at) > importedAt,
    );
    previous = save.revision;
    if (!matched((await reader.body(save.content)).equipment)) continue;
    const [op, r] = one(
      inGeneration.filter(
        ([, r]) =>
          r.result.savedId === save.id &&
          r.result.unchanged === false &&
          r.result.caseId === null &&
          JSON.parse(r.fingerprint).action === 'save',
      ),
    );
    need(
      uuid.test(op) &&
        r.result.operationId === op &&
        r.result.revision === save.revision + 1 &&
        r.actorId === save.actor.id &&
        r.actorId === g.adminActorId,
    );
    original = op;
    break;
  }
  need(
    original &&
      ledger.schema === 1 &&
      Array.isArray(ledger.audit) &&
      ledger.audit.length < 100 &&
      ['plans', 'docs', 'retired'].every(
        (k) => Array.isArray(ledger[k]) && !ledger[k].length,
      ) &&
      Object.keys(ledger).every((k) =>
        [
          'schema',
          'plans',
          'docs',
          'retired',
          'audit',
          'revokedPhotos',
        ].includes(k),
      ),
  );
  const pins = [],
    seen = new Set();
  let lastRevision = -1,
    reviewed = 0;
  for (const a of ledger.audit) {
    need(
      a.action === 'calibration-reset' &&
        sha.test(a.checkpoint) &&
        !seen.has(a.checkpoint) &&
        Number.isSafeInteger(a.baseRevision) &&
        a.baseRevision >= lastRevision &&
        a.resultRevision === a.baseRevision + 1 &&
        a.resultRevision <= revision &&
        Number.isFinite(Date.parse(a.at)),
    );
    seen.add(a.checkpoint);
    lastRevision = a.resultRevision;
    // Older receipts predate this owner-witnessed birth. Final admission still scans the complete archive.
    if (Date.parse(a.at) < Date.parse(c.result.at)) continue;
    const expected = g.witnessedResets[reviewed++];
    need(expected && a.scope === expected.scope && a.counts?.pending === 0);
    const p = await reader.checkpoint(a.checkpoint);
    need(
      p.schema === 1 &&
        p.intent === a.intentDigest &&
        p.revision === a.baseRevision &&
        Array.isArray(p.ids) &&
        Array.isArray(p.delta?.evictedAudit) &&
        p.delta.evictedAudit.length === 0 &&
        ['plans', 'docs', 'retired'].every((k) => Array.isArray(p.delta[k])),
    );
    need(
      p.delta.plans.length === a.counts.plans &&
        p.delta.docs.length === a.counts.documents &&
        (a.scope === 'all'
          ? a.planId === null
          : p.delta.plans.length === 1 && p.delta.plans[0][1].id === a.planId),
    );
    const member = p.ids.includes(id);
    need(member === expected.includesPiece);
    need(member === JSON.stringify(p.delta).includes(id));
    if (member) {
      need(
        a.counts?.pending === 0 &&
          p.delta.plans.some(([, plan]) =>
            plan.pieces.some((r) => r.id === id),
          ) &&
          p.delta.docs.some(([, d]) => d.kind === 'plan' && d.ids.includes(id)),
      );
      pins.push(a.checkpoint);
    }
  }
  need(reviewed === g.witnessedResets.length);
  return {
    revision,
    pieceId: id,
    creationCaseId: c.id,
    creationSaveOperationId: original,
    creationRowSha256: digest(stableDraftJSON(row)),
    ledgerSha256: digest(stableDraftJSON(ledger)),
    resetCheckpoints: pins,
  };
}
