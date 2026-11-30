// Generate the predecessor evidence with the actual two-transaction retirement service,
// then install its exact rows into the isolated Worker fixture's completed import.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setup as isolatedImport } from './hosted-import-fixtures.mjs';
import { createRetirement } from '../lib/snapshot-retirement.mjs';
import {
  attemptCeilings,
  validateAttemptPolicy,
} from '../lib/snapshot-attempt-policy.mjs';
const sha = (s) => createHash('sha256').update(s).digest('hex');

export async function retiredImport(f, g) {
  const current = await f.db
    .prepare('SELECT * FROM process_snapshot_transfers WHERE id=?')
    .bind(g.transferId)
    .first();
  const scratch = await isolatedImport({
    canonical: false,
    ownerId: g.ownerId,
  });
  try {
    const { db, bucket, sqlite } = scratch;
    const original = sha('isolated cancelled fixture package'),
      now = Date.now();
    const pins = {
      origin: g.origin,
      projectId: g.projectId,
      ownerId: g.ownerId,
      targetFingerprint: g.dbTarget,
      manifestSha256: current.manifest_sha,
    };
    const oldPins = { ...pins, manifestSha256: original };
    const identity = (manifest) =>
      sha(JSON.stringify([g.projectId, g.dbTarget, manifest]));
    const old = identity(original),
      next = identity(current.manifest_sha);
    const policy = (pin) =>
      validateAttemptPolicy(
        {
          ...pin,
          mode: 'bounded-attempt',
          capacityKnown: false,
          approvalId: 'isolated-fixture-retirement',
          issuedAt: new Date(now - 1000).toISOString(),
          expiresAt: new Date(now + 600000).toISOString(),
          ...attemptCeilings,
        },
        pin,
        now,
      );
    const oldPolicy = JSON.stringify(policy(oldPins)),
      op = randomUUID();
    const oldKey = 'process-import/v1/' + old + '/manifest.json';
    sqlite
      .prepare(
        "INSERT INTO process_snapshot_transfers(id,project_id,target,manifest_sha,manifest_key,owner_id,phase,version,verify_cursor,chunk_count,total_bytes,created_at,expires_at) VALUES(?,?,?,?,?,?,'receiving',1,0,2,100,1,2)",
      )
      .run(old, g.projectId, g.dbTarget, original, oldKey, g.ownerId);
    sqlite
      .prepare('INSERT INTO process_snapshot_target VALUES(1,?,?)')
      .run(g.dbTarget, old);
    sqlite
      .prepare(
        "INSERT INTO process_import_attempts VALUES(?,'chunk','running',1)",
      )
      .run(op);
    sqlite
      .prepare(
        "INSERT INTO process_import_budget(id,policy_sha,policy,state,active_request) VALUES(1,?,?,'open',?)",
      )
      .run(sha(oldPolicy), oldPolicy, op);
    const plan = {
      format: 'PROCESS_OS_CANCELLED_CAMPAIGN_V1',
      projectId: g.projectId,
      ownerId: g.ownerId,
      targetFingerprint: g.dbTarget,
      oldManifestSha256: original,
      oldPolicySha256: sha(oldPolicy),
      oldTransferId: old,
      expectedActiveRequest: op,
      nextManifestSha256: current.manifest_sha,
      issuedAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now + 600000).toISOString(),
    };
    const service = createRetirement({
      db,
      bucket,
      pins,
      policy: policy(pins),
      plan,
    });
    const receipt = await service.retire({
      id: g.ownerId,
      role: 'admin',
      sessionType: 'platform',
      exportAllowed: true,
    });
    assert.equal(receipt.state, 'retired');
    assert.equal(receipt.nextTransferId, g.transferId);
    for (const table of [
      'process_snapshot_transfers',
      'process_import_attempts',
      'process_import_retirements',
      'process_import_budget',
    ]) {
      const row = sqlite.prepare('SELECT * FROM ' + table).get();
      await f.db
        .prepare(
          'INSERT INTO ' +
            table +
            ' (' +
            Object.keys(row).join(',') +
            ') VALUES (' +
            Object.keys(row)
              .map(() => '?')
              .join(',') +
            ')',
        )
        .bind(...Object.values(row))
        .run();
    }
    // The destination fixture already has the successor's active transfer and resources.
    await f.db.batch([
      f.db
        .prepare('UPDATE process_owner_bootstrap SET manifest_sha=? WHERE id=1')
        .bind(original),
      f.db.prepare(
        "UPDATE process_import_budget SET state='complete' WHERE id=1",
      ),
    ]);
    return { next, old, original };
  } finally {
    await scratch.close();
  }
}
