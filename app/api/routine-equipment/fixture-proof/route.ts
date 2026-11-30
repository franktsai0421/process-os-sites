import { env } from 'cloudflare:workers';
import hosting from '../../../../.openai/hosting.json';
import {
  can,
  identity,
  verifiedSession,
  responseHeaders,
  type State,
} from '@/lib/process-state';
import {
  RESET_ORIGIN,
  RESET_PROJECT,
  resetDbProofSQL,
} from '@/lib/routine-reset-authority';
import {
  fixturePins,
  proofReader,
  proofSelection,
} from '@/lib/equipment-fixture-proof.mjs';

const authKeys = [
  'platformUsers',
  'processCustomRoles',
  'processRoleTemplateOverrides',
  'processAccessControl',
  'maintenanceMode',
];
const keys = [...authKeys, 'routineEquipmentControl', 'pieceCalibrationLedger'];
const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: responseHeaders });
const denied = () => reply({ error: 'FORBIDDEN' }, 403);
export async function GET(request: Request) {
  try {
    const flags = env as typeof env & {
      PROCESS_EQUIPMENT_TEST_PROOF?: string;
      PROCESS_PROGRAM_COMMIT?: string;
    };
    const url = new URL(request.url);
    if (
      hosting.project_id !== RESET_PROJECT ||
      url.origin !== RESET_ORIGIN ||
      url.searchParams.size !== 1
    )
      return denied();
    const g = proofSelection(
      flags.PROCESS_EQUIPMENT_TEST_PROOF,
      RESET_PROJECT,
      flags.PROCESS_PROGRAM_COMMIT,
      RESET_ORIGIN,
      url.searchParams.get('piece'),
      Date.now(),
    );
    if (
      !g ||
      request.headers.has('Authorization') ||
      request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
      (request.headers.has('Origin') &&
        request.headers.get('Origin') !== RESET_ORIGIN)
    )
      return denied();
    const session = await verifiedSession(request);
    if (session?.sessionType !== 'platform' || session.id !== g.adminActorId)
      return denied();
    const lineageSQL = `SELECT x.created_at FROM process_snapshot_transfers x JOIN process_snapshot_activations a
      ON a.transfer_id=x.id AND a.phase='active' JOIN process_owner_bootstrap b ON b.id=1 AND b.manifest_sha=x.manifest_sha
      WHERE x.id=? AND EXISTS (${resetDbProofSQL})`;
    const lineageArgs = [
      g.transferId,
      g.dbTarget,
      g.transferId,
      g.projectId,
      g.ownerId,
      g.bootstrapAttemptId,
    ];
    const bound = await env.DB.prepare(lineageSQL)
      .bind(...lineageArgs)
      .first<{ created_at: number }>();
    if (
      !bound ||
      !Number.isSafeInteger(bound.created_at) ||
      bound.created_at <= 0
    )
      return denied();
    // Extract only canonical record handles from D1. Unsupported storage profiles have no broad fallback.
    const row = await env.DB.prepare(
      `SELECT revision,json_extract("values",'$.maintenanceMode') AS overlay,
    ${keys.map((k) => `json_extract("values",'$.__processRecords.values.${k}') AS "${k}"`).join(',')}
    FROM shared_state WHERE id=1 AND json_extract("values",'$.__processRecords.version')=1`,
    ).first<Record<string, string | null> & { revision: number }>();
    if (!row) throw Error();
    const reader = proofReader(env.STATE_ARCHIVE),
      state: State = { revision: row.revision, values: {} };
    for (const key of authKeys)
      if (row[key])
        state.values[key] = JSON.stringify(
          await reader.record(JSON.parse(row[key]!)),
        );
    if (row.overlay != null) state.values.maintenanceMode = row.overlay;
    const authorized = async () => {
      const actor = await identity(request, state);
      return (
        !!actor &&
        actor.id === g.adminActorId &&
        actor.role === 'admin' &&
        actor.sessionType === 'platform' &&
        state.values.maintenanceMode !== '1' &&
        (await can(request, state, 'equipment.view')) &&
        (await can(request, state, 'equipment.delete')) &&
        ((await can(request, state, 'equipment.save')) ||
          (await can(request, state, 'equipment.edit'))) &&
        (await can(request, state, 'approval.compare')) &&
        (await can(request, state, 'routine.view'))
      );
    };
    if (!(await authorized())) return denied();
    const control = await reader.record(
      JSON.parse(row.routineEquipmentControl!),
    );
    const ledger = await reader.record(JSON.parse(row.pieceCalibrationLedger!));
    const result = await fixturePins(
      g,
      row.revision,
      bound.created_at,
      control,
      ledger,
      reader,
    );
    if (!(await authorized()) || Date.now() >= Date.parse(g.expiresAt))
      return denied();
    const current = await env.DB.prepare(
      `SELECT 1 AS ok FROM shared_state s WHERE s.id=1 AND s.revision=? AND EXISTS (${lineageSQL}) AND unixepoch('now')<?`,
    )
      .bind(
        row.revision,
        ...lineageArgs,
        Math.floor(Date.parse(g.expiresAt) / 1000),
      )
      .first();
    return current
      ? reply(result, 200)
      : reply({ error: 'FIXTURE_PROOF_CHANGED' }, 409);
  } catch {
    return reply({ error: 'FIXTURE_PROOF_INCOMPLETE' }, 422);
  }
}
export const HEAD = () =>
  new Response(null, {
    status: 405,
    headers: { ...responseHeaders, Allow: 'GET' },
  });
export const POST = () => reply({ error: 'METHOD_NOT_ALLOWED' }, 405);
