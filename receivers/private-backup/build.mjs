// Run in the reviewed repository. Output is suitable ONLY for the distinct
// private receiver checkout. Never overlay these files on the TEST application.
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
const [project, output] = process.argv.slice(2);
if (
  !/^appgprj_[a-zA-Z0-9_]+$/.test(project) ||
  project === 'appgprj_6ad9abaff47c8191846eb9821034696b' ||
  !path.isAbsolute(output)
)
  throw Error('SEPARATE_RECEIVER_REQUIRED');
await fs.mkdir(output, { recursive: false, mode: 0o700 });
const manifest = { project_id: project, d1: 'DB', r2: 'BUCKET' };
for (const dir of ['.openai', 'dist/.openai']) {
  await fs.mkdir(path.join(output, dir), { recursive: true });
  await fs.writeFile(
    path.join(output, dir, 'hosting.json'),
    JSON.stringify(manifest) + '\n',
  );
}
await fs.copyFile(
  'receivers/private-backup/schema.cjs',
  path.join(output, 'schema.cjs'),
);
await fs.cp('receivers/private-backup/drizzle', path.join(output, 'drizzle'), {
  recursive: true,
});
await fs.cp(
  'receivers/private-backup/drizzle',
  path.join(output, 'dist/.openai/drizzle'),
  { recursive: true },
);
await build({
  entryPoints: ['receivers/private-backup/receiver.mjs'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: path.join(output, 'dist/server/index.js'),
});
