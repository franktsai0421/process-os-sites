import { createHash } from 'node:crypto';
import { env } from 'cloudflare:workers';
import { resetDbProofSQL } from './routine-reset-authority';
import { importNamespace } from './snapshot-hosted-transfer.mjs';

type Selection = {
  projectId: string;
  origin: string;
  dbTarget: string;
  transferId: string;
  ownerId: string;
  bootstrapAttemptId: string;
};
export type EquipmentLineage = {
  sql: string;
  params: (string | number)[];
  createdAt: number;
};
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const hash = /^[a-f0-9]{64}$/;
const active = `FROM process_snapshot_transfers x JOIN process_snapshot_activations a ON a.transfer_id=x.id AND a.phase='active'
 JOIN process_owner_bootstrap b ON b.id=1
 WHERE x.id=? AND EXISTS (${resetDbProofSQL}) AND NOT EXISTS(SELECT 1 FROM process_import_retirements WHERE transfer_id=x.id)`;

// Retirement migration 0004 preserves the old receiving transfer and archives its
// original singleton target and budget. Only a completed switch names a successor.
const successor = `SELECT r.archive,r.policy_sha,r.next_policy_sha,q.policy
 FROM process_import_retirements r
 JOIN process_snapshot_transfers o ON o.id=r.transfer_id
 JOIN process_import_budget q ON q.id=1
 WHERE (r.transfer_id,r.project_id,r.target,o.owner_id,r.manifest_sha,r.next_manifest_sha,o.manifest_key)=(?,?,?,?,?,?,?)
   AND (o.project_id,o.target,o.manifest_sha,q.policy_sha)=(r.project_id,r.target,r.manifest_sha,r.next_policy_sha)
   AND (r.state,o.phase,o.verify_cursor,q.state)=('retired','receiving',0,'complete') AND q.active_request IS NULL
   AND NOT EXISTS(SELECT 1 FROM process_snapshot_activations WHERE transfer_id=o.id)
   AND length(r.archive)<=16384 AND length(q.policy)<=8192`;

export async function equipmentTestLineage(
  g: Selection,
): Promise<EquipmentLineage | null> {
  const args = [
    g.transferId,
    g.dbTarget,
    g.transferId,
    g.projectId,
    g.ownerId,
    g.bootstrapAttemptId,
  ];
  const row = await env.DB.prepare(
    `SELECT x.manifest_sha AS current,b.manifest_sha AS original,x.manifest_key,x.created_at ${active}`,
  )
    .bind(...args)
    .first<{
      current: string;
      original: string;
      manifest_key: string;
      created_at: number;
    }>();
  if (
    !row ||
    ![row.original, row.current].every((v) => hash.test(v)) ||
    !Number.isSafeInteger(row.created_at) ||
    row.created_at <= 0
  )
    return null;
  const id = (manifest: string) =>
    digest(JSON.stringify([g.projectId, g.dbTarget, manifest]));
  const manifestKey = importNamespace + g.transferId + '/manifest.json';
  if (id(row.current) !== g.transferId || row.manifest_key !== manifestKey)
    return null;
  const sql = `SELECT 1 ${active} AND b.manifest_sha=? AND x.manifest_sha=? AND x.created_at=? AND x.manifest_key=?`;
  const params = [
    ...args,
    row.original,
    row.current,
    row.created_at,
    manifestKey,
  ];
  if (row.original === row.current)
    return { sql, params, createdAt: row.created_at };
  const oldId = id(row.original),
    archiveArgs = [
      oldId,
      g.projectId,
      g.dbTarget,
      g.ownerId,
      row.original,
      row.current,
      importNamespace + oldId + '/manifest.json',
    ];
  const receipt = await env.DB.prepare(successor)
    .bind(...archiveArgs)
    .first<{
      archive: string;
      policy_sha: string;
      next_policy_sha: string;
      policy: string;
    }>();
  if (!receipt) return null;
  try {
    const archived = JSON.parse(receipt.archive);
    const { target, transfer, budget, unresolvedAttemptId } = archived;
    if (
      target.id !== 1 ||
      target.transfer_id !== oldId ||
      target.target !== g.dbTarget ||
      transfer.id !== oldId ||
      transfer.project_id !== g.projectId ||
      transfer.owner_id !== g.ownerId ||
      transfer.target !== g.dbTarget ||
      transfer.manifest_sha !== row.original ||
      transfer.manifest_key !== importNamespace + oldId + '/manifest.json' ||
      transfer.phase !== 'receiving' ||
      transfer.verify_cursor !== 0 ||
      budget.id !== 1 ||
      budget.policy_sha !== receipt.policy_sha ||
      !['open', 'stopped'].includes(budget.state) ||
      !/^[a-f0-9-]{36}$/.test(unresolvedAttemptId) ||
      budget.active_request !== unresolvedAttemptId
    )
      return null;
    for (const [raw, sha, manifest] of [
      [archived.budget.policy, receipt.policy_sha, row.original],
      [receipt.policy, receipt.next_policy_sha, row.current],
    ]) {
      const policy = JSON.parse(raw);
      if (
        digest(JSON.stringify(policy)) !== sha ||
        policy.projectId !== g.projectId ||
        policy.targetFingerprint !== g.dbTarget ||
        policy.origin !== g.origin ||
        policy.ownerId !== g.ownerId ||
        policy.manifestSha256 !== manifest
      )
        return null;
    }
  } catch {
    return null;
  }
  // Re-evaluate the exact receipt and hashed policy bytes in the last read or write CAS.
  return {
    createdAt: row.created_at,
    sql:
      sql +
      ` AND EXISTS (${successor}
    AND (r.archive,r.policy_sha,r.next_policy_sha,q.policy)=(?,?,?,?))`,
    params: [
      ...params,
      ...archiveArgs,
      receipt.archive,
      receipt.policy_sha,
      receipt.next_policy_sha,
      receipt.policy,
    ],
  };
}
