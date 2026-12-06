// Local files only. Output decryption material is supplied on fd 3. Retained
// temporary files contain original ciphertext; the checked V2 receiver owns its
// own exclusive private output directory.
import fs from 'node:fs/promises';
import { constants, readFileSync } from 'node:fs';
import {
  createPrivateKey,
  createPublicKey,
  createHash,
  privateDecrypt,
} from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { receiveCheckedFrames } from './site-backup-observation-unseal.mjs';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const need = (v) => {
  if (!v) throw Error('STAGED_FILE_REFUSED');
};
export async function receiveStaged(parts, { privateKey, kid, ...options }) {
  const { privateDirectory, id, chain } = options,
    dir = path.resolve(privateDirectory);
  need(
    /^[a-f0-9]{32}$/.test(id) &&
      [kid, chain].every((x) => /^[a-f0-9]{64}$/.test(x)),
  );
  const st = await fs.lstat(dir);
  need(
    st.isDirectory() &&
      st.uid === process.getuid() &&
      (st.mode & 0o077) === 0 &&
      (await fs.realpath(dir)) === dir,
  );
  const temp = await fs.mkdtemp(path.join(dir, '.stage-')),
    file = path.join(temp, 'ordered.jwel'),
    wrapped = [];
  const destKid = sha(
    createPublicKey(privateKey).export({ type: 'spki', format: 'der' }),
  );
  let fileBytes = 0;
  try {
    const out = await fs.open(file, 'wx', 0o600);
    try {
      for (const part of parts) {
        const m = /^stage-([a-f0-9]{32})-(0|[1-9]\d*)-([1-9]\d*)\.sealed$/.exec(
          path.basename(part),
        );
        need(
          m &&
            m[1] === id &&
            Number(m[2]) === wrapped.length &&
            Number(m[3]) > wrapped.length &&
            Number(m[3]) <= Math.min(32768, wrapped.length + 32),
        );
        const f = await fs.open(
          part,
          constants.O_RDONLY | constants.O_NOFOLLOW,
        );
        try {
          const a = await f.stat({ bigint: true });
          need(a.isFile() && a.size > 0 && a.size <= 24n * 1024n ** 2n);
          const b = Buffer.alloc(Number(a.size));
          let n = 0;
          while (n < b.length) {
            const r = await f.read(b, n, b.length - n, n);
            need(r.bytesRead);
            n += r.bytesRead;
          }
          const z = await f.stat({ bigint: true });
          need(
            z.size === a.size &&
              z.ctimeNs === a.ctimeNs &&
              z.mtimeNs === a.mtimeNs &&
              b.at(-1) === 10,
          );
          for (const line of b.toString('utf8').slice(0, -1).split('\n')) {
            const v = JSON.parse(line);
            need(
              v.ordinal === wrapped.length &&
                v.ordinal < Number(m[3]) &&
                typeof v.frame === 'string' &&
                v.frame.length <= 12 * 1024 ** 2 &&
                /^[\w.-]+$/.test(v.frame) &&
                sha(v.frame + '\n') === v.digest &&
                /^[\w-]{512}$/.test(v.wrapped),
            );
            fileBytes += v.frame.length + 1;
            need(fileBytes <= 512 * 1024 ** 2);
            await out.writeFile(v.frame + '\n');
            wrapped.push(v.wrapped);
          }
          need(wrapped.length === Number(m[3]));
        } finally {
          await f.close();
        }
      }
      await out.sync();
    } finally {
      await out.close();
    }
    const result = await receiveCheckedFrames(
      file,
      options,
      kid,
      384,
      (_, ordinal, hash) => {
        const label = Buffer.from(
          JSON.stringify([
            'stage-read/1',
            id,
            kid,
            chain,
            ordinal,
            hash,
            destKid,
          ]),
        );
        return privateDecrypt(
          { key: privateKey, oaepHash: 'sha256', oaepLabel: label },
          Buffer.from(wrapped[ordinal], 'base64url'),
        );
      },
    );
    need(result.receipt.cutCertified === false);
    return result;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const [
    privateDirectory,
    project,
    origin,
    program,
    destination,
    id,
    chain,
    kid,
    ...files
  ] = process.argv.slice(2);
  need(files.length);
  const raw = readFileSync(3);
  let privateKey;
  try {
    privateKey = createPrivateKey(raw);
  } finally {
    raw.fill(0);
  }
  const result = await receiveStaged(files, {
    privateDirectory,
    project,
    origin,
    program,
    destination,
    id,
    chain,
    kid,
    privateKey,
  });
  console.log(
    JSON.stringify({
      directory: result.directory,
      cipherSha256: result.receipt.captureFile.sha256,
      v2Sha256: result.receipt.fileSha256,
      cutCertified: false,
    }),
  );
}
