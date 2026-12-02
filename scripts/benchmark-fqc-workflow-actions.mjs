import { setup } from '../tests/fqc-unknown-browser-fixture.mjs';
import assert from 'node:assert/strict';
async function prepare(f) {
  await f.mutate((values) => {
    const q = JSON.parse(values.qualityMasterControl),
      snapshot = q.libraries.fqc.versions[0].snapshot;
    snapshot.items = Array.from({ length: 96 }, (_, i) => ({
      ...snapshot.items[0],
      id: i ? 'item' + i : 'item',
      checkNo: 'SYN-FQC-L1-' + String(i + 1).padStart(3, '0'),
      description: 'Synthetic ' + i + ' ' + 'x'.repeat(800),
    }));
    values.qualityMasterControl = JSON.stringify(q);
    for (let j = 0; j < 8; j++)
      values['syntheticUnrelated' + j] = JSON.stringify({
        note: 'synthetic' + j,
      });
  });
  f.hooks.get = () => new Promise((resolve) => setTimeout(resolve, 12));
}
for (let i = 0; i < Number(process.env.ROUNDS || 3); i++) {
  const s = await setup(1280, 'zh', { prepare, autoBegin: false });
  try {
    await s.page.locator('#fqc-begin:not(:disabled)').waitFor();
    let idx = s.f.requests.length;
    const tally = (name, ms) => {
      const rows = s.f.requests.slice(idx);
      idx = s.f.requests.length;
      console.log(
        JSON.stringify({
          i,
          name,
          ms: Math.round(ms),
          rows: rows.map((r) => [
            r.method,
            r.url,
            r.status,
            Buffer.byteLength(JSON.stringify(r.result)),
          ]),
        }),
      );
    };
    const beginStart = performance.now();
    await s.page.locator('#fqc-begin').click();
    await s.page.locator('#fqc-save:not(:disabled)').waitFor();
    await s.settled();
    tally('begin', performance.now() - beginStart);
    await s.page.locator('[data-edit-error="error"]').click();
    await s.page
      .locator('.fqc-modal-form [name="name"]')
      .fill('Measured draft');
    await s.page.locator('.fqc-modal-form [type="submit"]').click();
    await s.page.waitForFunction(
      () => !document.querySelector('.fqc-modal-form'),
    );
    for (const name of ['save', 'same']) {
      let t = performance.now();
      await s.page.locator('#fqc-save').click();
      await s.settled();
      tally(name, performance.now() - t);
      const saved = (await s.f.state()).workflow.saved;
      assert.equal(saved.actor.id, 'editor');
      assert.equal(saved.content.errors[0].name, 'Measured draft');
    }
    const reload = performance.now();
    await s.page.reload();
    await s.boot();
    await s.page.locator('#fqc-submit').waitFor();
    tally('reload', performance.now() - reload);
    s.page.removeAllListeners('dialog');
    s.page.on('dialog', (d) => d.accept());
    let t = performance.now();
    await s.page.locator('#fqc-submit').click();
    await s.page.locator('dialog.vd-confirm textarea').fill('Synthetic review');
    tally('open', performance.now() - t);
    t = performance.now();
    await s.page.locator('dialog.vd-confirm [type="submit"]').click();
    await s.settled();
    tally('confirm', performance.now() - t);
    const flow = (await s.f.state()).workflow;
    assert.deepEqual(s.errors, []);
    assert(flow.pendingId);
    assert.equal(
      flow.cases.find((c) => c.id === flow.pendingId).actor.id,
      'editor',
    );
  } finally {
    await s.close();
  }
}
