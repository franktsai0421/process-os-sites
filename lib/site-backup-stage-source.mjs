import { createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';
import {
  allowsMode,
  privateCall,
  hex64,
  id32,
  requireStage as need,
} from './site-backup-stage-protocol.mjs';
import { approvedRecipient } from './site-backup-observation-seal.mjs';
import { verifyJobProof } from './site-backup-observation-job.mjs';
import { stageRelease } from './site-backup-stage-release.mjs';
const keyed = (key, ...v) =>
  createHmac('sha256', key).update(JSON.stringify(v)).digest('hex');
export function activeStage(env, permit) {
  const p = stageRelease && {
    ...stageRelease,
    program: env.PROCESS_STAGE_PROGRAM,
  };
  if (
    !allowsMode(p, env.PROCESS_STAGE_MODE) ||
    permit.mode !== 'owner-private-file' ||
    permit.owner !== 'frank' ||
    permit.origin !== p.sourceOrigin ||
    permit.project !== p.sourceProject ||
    permit.program !== p.program ||
    p.sourceProject === p.receiverProject ||
    p.sourceOrigin === p.receiverOrigin ||
    !id32.test(p.run) ||
    !hex64.test(p.kid) ||
    !Number.isSafeInteger(p.keyVersion) ||
    p.keyVersion < 1 ||
    !hex64.test(env.PROCESS_STAGE_SIGNING_HEX || '') ||
    !hex64.test(env.PROCESS_STAGE_CURSOR_HEX || '') ||
    env.PROCESS_STAGE_SIGNING_HEX === env.PROCESS_STAGE_CURSOR_HEX ||
    [env.PROCESS_STAGE_CURSOR_HEX, env.PROCESS_STAGE_SIGNING_HEX].includes(
      env.PROCESS_SESSION_SECRET,
    ) ||
    typeof env.PROCESS_STAGE_SERVICE_TOKEN !== 'string' ||
    !env.PROCESS_STAGE_SERVICE_TOKEN.length
  )
    return null;
  const u = new URL(p.receiverOrigin);
  need(u.origin === p.receiverOrigin && u.protocol === 'https:');
  const recipient = approvedRecipient(env.PROCESS_STAGE_RECIPIENT_SPKI);
  need(recipient.kid === p.kid);
  return { p, recipient };
}
const publicState = (j) => ({
  id: j.id,
  generation: j.generation,
  rev: j.rev,
  frames: j.frames,
  bytes: j.bytes,
  head: j.head,
  finished: j.finished,
  expires: j.expires,
  disk: j.disk,
  delivered: j.delivered,
  cutCertified: false,
});
export async function stagedRequest({
  request,
  env,
  permit,
  stage,
  auth,
  cookie,
  observe,
}) {
  need(stage && request.method === 'POST' && cookie);
  const action = request.headers.get('X-Stage-Action'),
    { p, recipient } = stage;
  if (env.PROCESS_STAGE_MODE === 'probe-v1') {
    need(action === 'probe');
    const epoch = await auth();
    const response = await privateCall(
      p,
      {
        sign: env.PROCESS_STAGE_SIGNING_HEX,
        service: env.PROCESS_STAGE_SERVICE_TOKEN,
      },
      'probe',
      {},
    );
    need((await auth()) === epoch && response.transportVerified === true);
    return { transportVerified: true };
  }
  need(
    ['open', 'resume', 'status', 'step', 'read', 'disk', 'delivered'].includes(
      action,
    ),
  );
  const epoch = await auth(),
    now = Date.now(),
    payload = JSON.parse(
      Buffer.from(cookie.split('.')[0], 'base64').toString('utf8'),
    );
  need(
    payload.version === 2 &&
      payload.id === permit.owner &&
      payload.sessionType === 'platform' &&
      typeof payload.nonce === 'string' &&
      Number.isSafeInteger(payload.expires) &&
      payload.expires > now,
  );
  const issued = payload.expires - 8 * 3600000;
  need(issued <= now);
  const secret = env.PROCESS_STAGE_CURSOR_HEX,
    security = keyed(secret, 'scope/1', p, permit.scope, permit.owner, epoch);
  const base = {
    id: p.run,
    security,
    actor: keyed(secret, 'actor/1', security, cookie),
    issued,
    until: payload.expires,
  };
  const check = async () =>
    need((await auth()) === epoch && Date.now() < payload.expires);
  const call = async (op, more = {}) => {
    await check();
    const result = await privateCall(
      p,
      {
        sign: env.PROCESS_STAGE_SIGNING_HEX,
        service: env.PROCESS_STAGE_SERVICE_TOKEN,
      },
      op,
      { ...base, ...more },
    );
    await check();
    return result;
  };
  let j = await call(['open', 'resume'].includes(action) ? action : 'status');
  need(j.id === p.run && j.expires > Date.now());
  const visible = (v) => {
    need(v.id === p.run && v.expires > Date.now());
    return {
      ...publicState(v),
      kid: p.kid,
      ...(v.finished
        ? {
            challenge: keyed(
              secret,
              'output-proof/1',
              p.run,
              base.actor,
              v.generation,
              v.head,
              v.expires,
            ),
          }
        : {}),
    };
  };
  if (['open', 'resume', 'status'].includes(action)) return visible(j);
  // The client can repeat a lost step with its old compare value. Never run a
  // second source observation or advance again on that retry.
  const reqNumber = (name) => {
    const s = request.headers.get(name);
    need(/^(0|[1-9][0-9]{0,8})$/.test(s || ''));
    return Number(s);
  };
  const revision = reqNumber('X-Stage-Revision'),
    generation = reqNumber('X-Stage-Generation');
  need(generation === j.generation && revision <= j.rev);
  if (action === 'step' && revision < j.rev) return visible(j);
  need(revision === j.rev);
  const fence = { rev: j.rev, generation: j.generation, head: j.head };
  if (action === 'step') {
    need(!j.finished);
    const recovered = await call('recover', fence);
    if (recovered.rev !== j.rev || recovered.generation !== j.generation)
      return visible(recovered);
    const result = await observe({
      job: j.id,
      deadline: j.expires,
      recipient,
      key: Buffer.from(keyed(secret, 'cursor/1', security, j.id), 'hex'),
      cursor: j.cursor,
    });
    need(
      result.id === j.id &&
        result.complete === (result.next === null) &&
        (!result.complete || result.frame),
    );
    j = await call('append', {
      ...fence,
      frame: result.frame,
      next: result.next,
    });
    return visible(j);
  }
  if (action === 'read') {
    const ordinal = reqNumber('X-Stage-Ordinal'),
      spki = request.headers.get('X-Stage-Output-SPKI');
    approvedRecipient(spki);
    await verifyJobProof(
      visible(j).challenge,
      spki,
      request.headers.get('X-Stage-Output-Proof'),
    );
    const value = await call('read', { ...fence, ordinal, spki });
    const latest = await call('status');
    need(
      latest.expires > Date.now() &&
        latest.generation === j.generation &&
        latest.head === j.head &&
        latest.finished,
    );
    return value;
  }
  const hash = request.headers.get('X-Stage-File-SHA');
  need(hex64.test(hash || ''));
  return visible(await call(action, { ...fence, hash }));
}
