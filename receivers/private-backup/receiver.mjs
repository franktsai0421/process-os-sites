// Separately packaged Worker. This module must never be dispatched by the business Site.
import {
  allowsMode,
  boundedText,
  context,
  digest,
  frameLimit,
  hex64,
  id32,
  requireStage as need,
  sign,
  verify,
} from '../../lib/site-backup-stage-protocol.mjs';
import { stageRelease } from '../../lib/site-backup-stage-release.mjs';
const safe = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const reply = (data, status, extra) =>
  Response.json(data, { status, headers: { ...safe, ...extra } });
const ms = Date.now,
  limit = 512 * 1024 ** 2;
function b64(s) {
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/')),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
const out64 = (b) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const nat = (n) => Number.isSafeInteger(n) && n >= 0;
const dbFor = (env) => env.DB.withSession('first-primary');
const sql = (db, q, ...v) => db.prepare(q).bind(...v);
const slot = (id, g, r) => 'private-stage/v1/' + id + '/' + g + '/' + r;
const scopeOf = (p) => digest(JSON.stringify(context(p)));
function summary(j) {
  return {
    id: j.id,
    generation: j.generation,
    rev: j.rev,
    frames: j.frames,
    bytes: j.bytes,
    head: j.head,
    cursor: j.cursor,
    finished: !!j.finished,
    expires: j.expires,
    disk: j.disk,
    delivered: j.delivered,
  };
}
async function keyMaterial(env, p) {
  const jwk = JSON.parse(env.STAGE_RECIPIENT_PRIVATE_JWK || 'null');
  need(
    jwk?.kty === 'RSA' &&
      jwk.d &&
      jwk.e === 'AQAB' &&
      b64(jwk.n).byteLength === 384,
  );
  const alg = { name: 'RSA-OAEP', hash: 'SHA-256' };
  const pub = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', e: jwk.e, n: jwk.n },
    alg,
    true,
    ['encrypt'],
  );
  need((await digest(await crypto.subtle.exportKey('spki', pub))) === p.kid);
  return crypto.subtle.importKey('jwk', jwk, alg, false, ['decrypt']);
}
const fence =
  'id=? AND scope=? AND security=? AND actor=? AND generation=? AND rev=? AND head=? AND expires>? AND closed=0';
