import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFormalEntryProjection } from '../scripts/check-formal-entry-projection.mjs';

const paths = ['app/login/login-client.tsx', 'app/login/login.css', 'app/login/page.tsx'];
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'formal-entry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function repo(name) {
    const cwd = join(root, name);
    mkdirSync(join(cwd, 'app/login'), { recursive: true });
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'user.name', 'Fixture');
    git('config', 'core.fileMode', 'true');
    const put = (path, content) => writeFileSync(join(cwd, path), content);
    const commit = message => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
    for (const p of paths) put(p, 'old');
    put('unrelated.txt', name);
    const base = commit('Base');
    return { cwd, git, put, commit, base };
  }
  const review = repo('review');
  const site = repo('site');
  for (const p of paths) { review.put(p, 'approved ' + p); site.put(p, 'approved ' + p); }
  const reviewedSha = review.commit('Reviewed');
  return { site, check: (candidate, overrides = {}) => checkFormalEntryProjection({
    reviewedRepo: review.cwd, reviewedSha, nativeRepo: site.cwd, expectedParent: site.base, candidate, ...overrides,
  }) };
}

test('accepts exact reviewed login blobs over independent native parent', t => {
  const { site, check } = fixture(t);
  assert.deepEqual(check(site.commit('Candidate')).paths, paths);
});
test('rejects extra tracked changes, including hosting or bindings changes', t => {
  const { site, check } = fixture(t);
  mkdirSync(join(site.cwd, '.openai'));
  site.put('.openai/hosting.json', '{}');
  assert.throws(() => check(site.commit('Extra')), /Unexpected native change/);
});
test('rejects a modified login blob that was not reviewed', t => {
  const { site, check } = fixture(t);
  site.put(paths[0], 'different login content');
  assert.throws(() => check(site.commit('Different')), /does not match reviewed content/);
});
test('rejects a partial projection', t => {
  const { site, check } = fixture(t);
  site.put(paths[2], 'old');
  assert.throws(() => check(site.commit('Partial')), /exactly the three/);
});
test('rejects skipping the exact expected native parent', t => {
  const { site, check } = fixture(t);
  site.put('unrelated.txt', 'later');
  site.commit('Changed base');
  site.put(paths[2], 'again');
  assert.throws(() => check(site.commit('Wrong ancestor')), /exact expected native parent/);
});
test('rejects replacing a login file with executable mode', t => {
  const { site, check } = fixture(t);
  chmodSync(join(site.cwd, paths[0]), 0o755);
  assert.throws(() => check(site.commit('Executable')), /regular non-executable login file/);
});
test('rejects symbolic input refs in place of exact immutable commits', t => {
  const { site, check } = fixture(t);
  assert.throws(() => check(site.commit('Candidate'), { reviewedSha: 'HEAD' }), /full commit SHA/);
});
