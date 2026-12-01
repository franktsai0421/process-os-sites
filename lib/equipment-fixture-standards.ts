import {
  checkedEquipmentRecord,
  visitEquipmentRecords,
} from './equipment-record-reader';
import type { State } from './process-state';
import {
  standardKeys,
  standardLibraries,
  liveSnapshots,
} from './piece-calibration-master';
import { isImmutableRecordBody } from './state-records';
import { maximumJsonBytes } from './snapshot-redaction.mjs';

type Ref = { key: string; sha256: string };
type Usage = 'items' | 'scopes' | 'effective';
const fail = (): never => {
  throw Error('EQUIPMENT_REFERENCES_UNVERIFIED');
};
const object = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const equipmentFields = new Set([
  'equipmentId',
  'sourceEquipmentId',
  'targetEquipmentId',
  'activeEquipmentId',
]);

// The catalog encoder never receives these read-only facts. The caller's State
// and the exact piece bind them to a single revision and request.
export async function fixtureStandardEvidence(
  state: State,
  piece: string,
  workingIds: ReadonlySet<string> = new Set(),
) {
  const manifest = state.recordStorage?.envelope.__processRecords;
  if (!manifest || manifest.version !== 1) return fail();
  const effectiveIds = new Set<string>(),
    historicalIds = new Set<string>();
  let mentioned = false,
    effectiveChars = 0;
  const verified = new Map<string, Set<Usage>>();
  function inspectText(s: string) {
    if (s.includes(piece) || s.includes('__immutableBody')) mentioned = true;
  }
  function inspectItems(snapshot: unknown, effective: boolean) {
    if (!object(snapshot) || !Array.isArray(snapshot.items)) return fail();
    for (const row of snapshot.items) {
      if (!object(row)) return fail();
      if (effective && !row.deleted && !row.isDeleted && row.equipmentId) {
        if (typeof row.equipmentId !== 'string') return fail();
        if (!effectiveIds.has(row.equipmentId)) {
          effectiveChars += row.equipmentId.length;
          if (effectiveIds.size >= 100000 || effectiveChars > maximumJsonBytes)
            return fail();
          effectiveIds.add(row.equipmentId);
        }
      }
    }
  }
  function validate(value: unknown, uses: Set<Usage>) {
    if (uses.has('items') || uses.has('effective'))
      inspectItems(value, uses.has('effective'));
    if (uses.has('scopes')) {
      if (!object(value) || !object(value.scopes)) return fail();
      for (const scope of Object.values(value.scopes))
        inspectItems(scope, false);
    }
  }
  for (const key of standardKeys) {
    const root = await checkedEquipmentRecord(manifest.values[key]);
    if (!object(root)) return fail();
    if (
      key === 'qualityMasterControl' &&
      (!object(root.libraries) || !Array.isArray(root.libraries.fqc?.versions))
    )
      return fail();
    if (key === 'ipqcABMasterControl' && !object(root.scopes)) return fail();
    const use = new Map<object, Set<Usage>>();
    function mark(value: unknown, role: Usage) {
      if (!object(value)) return fail();
      const roles = use.get(value) || new Set<Usage>();
      roles.add(role);
      use.set(value, roles);
    }
    for (const { lib, whole } of standardLibraries(key, root)) {
      const role = whole ? 'scopes' : 'items';
      for (const value of liveSnapshots(lib, !whole)) mark(value, role);
      for (const row of lib.versions) {
        mark(row.snapshot, role);
        if (!whole && row.id === lib.activeVersionId)
          mark(row.snapshot, 'effective');
      }
      const flow = lib.workflow as Record<string, any> | undefined;
      if (flow) {
        if (
          ('saves' in flow && !Array.isArray(flow.saves)) ||
          ('cases' in flow && !Array.isArray(flow.cases))
        )
          return fail();
        for (const save of flow.saves ?? []) mark(save.content, role);
        for (const item of flow.cases ?? []) {
          mark(item.content, role);
          mark(item.before, role);
        }
        if ('working' in flow) mark(flow.working, role);
        for (const value of [flow.saved, flow.active])
          if (value) mark(value.content, role);
      }
    }
    const refs = new Map<string, { ref: Ref; roles: Set<Usage> }>();
    function visit(v: unknown, allowRef: boolean, depth = 0) {
      if (depth > 256) return fail();
      if (typeof v === 'string') {
        inspectText(v);
        return;
      }
      if (!v || typeof v !== 'object') return;
      const roles = use.get(v);
      if (Object.hasOwn(v, '__immutableBody')) {
        if (!allowRef || !isImmutableRecordBody(v)) return fail();
        const ref = v.__immutableBody;
        const entry = refs.get(ref.sha256) ?? { ref, roles: new Set<Usage>() };
        for (const role of roles ?? []) entry.roles.add(role);
        refs.set(ref.sha256, entry);
        return;
      }
      if (roles) validate(v, roles);
      if (Array.isArray(v)) {
        for (const child of v) visit(child, allowRef, depth + 1);
        return;
      }
      for (const [field, child] of Object.entries(v)) {
        inspectText(field);
        if (
          equipmentFields.has(field) &&
          typeof child === 'string' &&
          workingIds.has(child)
        )
          historicalIds.add(child);
        visit(child, allowRef, depth + 1);
      }
    }
    visit(root, true);
    // Only digests and checked roles survive a body. A repeated historical
    // alias cannot multiply its payload in memory or in a JSON string.
    const required = [...refs.values()].filter(({ ref, roles }) => {
      const prior = verified.get(ref.sha256);
      return !prior || [...roles].some((role) => !prior.has(role));
    });
    if (
      verified.size +
        required.filter(({ ref }) => !verified.has(ref.sha256)).length >
      8192
    )
      return fail();
    await visitEquipmentRecords(required, async ({ ref, roles }, body) => {
      const prior = verified.get(ref.sha256);
      if (!prior) visit(body, false);
      validate(body, roles);
      verified.set(ref.sha256, new Set([...(prior ?? []), ...roles]));
    });
  }
  return { state, piece, mentioned, historicalIds, effectiveIds };
}
export type FixtureStandardEvidence = Awaited<
  ReturnType<typeof fixtureStandardEvidence>
>;
