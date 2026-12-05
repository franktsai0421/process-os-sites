import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {expectedProcessBundleGroups,historicalProcessBundleGroups} from './process-shell-bundle-oracle.mjs';
import {combineProcessScripts} from '../lib/process-scripts-build.mjs';
import {combineProcessStyles} from '../lib/process-styles-build.mjs';

const read = name => readFileSync(new URL('../public/process/' + name, import.meta.url), 'utf8');
const shell = read('index.html');
const moldExistingAssetBaselines = [
  ['shared-state.js','20261127-calibration'],
  ['tooling.js','20261118-standard-frequency1'],
  ['tooling.css','20261007-2'],
  ['delivery-navigation.js','20261127-canvas-recovery'],
  ['routine-iqc.js','20261130-start-lock']
];
const stageReviewPredecessors = {
  'app.js':'20261125-machine-reference2', 'master-admin-ui.js':'20261203-lines-only1',
  'master-data.js':'20261203-lines-first-use1', 'master-page-editor.js':'20261203-lines-first-use1',
  'data-safety.js':'20260907-2500', 'master-shared-client.js':'20261203-lines-only1', 'shared-draft-client.js':'20261202-fqc-receipt', 'shared-state.js':'20261201-test-mold', 'master-review.js':'20261203-lines-only1', 'master-page-approved-history.js':'20261110-account-pages1',
  'master-page-transfer.js':'20261110-account-pages1', 'ipqc-ab.js':'20261201-ab-save-frequency',
  'ipqc-c.js':'20261126-full-item-code1',
};
const beforeBackup = [
  ['bootstrap.js','20261120-routine-result-route1'],
  ['dual-system.js','20261110-feedback-shell1'],
  ['shared-state.js','20261203-lines-stage-review1'],
  ['master-data.js','20261204-sidebar-entry'],
  ['delivery-navigation.js','20261201-test-mold'],
  ['delivery-purpose.mjs','20261120-routine-result-route1']
].reduce((html,[file,previous])=>{
  const current=file+(file==='master-data.js'?'?v=20261205-backup-trace':'?v=20261204-site-backup');
  assert.equal(html.split(current).length,2,file);
  return html.replace(current,file+'?v='+previous);
},shell);
const beforeSidebar = [
  ['master-data.js','20261203-lines-stage-review1'],
  ['routine-fqc.js','20261202-fqc-entry'],
  ['routine-iqc.js','20261201-test-mold'],
].reduce((html,[name,prior])=>{
  const current=name+'?v=20261204-sidebar-entry';
  assert.equal(html.split(current).length,2,name);
  return html.replace(current,name+'?v='+prior);
},beforeBackup);
const beforeLinesLayout = [
  ['master-admin-ui.css','20261030-pr51-integrated1'],
  ['canvas-approved-history.js','20261110-account-pages1'],
  ['master-page-approved-history.js','20261203-lines-stage-review1'],
  ['master-page-editor.js','20261203-lines-stage-review1'],
].reduce((html,[asset,version])=>{
  const versionTag=['master-admin-ui.css','master-page-editor.js'].includes(asset)?'20261203-stage-fields1':'20261203-lines-layout1';
  const current=asset+'?v='+versionTag;
  assert.equal(html.split(current).length,2,asset);
  return html.replace(current,asset+'?v='+version);
},beforeSidebar);
const beforeStageReview = Object.entries(stageReviewPredecessors).reduce((value,[name,version]) =>
  value.replace(name+'?v=20261203-lines-stage-review1',name+'?v='+version),beforeLinesLayout);
