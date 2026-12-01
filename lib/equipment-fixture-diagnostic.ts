import { env } from 'cloudflare:workers';
import { identityKeys } from './delivery-read-plan.mjs';
import {
  fixtureDiagnosticSelection,
  fixtureRemovalActor,
  fixtureRemovalFence,
  verifyFixtureRemoval,
} from './equipment-test-removal';
import { parseEquipmentWorkflow } from './equipment-workflow';
import { readState, verifiedSession, responseHeaders } from './process-state';

export async function fixtureDiagnosticGET(request: Request) {
  const reply = (body: unknown, status: number) =>
    Response.json(body, { status, headers: responseHeaders });
  const denied = () => reply({ error: 'FORBIDDEN' }, 403);
  const g = fixtureDiagnosticSelection(request);
  if (!g) return denied();
  const owner = async () => {
    const session = await verifiedSession(request);
    return (
      session?.sessionType === 'platform' &&
      session.id === g.ownerId &&
      Date.now() < Date.parse(g.expiresAt)
    );
  };
  const authKeys = [...identityKeys, 'processAccessControl', 'maintenanceMode'];
  try {
    if (!(await owner())) return denied();
    const auth = await readState({ keys: authKeys });
    const lineage = await fixtureRemovalActor(request, auth, g);
    if (!lineage) return denied();
    const key = 'routineEquipmentControl';
    const state = await readState({
      keys: [...authKeys, key, 'pieceCalibrationLedger'],
      modelKey: key,
    });
    if (!state.recordStorage)
      return reply({ error: 'FIXTURE_DIAGNOSTIC_UNAVAILABLE' }, 503);
    if (state.revision !== auth.revision)
      return reply({ error: 'FIXTURE_DIAGNOSTIC_CHANGED' }, 409);
    let result: Response;
    try {
      const model = parseEquipmentWorkflow(
        state.values[key],
        state.recordStorage.models.get(key),
      );
      result = reply(
        { eligible: !!(await verifyFixtureRemoval(request, state, model, g)) },
        200,
      );
    } catch (error) {
      const code =
        error instanceof Error &&
        error.message === 'FIXTURE_STANDARD_RECORD_SIZE'
          ? 'FIXTURE_STANDARD_RECORD_SIZE'
          : 'FIXTURE_DIAGNOSTIC_UNAVAILABLE';
      result = reply({ error: code }, 503);
    }
    if (!(await owner())) return denied();
    const fence = fixtureRemovalFence(g, lineage);
    const current = await env.DB.prepare(
      `SELECT 1 AS ok FROM shared_state WHERE id=1 AND revision=? AND ${fence.predicate}`,
    )
      .bind(state.revision, ...fence.params)
      .first();
    return current
      ? result
      : reply({ error: 'FIXTURE_DIAGNOSTIC_CHANGED' }, 409);
  } catch {
    return reply({ error: 'FIXTURE_DIAGNOSTIC_UNAVAILABLE' }, 503);
  }
}