const fv = (j, time) => [
  j.id,
  j.scope,
  j.security,
  j.actor,
  j.generation,
  j.rev,
  j.head,
  time,
];
async function frameKey(frame, p, privateKey) {
  const fields = frame.split('.');
  need(
    fields.length === 5 && fields.every((f) => f && /^[A-Za-z0-9_-]+$/.test(f)),
  );
  const header = new TextDecoder().decode(b64(fields[0]));
  need(
    header ===
      JSON.stringify({ alg: 'RSA-OAEP-256', enc: 'A256GCM', kid: p.kid }) &&
      b64(fields[1]).length === 384 &&
      b64(fields[2]).length === 12 &&
      b64(fields[4]).length === 16,
  );
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      b64(fields[1]),
    ),
  );
}
async function operation(env, p, op, q) {
  const db = dbFor(env),
    scope = await scopeOf(p),
    id = p.run;
  need(
    q.id === id &&
      hex64.test(q.security) &&
      hex64.test(q.actor) &&
      nat(q.issued) &&
      nat(q.until) &&
      q.issued <= ms() &&
      ms() < q.until &&
      q.until - q.issued === 8 * 3600000,
  );
  const load = () =>
    sql(
      db,
      'SELECT * FROM stage_job WHERE id=? AND scope=? AND security=? AND closed=0 AND expires>?',
      id,
      scope,
      q.security,
      ms(),
    ).first();
  const high = () =>
    sql(
      db,
      'SELECT version,kid FROM stage_generation ORDER BY version DESC LIMIT 1',
    ).first();
  if (op === 'open') {
    await keyMaterial(env, p);
    await sql(
      db,
      'INSERT INTO stage_generation(version,kid) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM stage_generation WHERE version>=?) AND NOT EXISTS(SELECT 1 FROM stage_job WHERE closed=0 AND expires>?)',
      p.keyVersion,
      p.kid,
      p.keyVersion,
      ms(),
    ).run();
  }
  const active = await high();
  need(active?.version === p.keyVersion && active.kid === p.kid);
  if (op === 'open')
    await sql(
      db,
      'INSERT OR IGNORE INTO stage_job(id,scope,security,actor,issued,confirmed,expires,generation) SELECT ?,?,?,?,?,?,?,1 WHERE NOT EXISTS(SELECT 1 FROM stage_job WHERE closed=0) AND (SELECT COUNT(*) FROM stage_job)<64',
      id,
      scope,
      q.security,
      q.actor,
      q.issued,
      ms(),
      ms() + 8 * 3600000,
    ).run();
  let j = await load();
  need(j);
  if (op === 'resume' && j.actor !== q.actor) {
    need(q.issued > j.confirmed && q.issued > j.issued && j.generation < 64);
    const result = await sql(
      db,
      'UPDATE stage_job SET actor=?,issued=?,confirmed=?,generation=generation+1 WHERE ' +
        fence,
      q.actor,
      q.issued,
      ms(),
      ...fv(j, ms()),
    ).run();
    need(result.meta.changes === 1);
    j = await load();
  }
  need(j && j.actor === q.actor && j.issued === q.issued && ms() < q.until);
  if (['open', 'resume', 'status'].includes(op)) return summary(j);
  need(q.generation === j.generation && q.rev === j.rev && q.head === j.head);
  if (op === 'recover') {
    const intent = await sql(
      db,
      'SELECT * FROM stage_slot WHERE job=? AND generation=? AND rev=?',
      id,
      j.generation,
      j.rev,
    ).first();
    if (!intent) return summary(j);
    const obj = await env.BUCKET.get(slot(id, j.generation, j.rev));
    if (!obj) {
      // Fence the absent upload. The old slot remains on the expiry checklist.
      const changed = await sql(
        db,
        'UPDATE stage_job SET generation=generation+1,confirmed=? WHERE generation<64 AND ' +
          fence,
        ms(),
        ...fv(j, ms()),
      ).run();
      need(changed.meta.changes === 1);
      return summary(await load());
    }
    need(obj.size === intent.size);
    const body = await boundedText(obj.body, frameLimit + 1);
    need(body.endsWith('\n') && (await digest(body)) === intent.digest);
    q = { ...q, frame: body.slice(0, -1), next: intent.next };
    op = 'append';
  }
  if (op === 'append') {
    need(
      !j.finished &&
        j.rev < 32768 &&
        (q.next === null ||
          (typeof q.next === 'string' && /^[\w-]{40,6300}$/.test(q.next))) &&
        (q.frame !== null || q.next !== null),
    );
    const has = q.frame !== null;
    let delta = 0,
      sum = null,
      nextHead = j.head;
    if (has) {
      need(typeof q.frame === 'string' && q.frame.length <= frameLimit);
      const cek = await frameKey(q.frame, p, await keyMaterial(env, p));
      try {
        const parts = q.frame.split('.'),
          body = b64(parts[3]),
          tag = b64(parts[4]),
          sealed = new Uint8Array(body.length + tag.length);
        sealed.set(body);
        sealed.set(tag, body.length);
        const aes = await crypto.subtle.importKey(
          'raw',
          cek,
          'AES-GCM',
          false,
          ['decrypt'],
        );
        const clear = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: b64(parts[2]),
            additionalData: new TextEncoder().encode(parts[0]),
          },
          aes,
          sealed,
        );
        const rec = JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(clear),
        );
        need(
          rec.id === id &&
            rec.ordinal === j.frames &&
            !!rec.page !== !!rec.receipt &&
            !!rec.receipt === (q.next === null),
        );
        if (rec.receipt)
          need(
            rec.receipt.id === id &&
              rec.receipt.program === p.program &&
              rec.receipt.site.project === p.sourceProject &&
              rec.receipt.site.origin === p.sourceOrigin &&
              rec.receipt.cutCertified === false,
          );
      } finally {
        cek.fill(0);
      }
      const body = q.frame + '\n';
      delta = body.length;
      sum = await digest(body);
      nextHead = await digest(j.head + sum);
      need(j.bytes + delta <= limit);
      // One serial D1 transaction reserves bytes once for this immutable slot.
      // A replay finds the paid intent, and another digest cannot adopt it.
      const limits = fv(j, ms()),
        slotFields = [id, j.generation, j.rev],
        uncharged =
          'job=? AND generation=? AND rev=? AND digest=? AND charged=0';
      await db.batch([
        sql(
          db,
          'INSERT OR IGNORE INTO stage_slot(job,generation,rev,size,digest,next) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM stage_job WHERE ' +
            fence +
            ' AND reserved+?<=?)',
          ...slotFields,
          delta,
          sum,
          q.next,
          ...limits,
          delta,
          limit,
        ),
        sql(
          db,
          'UPDATE stage_job SET reserved=reserved+? WHERE ' +
            fence +
            ' AND EXISTS(SELECT 1 FROM stage_slot WHERE ' +
            uncharged +
            ')',
          delta,
          ...limits,
          ...slotFields,
          sum,
        ),
        sql(
          db,
          'UPDATE stage_slot SET charged=1 WHERE ' +
            uncharged +
            ' AND EXISTS(SELECT 1 FROM stage_job WHERE ' +
            fence +
            ')',
          ...slotFields,
          sum,
          ...limits,
        ),
      ]);
      const intent = await sql(
        db,
        'SELECT size,digest,next,charged FROM stage_slot WHERE job=? AND generation=? AND rev=?',
        id,
        j.generation,
        j.rev,
      ).first();
      need(
        intent &&
          intent.charged === 1 &&
          intent.size === delta &&
          intent.digest === sum &&
          intent.next === q.next,
      );
      const key = slot(id, j.generation, j.rev);
      const written = await env.BUCKET.put(key, body, {
        onlyIf: { etagDoesNotMatch: '*' },
      });
      if (!written) {
        const saved = await env.BUCKET.get(key);
        need(
          saved?.size === delta &&
            (await digest(await boundedText(saved.body, frameLimit + 1))) ===
              sum,
        );
      }
    }
    need(ms() < q.until);
    const stmts = [],
      commitTime = ms();
    if (has)
      stmts.push(
        sql(
          db,
          'INSERT INTO stage_frame(job,ordinal,gen,rev,digest,size) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM stage_job WHERE ' +
            fence +
            ')',
          id,
          j.frames,
          j.generation,
          j.rev,
          sum,
          delta,
          ...fv(j, commitTime),
        ),
      );
    stmts.push(
      sql(
        db,
        'UPDATE stage_job SET rev=rev+1,frames=frames+?,bytes=bytes+?,head=?,cursor=?,finished=?,confirmed=? WHERE ' +
          fence,
        has ? 1 : 0,
        delta,
        nextHead,
        q.next,
        q.next === null ? 1 : 0,
        commitTime,
        ...fv(j, commitTime),
      ),
    );
    const res = await db.batch(stmts);
    need(res.every((x) => x.meta.changes === 1));
  } else {
    need(j.finished);
    if (op === 'read') {
      need(
        nat(q.ordinal) &&
          q.ordinal < j.frames &&
          typeof q.spki === 'string' &&
          /^[\w-]{500,850}$/.test(q.spki),
      );
      const row = await sql(
        db,
        'SELECT * FROM stage_frame WHERE job=? AND ordinal=?',
        id,
        q.ordinal,
      ).first();
      need(row);
      const o = await env.BUCKET.get(slot(id, row.gen, row.rev));
      need(o?.size === row.size);
      const text = await boundedText(o.body, frameLimit + 1);
      need(text.endsWith('\n') && (await digest(text)) === row.digest);
      const pub = await crypto.subtle.importKey(
        'spki',
        b64(q.spki),
        { name: 'RSA-OAEP', hash: 'SHA-256' },
        false,
        ['encrypt'],
      );
      need(
        pub.algorithm.modulusLength === 3072 &&
          out64(pub.algorithm.publicExponent) === 'AQAB',
      );
      const cek = await frameKey(
        text.slice(0, -1),
        p,
        await keyMaterial(env, p),
      );
      let wrapped;
      try {
        const label = new TextEncoder().encode(
          JSON.stringify([
            'stage-read/1',
            id,
            p.kid,
            j.head,
            q.ordinal,
            row.digest,
            await digest(b64(q.spki)),
          ]),
        );
        wrapped = out64(
          await crypto.subtle.encrypt({ name: 'RSA-OAEP', label }, pub, cek),
        );
      } finally {
        cek.fill(0);
      }
      const valid = await load();
      need(
        valid &&
          valid.generation === j.generation &&
          valid.actor === j.actor &&
          valid.head === j.head &&
          ms() < q.until,
      );
      return {
        frame: text.slice(0, -1),
        digest: row.digest,
        wrapped,
        ordinal: q.ordinal,
      };
    }
    need(op === 'disk' || op === 'delivered');
    need(hex64.test(q.hash || ''));
    const field = op === 'disk' ? 'disk' : 'delivered';
    need(
      (j[field] === null || j[field] === q.hash) &&
        (op === 'disk' || j.disk === q.hash),
    );
    const res = await sql(
      db,
      'UPDATE stage_job SET ' +
        field +
        '=? WHERE (' +
        field +
        ' IS NULL OR ' +
        field +
        '=?) AND ' +
        fence,
      q.hash,
      q.hash,
      ...fv(j, ms()),
    ).run();
    need(res.meta.changes === 1);
  }
  j = await load();
  need(
    j && j.actor === q.actor && j.generation === q.generation && ms() < q.until,
  );
  return summary(j);
}
// Expiry admission applies even if the platform misses every scheduled tick.
// Cleanup never enumerates the bucket. Tombstones fence delayed create-only PUTs.
export async function sweep(env) {
  const db = dbFor(env),
    j = await sql(
      db,
      'SELECT id FROM stage_job WHERE closed=0 AND expires<=? ORDER BY expires LIMIT 1',
      ms(),
    ).first();
  if (!j) return;
  const rows = (
    await sql(
      db,
      'SELECT generation,rev FROM stage_slot WHERE job=? LIMIT 8',
      j.id,
    ).all()
  ).results;
  for (const r of rows) {
    const key = slot(j.id, r.generation, r.rev),
      o = await env.BUCKET.head(key);
    if (!o || o.size !== 0)
      need(
        await env.BUCKET.put(key, new Uint8Array(), {
          onlyIf: o ? { etagMatches: o.etag } : { etagDoesNotMatch: '*' },
        }),
      );
    await sql(
      db,
      'DELETE FROM stage_slot WHERE job=? AND generation=? AND rev=?',
      j.id,
      r.generation,
      r.rev,
    ).run();
  }
  if (!rows.length) {
    await sql(
      db,
      'DELETE FROM stage_frame WHERE job=? AND ordinal IN(SELECT ordinal FROM stage_frame WHERE job=? LIMIT 128)',
      j.id,
      j.id,
    ).run();
    await sql(
      db,
      "UPDATE stage_job SET closed=1,cursor=NULL,actor='',security='',disk=NULL,delivered=NULL WHERE id=? AND NOT EXISTS(SELECT 1 FROM stage_frame WHERE job=?)",
      j.id,
      j.id,
    ).run();
  }
}
// The separately reviewed project/run profile is public. Both services pin the
// merged program through independently configured runtime values so a reviewed
// source file never has to contain its own future Git commit.
export function receiver(profile) {
  return {
    async fetch(request, env) {
      try {
        const u = new URL(request.url),
          op = u.pathname.split('/').at(-1);
        if (!allowsMode(profile, env.STAGE_MODE))
          return reply({ error: 'STAGE_DISABLED' }, 404);
        const p = { ...profile, program: env.STAGE_SOURCE_PROGRAM };
        need(/^[a-f0-9]{40}$/.test(p.program) && !/^0+$/.test(p.program));
        const probe = env.STAGE_MODE === 'probe-v1';
        need(!probe || op === 'probe');
        if (op === 'sweep') {
          // A separately scoped maintenance capability can retire only already
          // expired object bytes. It cannot accept an ID, path, SQL or clock.
          const capability = request.headers.get('X-Stage-Sweep');
          need(
            env.STAGE_PROJECT === p.receiverProject &&
              u.href === p.receiverOrigin + '/private-stage/v1/sweep' &&
              request.method === 'POST' &&
              !request.headers.has('Cookie') &&
              hex64.test(capability || '') &&
              hex64.test(env.STAGE_SWEEP_SHA256 || '') &&
              (await digest(capability)) === env.STAGE_SWEEP_SHA256,
          );
          if (request.body) need((await boundedText(request.body, 0)) === '');
          await sweep(env);
          return new Response(null, { status: 204, headers: safe });
        }
        need(
          p &&
            env.STAGE_PROJECT === p.receiverProject &&
            p.sourceProject !== p.receiverProject &&
            u.origin === p.receiverOrigin &&
            u.protocol === 'https:' &&
            request.method === 'POST' &&
            !u.search &&
            u.pathname === '/private-stage/v1/' + op &&
            (probe
              ? ['probe']
              : [
                  'open',
                  'status',
                  'resume',
                  'recover',
                  'append',
                  'read',
                  'disk',
                  'delivered',
                ]
            ).includes(op) &&
            !request.headers.has('Cookie') &&
            request.headers.get('Content-Type') === 'application/json',
        );
        const text = await boundedText(request.body, probe ? 2 : undefined),
          time = Number(request.headers.get('X-Stage-Time')),
          nonce = request.headers.get('X-Stage-Nonce');
        await verify(
          env.STAGE_SIGNING_HEX,
          p,
          op,
          time,
          nonce,
          await digest(text),
          'request',
          request.headers.get('X-Stage-MAC'),
        );
        let value;
        if (probe) {
          need(text === '{}');
          await keyMaterial(env, p); // Verify native private-key import and pinned public fingerprint.
          value = { transportVerified: true };
        } else value = await operation(env, p, op, JSON.parse(text));
        const result = JSON.stringify(value);
        return new Response(result, {
          status: 200,
          headers: {
            ...safe,
            'Content-Type': 'application/json',
            'X-Stage-MAC': await sign(
              env.STAGE_SIGNING_HEX,
              p,
              op,
              time,
              nonce,
              await digest(result),
              'reply',
            ),
          },
        });
      } catch {
        return reply({ error: 'STAGE_UNAVAILABLE' }, 409);
      }
    },
    async scheduled(event, env, ctx) {
      if (
        profile?.transfer === true &&
        env.STAGE_MODE === 'private-v1' &&
        env.STAGE_PROJECT === profile.receiverProject
      )
        ctx.waitUntil(sweep(env));
    },
  };
}
export default receiver(stageRelease);