const priorShell=beforeStageReview.replace('master-page-editor.js?v=20261203-lines-first-use1','master-page-editor.js?v=20261114-lines-flow-review1')
  .replace('master-review.js?v=20261203-lines-only1','master-review.js?v=20261110-account-pages1')
  .replace('master-data.js?v=20261203-lines-first-use1','master-data.js?v=20261114-lines-flow-review1')
  .replace('master-shared-client.js?v=20261203-lines-only1','master-shared-client.js?v=20261114-lines-flow-review1')
  .replace('master-admin-ui.js?v=20261203-lines-only1','master-admin-ui.js?v=20261105-abc-local-save1')
  .replace('fqc-master.js?v=20261202-fqc-entry','fqc-master.js?v=20261202-equipment-catalog')
  .replace('shared-draft-client.js?v=20261202-fqc-receipt','shared-draft-client.js?v=20261201-ab-module-validation')
  .replace('routine-fqc.js?v=20261202-fqc-entry','routine-fqc.js?v=20261130-item-period');
let noMoldShell=priorShell.replace(/^    .*mold-inspection\.(?:css|js)\?v=20261201-test-mold.*\n/gm,'');
for(const [asset,prior] of moldExistingAssetBaselines)noMoldShell=noMoldShell.replace(asset+'?v=20261201-test-mold',asset+'?v='+prior);
const dependencies = ['routine-reset.js', 'routine-fqc-page.js', 'routine-iqc.js', 'routine-fqc.js'];

void test('the routine reset control loads once before all three renderers on a cold boot', () => {
  const urls = Array.from(shell.matchAll(/<script data-process-src="([^"]+)"><\/script>/g), match => match[1]);
  const selected = urls.filter(url => dependencies.includes(url.split('?')[0]));
  assert.deepEqual(selected, ['routine-reset.js?v=20261130-reset-status', 'routine-fqc-page.js?v=20261130-item-period', 'routine-iqc.js?v=20261204-sidebar-entry', 'routine-fqc.js?v=20261204-sidebar-entry']);
  assert.deepEqual(Array.from(shell.matchAll(/href="(routine-fqc\.css\?v=[^"]+)"/g), m => m[1]),
    ['routine-fqc.css?v=20261124-vi-layout1']);
});

// Exercise the proposed added dependency independently of the historical oracle.
void test('both distributed bundles have exactly the proposed sources, bytes and completion receipts', () => {
  const {assets, html} = combineProcessScripts(combineProcessStyles(shell, read).html, read);
  const expected = historicalProcessBundleGroups.map(group => group.flatMap(name =>
    name === 'routine-fqc-page.js' ? ['routine-reset.js', name] : name === 'routine-iqc.js' ? ['piece-calibration.js','mold-inspection.js', name] : [name]));
  assert.equal(expected.flat().length, 62);
  assert.deepEqual(expected, expectedProcessBundleGroups);
  const verify = bundles => {
    assert.deepEqual(bundles.map(asset => asset.sources), expected);
    for (const [index, group] of expected.entries()) {
      const body = group.map(name => `;\n/* ${name} */\n${read(name)}\n`).join('\n');
      const id = createHash('sha256').update(body).digest('hex').slice(0,20);
      const asset = bundles[index];
      assert.equal(asset.id, id);
      assert.equal(asset.name, `shell-scripts.${id}.js`);
      assert.ok(html.includes(asset.name));
      assert.equal(asset.source, body + `\n;(window.ProcessRuntimeBundles ||= Object.create(null))["${id}"] = true;\n`);
    }
  };
  verify(assets);
  const index = expected.findIndex(group => group.includes('routine-reset.js'));
  const at = expected[index].indexOf('routine-reset.js');
  for (const mutate of [
    asset => asset.sources.splice(at,1),
    asset => asset.sources.splice(at,0,'routine-reset.js'),
    asset => asset.sources.splice(at,2,'routine-fqc-page.js','routine-reset.js'),
    asset => { asset.source += ' '; },
    asset => { asset.source = asset.source.slice(0,asset.source.lastIndexOf('\n;(window.ProcessRuntimeBundles')); },
  ]) {
    const altered=structuredClone(assets);
    mutate(altered[index]);
    assert.throws(() => verify(altered), {code:'ERR_ASSERTION'});
  }
});

