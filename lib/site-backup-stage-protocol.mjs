// Shared by the source and the independent receiver. All protocol metadata is
// authenticated, including direction, version, both project IDs and operation.
const enc = new TextEncoder();
export const frameLimit = 12 * 1024 * 1024;
export const wireLimit = frameLimit + 16384;
export const hex64 = /^[a-f0-9]{64}$/;
export const id32 = /^[a-f0-9]{32}$/;
export const toHex = (b) =>
  Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join(
    '',
  );
export const unhex = (s) =>
  Uint8Array.from(s.match(/../g), (n) => parseInt(n, 16));
export const digest = async (value) =>
  toHex(
    await crypto.subtle.digest(
      'SHA-256',
      typeof value === 'string' ? enc.encode(value) : value,
    ),
  );
export function requireStage(value) {
  if (!value) throw Error('OBS_STAGE_REFUSED');
}
export async function boundedText(body, limit = wireLimit) {
  requireStage(body);
  const reader = body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      requireStage(value.length > 0 && size <= limit);
      chunks.push(value);
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(all);
}
export function allowsMode(profile, mode) {
  return (
    typeof profile?.transfer === 'boolean' &&
    (mode === 'probe-v1' || (mode === 'private-v1' && profile.transfer))
  );
}
export function context(profile) {
  return [
    profile.transfer,
    profile.sourceProject,
    profile.sourceOrigin,
    profile.receiverProject,
    profile.receiverOrigin,
    profile.program,
    profile.run,
    profile.keyVersion,
    profile.kid,
  ];
}
async function hkey(secret) {
  requireStage(hex64.test(secret));
  return crypto.subtle.importKey(
    'raw',
    unhex(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
function message(p, op, time, nonce, bodyHash, direction) {
  return enc.encode(
    JSON.stringify([
      'process-private-stage/1',
      direction,
      context(p),
      op,
      time,
      nonce,
      bodyHash,
    ]),
  );
}
export async function sign(secret, p, op, time, nonce, bodyHash, direction) {
  return toHex(
    await crypto.subtle.sign(
      'HMAC',
      await hkey(secret),
      message(p, op, time, nonce, bodyHash, direction),
    ),
  );
}
export async function verify(
  secret,
  p,
  op,
  time,
  nonce,
  bodyHash,
  direction,
  tag,
) {
  requireStage(
    hex64.test(tag || '') &&
      id32.test(nonce || '') &&
      Number.isSafeInteger(time) &&
      Math.abs(Date.now() - time) < 15000,
  );
  requireStage(
    await crypto.subtle.verify(
      'HMAC',
      await hkey(secret),
      unhex(tag),
      message(p, op, time, nonce, bodyHash, direction),
    ),
  );
}
export async function privateCall(p, secrets, op, data, transport = fetch) {
  const body = JSON.stringify(data);
  requireStage(body.length <= wireLimit);
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(16))),
    time = Date.now();
  const signature = await sign(
    secrets.sign,
    p,
    op,
    time,
    nonce,
    await digest(body),
    'request',
  );
  const r = await transport(p.receiverOrigin + '/private-stage/v1/' + op, {
    method: 'POST',
    redirect: 'manual',
    cache: 'no-store',
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      'OAI-Sites-Authorization': 'Bearer ' + secrets.service,
      'X-Stage-Time': String(time),
      'X-Stage-Nonce': nonce,
      'X-Stage-MAC': signature,
    },
    body,
  });
  requireStage(r.ok);
  const text = await boundedText(r.body);
  await verify(
    secrets.sign,
    p,
    op,
    time,
    nonce,
    await digest(text),
    'reply',
    r.headers.get('X-Stage-MAC'),
  );
  return JSON.parse(text);
}
