import { execFileSync } from 'node:child_process';

const loginPaths = Object.freeze([
  'app/login/login-client.tsx',
  'app/login/login.css',
  'app/login/page.tsx',
]);

function git(cwd, ...args) {
  // Use real commit objects, not replacement objects, and do not fetch missing objects.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', ...args], {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function commit(repo, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw Error('Expected a full commit SHA');
  if (git(repo, 'rev-parse', '--verify', sha + '^{commit}') !== sha) throw Error('Expected an exact commit');
  return sha;
}

function regularBlob(repo, revision, path) {
  const entry = git(repo, 'ls-tree', revision, '--', path);
  const match = /^(100644) blob ([0-9a-f]{40})\t(.+)$/.exec(entry);
  if (!match || match[3] !== path) throw Error('Not a regular non-executable login file: ' + path);
  return match[2];
}

// Offline evidence only. This cannot authenticate owner approval, inspect Sites
// access or a remote head, install a hook, write a receipt, push, or deploy.
export function checkFormalEntryProjection({ reviewedRepo, reviewedSha, nativeRepo, expectedParent, candidate }) {
  commit(reviewedRepo, reviewedSha);
  commit(nativeRepo, expectedParent);
  commit(nativeRepo, candidate);
  // Read the raw header: shallow boundaries and local history settings must
  // not conceal a second parent.
  const header = git(nativeRepo, 'cat-file', 'commit', candidate).split('\n\n', 1)[0];
  const parents = header.split('\n').filter(line => line.startsWith('parent '));
  if (parents.length !== 1 || parents[0] !== 'parent ' + expectedParent) {
    throw Error('Candidate must have the exact expected native parent');
  }
  const delta = git(nativeRepo, 'diff-tree', '--no-commit-id', '--no-renames', '-r', '--name-status', '-z', expectedParent, candidate)
    .replace(/\0$/, '').split('\0');
  const edits = [];
  for (let i = 0; i < delta.length; i += 2) {
    if (delta[i] !== 'M' || !loginPaths.includes(delta[i + 1])) throw Error('Unexpected native change');
    edits.push(delta[i + 1]);
  }
  if (edits.length !== loginPaths.length || new Set(edits).size !== loginPaths.length) {
    throw Error('Native change must contain exactly the three reviewed login files');
  }
  for (const path of loginPaths) {
    regularBlob(nativeRepo, expectedParent, path);
    if (regularBlob(nativeRepo, candidate, path) !== regularBlob(reviewedRepo, reviewedSha, path)) {
      throw Error('Candidate does not match reviewed content: ' + path);
    }
  }
  return { reviewedSha, expectedParent, candidate, tree: git(nativeRepo, 'rev-parse', candidate + '^{tree}'), paths: edits.sort() };
}