// Compare the exact Git bytes; checkout line-ending conversion is irrelevant.
void test('the mold shell touches only its two new and five reviewed existing asset tags', () => {
  const path = 'public/process/index.html';
  const base = '0149cf21fd2e46e83f8eab99a8426bc8c9df6b47';
  const show = rev => execFileSync('git',['show',rev+':'+path]);
  const script = url => '    <script data-process-src="'+url+'"></script>';
  const moldBaseline='5e61948f1592eb1472c0a324d384550c18e3e1c5';
  if(spawnSync('git',['cat-file','-e',moldBaseline+':'+path]).status===0){
    // Undo only the two approved catalog cache bumps before comparing the frozen shell.
    let frozenShell = noMoldShell;
    for (const [asset, prior] of [
      ['fqc-master.js', '20261127-fqc-code-owner1'],
      ['iqc-master.js', '20261127-calibration'],
    ]) {
      const current = script(asset + '?v=20261202-equipment-catalog');
      assert.equal(frozenShell.split(current).length, 2, asset);
      frozenShell = frozenShell.replace(current, script(asset + '?v=' + prior));
    }
    assert.equal(frozenShell.replace(/\r\n/g,'\n'),show(moldBaseline).toString('utf8').replace(/\r\n/g,'\n'),
      'no other script or style asset is retagged');
    for(const asset of ['mold-inspection.js','mold-inspection.css',...moldExistingAssetBaselines.map(([name])=>name)]){
      assert.equal(beforeStageReview.split(asset+'?v=20261201-test-mold').length,2,asset);
    }
    assert.ok(shell.includes(script('mold-inspection.js?v=20261201-test-mold')+'\n'+script('routine-iqc.js?v=20261204-sidebar-entry')));
    return;
  }
  let expected = show(base).toString('utf8');
  for (const [from,to] of [
    ['routine-fqc.css?v=20261120-fqc-period-history1','routine-fqc.css?v=20261121-readiness1'],
    [script('routine-fqc-page.js?v=20261112-quality-main-joint1'),script('routine-reset.js?v=2')+'\n'+script('routine-fqc-page.js?v=20261121-reset1')],
    [script('routine-iqc.js?v=20261120-routine-refresh1'),script('routine-iqc.js?v=20261121-reset1')],
    [script('routine-fqc.js?v=20261120-fqc-period-history1'),script('routine-fqc.js?v=20261121-readiness1')],
  ]) {
    assert.equal(expected.split(from).length,2,from);
    expected=expected.replace(from,to);
  }
  const merged = 'c80b3fa748143613ad218a2db814704966f0a5ba';
  execFileSync('git',['merge-base','--is-ancestor',merged,'HEAD']);
  assert.deepEqual(show(merged),Buffer.from(expected));
  for (const [file,old] of [['routine-fqc.js','20261121-readiness1'],['routine-iqc.js','20261121-reset1']]) {
    const from=script(file+'?v='+old);
    assert.equal(expected.split(from).length,2,from);
    expected=expected.replace(from,script(file+'?v=20261122-plan-intent1'));
  }
  assert.deepEqual(show('d7288eb0ccc54df4817f50de36e6900cd6615678'),Buffer.from(expected));
  expected=expected.replace(script('app.js?v=20261114-lines-flow-review1'),script('app.js?v=20261125-process-master-draft'));
  expected=expected.replace('routine-reset.js?v=2','routine-reset.js?v=20261123-scoped-reset1').replace('routine-iqc.js?v=20261122-plan-intent1','routine-iqc.js?v=20261123-scoped-reset1').replace('routine-fqc.js?v=20261122-plan-intent1','routine-fqc.js?v=20261123-scoped-reset1');
  expected=expected.replaceAll('20261123-scoped-reset1','20261123-admin-reset1').replace('routine-fqc-page.js?v=20261121-reset1','routine-fqc-page.js?v=20261123-admin-reset1');
  expected=expected.replace('routine-fqc-page.js?v=20261123-admin-reset1','routine-fqc-page.js?v=20261130-item-period').replace('routine-page-approved-history.js?v=20261112-quality-main-joint1','routine-page-approved-history.js?v=20261124-receipt-display1');
  expected=expected.replace('routine-reset.js?v=20261123-admin-reset1','routine-reset.js?v=20261130-reconfirm');
  expected=expected.replace('routine-iqc.js?v=20261123-admin-reset1','routine-iqc.js?v=20261126-full-item-code1');
  expected=expected.replace('routine-fqc.js?v=20261123-admin-reset1','routine-fqc.js?v=20261130-item-period');
  expected=expected.replace('routine-fqc.css?v=20261121-readiness1','routine-fqc.css?v=20261124-vi-layout1');
  expected=expected.replace('routine-iqc.css?v=20261119-integration1','routine-iqc.css?v=20261124-vi-layout1');
  expected=expected.replace(script('process-equipment.js?v=20261105-process-local-save1'),script('process-equipment.js?v=20261125-reference-retry1'));
  expected=expected.replace('process-equipment.js?v=20261125-reference-retry1','process-equipment.js?v=20261125-usage-index1');
  expected=expected.replace('process-equipment.css?v=20261029-flow1','process-equipment.css?v=20261125-usage-index1');
  expected=expected.replace(script('canvas-local.js?v=20261110-process-integration2'),script('canvas-local.js?v=20261125-canvas-photos'));
  expected=expected.replace(script('app.js?v=20261125-process-master-draft'),script('app.js?v=20261125-machine-reference2'));
  expected=expected.replace(script('process-equipment.js?v=20261125-usage-index1'),script('process-equipment.js?v=20261126-draft-equipment'));
  expected=expected.replace(script('flow-zoom.js?v=20261002-v3'),script('flow-zoom.js?v=20261125-machine-reference2'));
  expected=expected.replace(script('process-editor.js?v=20261114-ipqc-link1'),script('process-editor.js?v=20261125-machine-reference2'));
  expected=expected.replace(script('routine-equipment.js?v=20261118-standard-frequency1'),script('routine-equipment.js?v=20261126-mobile-apply'));
  expected=expected.replace('routine-equipment.css?v=20260925-hierarchy','routine-equipment.css?v=20261126-mobile-apply');
  for (const [asset,previous] of [
    ['fqc-master.js','20261119-routine-repair1'],
    ['iqc-master.js','20261119-review1'],
    ['ipqc-ab.js','20261116-quality-office1'],
    ['ipqc-c.js','20261116-quality-office1'],
    ['shared-draft-client.js','20261118-standard-frequency1'],
  ]) expected=expected.replace(script(asset+'?v='+previous),script(asset+'?v=20261126-full-item-code1'));
  for (const asset of ['fqc-master.js','shared-draft-client.js']) expected=expected.replace(script(asset+'?v=20261126-full-item-code1'),script(asset+'?v=20261127-fqc-code-owner1'));
  expected=expected.replace('fqc-master.css?v=20261119-routine-repair1','fqc-master.css?v=20261126-full-item-code1');
  for(const [file,prior] of [['process-authoring-v3.js','20261115-canvas-inspection1'],['canvas-recovery-store.js','20261110-process-integration2'],['canvas-local.js','20261125-canvas-photos'],['delivery-navigation.js','20261119-routine-entry']]){
    const from=script(file+'?v='+prior);assert.equal(expected.split(from).length,2,from);
    expected=expected.replace(from,script(file+'?v=20261127-canvas-recovery'));
  }
  expected=expected.replace(script('ipqc-ab.js?v=20261126-full-item-code1'),script('ipqc-ab.js?v=20261127-ipqc-ab-group-route1'));
  expected=expected.replace('iqc-master.js?v=20261126-full-item-code1','iqc-master.js?v=20261127-calibration');
  expected=expected.replace('routine-iqc.js?v=20261126-full-item-code1','routine-iqc.js?v=20261127-calibration');
  expected=expected.replace('shared-state.js?v=20261106-access-offline1','shared-state.js?v=20261127-calibration');
  expected=expected.replace('routine-equipment.js?v=20261126-mobile-apply','routine-equipment.js?v=20261127-calibration');
  const iqc=script('routine-iqc.js?v=20261127-calibration');
  expected=expected.replace(iqc, ['    <link rel="stylesheet" href="piece-calibration.css?v=20261127" />',script('piece-calibration.js?v=20261127'),iqc].join('\n'));
  for (const [file, previous] of [
    ['shared-draft-client.js', '20261127-fqc-code-owner1'],
    ['routine-equipment.js', '20261127-calibration'],
  ]) {
    const from = script(file + '?v=' + previous);
    assert.equal(expected.split(from).length, 2, from);
    expected = expected.replace(from, script(file + '?v=20261128-transfer-cost'));
  }
  for (const previous of ['routine-equipment.js?v=20261128-transfer-cost', 'routine-equipment.css?v=20261126-mobile-apply']) {
    assert.equal(expected.split(previous).length, 2, previous);
    expected = expected.replace(previous, previous.split('?')[0] + '?v=20261128-transfer-dialog');
  }
  const transferTag = script('routine-equipment.js?v=20261128-transfer-dialog');
  assert.equal(expected.split(transferTag).length, 2);
  expected = expected.replace(transferTag, script('routine-equipment.js?v=20261128-calibration-transfer-dialog'));
  expected=expected.replace('routine-reset.js?v=20261130-reconfirm','routine-reset.js?v=20261130-reset-status').replace('routine-iqc.js?v=20261127-calibration','routine-iqc.js?v=20261130-start-lock');
  expected=expected.replace(script('piece-calibration.js?v=20261127'),script('piece-calibration.js?v=20261130-calibration-list'));
  expected=expected.replace('piece-calibration.js?v=20261130-calibration-list','piece-calibration.js?v=20261130-report-evidence');
  expected=expected.replace('piece-calibration.css?v=20261127','piece-calibration.css?v=20261130-report-evidence');
  expected=expected.replace('routine-equipment.js?v=20261128-calibration-transfer-dialog','routine-equipment.js?v=20261130-fixture-removal');
  expected=expected.replace('routine-equipment.css?v=20261128-transfer-dialog','routine-equipment.css?v=20261130-report-evidence');
  for (const [name, previous] of [
    ['shared-draft-client.js', '20261128-transfer-cost'],
    ['routine-equipment.js', '20261130-fixture-removal'],
  ]) {
    const from = script(name + '?v=' + previous);
    assert.equal(expected.split(from).length, 2, from);
    expected = expected.replace(from, script(name + '?v=20261201-equipment-review'));
  }
  expected=expected.replace(script('ipqc-ab.js?v=20261127-ipqc-ab-group-route1'),script('ipqc-ab.js?v=20261201-ab-module-validation'));
  expected=expected.replace(script('ipqc-ab.js?v=20261201-ab-module-validation'),script('ipqc-ab.js?v=20261201-ab-save-frequency'));
  expected=expected.replace(script('shared-draft-client.js?v=20261201-equipment-review'),script('shared-draft-client.js?v=20261201-ab-module-validation'));
  assert.equal(noMoldShell.replace(/\r\n/g,'\n'),expected.replace(/\r\n/g,'\n'));
});

void test('both account cache tags retain their main versions and order', () => {
  const tags = Array.from(shell.matchAll(/<script data-process-src="([^"]+)"><\/script>/g), m => m[1]);
  assert.deepEqual(tags.filter(url => /^(account-write-receipt|user-access)\.js(?:\?|$)/.test(url)),
    ['account-write-receipt.js?v=20261115-account-outcome1', 'user-access.js?v=20261115-account-outcome1']);
});
