// Run against a local build with the synthetic, nonpersistent D1/R2 fixture.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createPhotoEntryFixture } from '../tests/photo-entry-cloud-fixture.mjs';

const delay = Number(process.env.FQC_DELAY || 0);
const rounds = Number(process.env.ROUNDS || 3);
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
});
const ready = (page) =>
  page.waitForFunction(
    () =>
      document.documentElement.dataset.processNavigationStatus === 'ready' &&
      !document.querySelector('#process-boot'),
  );
const targets = [
  {
    name: 'routine',
    view: 'quality-inspections',
    first: '.rf-hero',
    list: '.rf-tabs [data-tab="jobs"]',
  },
  {
    name: 'standard',
    view: 'data',
    first: '#fqc-page .fqc-source-version-note',
    list: '#fqc-search',
  },
];
async function login(page, fixture) {
  await page.goto(
    fixture.url.origin + '/login?system=quality&view=quality-dashboard',
  );
  await page.locator('#id').fill('frank');
  await page.locator('#password').fill(fixture.password);
  await page.locator('.site-entry-submit').click();
  await page.locator('#main-nav').waitFor();
  if (!(await page.locator('[data-dual-view="quality-inspections"]').count())) {
    await page.locator('.system-switcher').click();
    await page.locator('[data-dual-view="quality-inspections"]').waitFor();
  }
  await ready(page);
}
async function visit(page, target) {
  await page.evaluate(({ view, first, list }) => {
    window.fqcEntry = {};
    document.addEventListener(
      'click',
      function start(event) {
        if (!event.target.closest('[data-dual-view="' + view + '"]')) return;
        document.removeEventListener('click', start, true);
        const sample = window.fqcEntry;
        sample.start = performance.now();
        function frame() {
          const elapsed = Math.round(performance.now() - sample.start);
          if (document.querySelector(first)?.checkVisibility())
            sample.first ??= elapsed;
          if (
            document
              .querySelector(list + ':not(:disabled)')
              ?.checkVisibility() &&
            document.documentElement.dataset.processNavigationStatus === 'ready'
          ) {
            sample.use = elapsed;
            return;
          }
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      },
      true,
    );
  }, target);
  await page.locator('[data-dual-view="' + target.view + '"]').click();
  if (target.name === 'standard') {
    const tab = page.locator('[data-quality-tab="quality-fqc"]');
    await tab.waitFor();
    await ready(page);
    await tab.click();
  }
  await page.waitForFunction(() => window.fqcEntry.use !== undefined);
  return page.evaluate(() => {
    const { start, first, use } = window.fqcEntry;
    const api = performance
      .getEntriesByType('resource')
      .filter(
        (e) =>
          e.startTime >= start && new URL(e.name).pathname.startsWith('/api/'),
      )
      .map((e) => ({
        route: new URL(e.name).pathname + new URL(e.name).search,
        start: Math.round(e.startTime - start),
        duration: Math.round(e.duration),
        decodedBytes: e.decodedBodySize,
      }));
    return { first, use, api };
  });
}
async function routineActions(p, f, round) {
  const root = p.locator('#routine-fqc-root');
  await root.locator('.rf-tabs [data-tab=reports]').click();
  await root.locator('[data-document-kind=report]').click();
  const field = root.locator('[data-field=notes]'),
    btn = (act) => root.locator('[data-action="' + act + '"]').first();
  const requests = [];
  p.on('response', (r) => {
    if (new URL(r.url()).pathname === '/api/routine-fqc')
      requests.push([r.request().method(), r.status()]);
  });
  await field.fill('Synthetic measured notes');
  async function measure(name, action, check) {
    const start = performance.now();
    requests.length = 0;
    await action();
    await check();
    assert.deepEqual(
      requests,
      name === 'submit-dialog'
        ? []
        : name === 'confirm'
          ? [
              ['POST', 200],
              ['GET', 200],
            ]
          : [
              ['GET', 200],
              ['POST', 200],
              ['GET', 200],
            ],
    );
    console.log(
      JSON.stringify({
        round,
        name,
        ms: Math.round(performance.now() - start),
        requests: [...requests],
      }),
    );
  }
  const saved = () =>
    p.waitForFunction(
      () =>
        document.querySelector('[data-action=save]')?.disabled === false &&
        document
          .querySelector('[data-vd-saver]')
          ?.textContent.includes('Synthetic'),
    );
  for (const name of ['changed', 'unchanged']) {
    await measure(name, () => btn('save').click(), saved);
    const flow = JSON.parse(
      (await f.readValues()).routineFqcControl,
    ).documents.find((d) => d.id === 'photo-report').flow;
    assert.equal(flow.saved.content.notes, 'Synthetic measured notes');
    assert.equal(flow.saved.actor.id, 'frank');
  }
  await p.reload();
  await ready(p);
  await root.locator('.rf-tabs [data-tab=reports]').click();
  await root.locator('[data-document-kind=report]').click();
  assert.equal(await field.inputValue(), 'Synthetic measured notes');
  await measure(
    'submit-dialog',
    () => btn('submit').click(),
    () => p.locator('dialog.rf-modal[open]').waitFor(),
  );
  assert(
    (await p.locator('dialog.rf-modal').innerText()).includes('Synthetic'),
  );
  await measure(
    'confirm',
    () => p.locator('dialog.rf-modal [type=submit]').click(),
    () =>
      p.waitForFunction(
        () =>
          document.querySelector('[data-action=withdraw]')?.disabled === false,
      ),
  );
  const flow = JSON.parse(
    (await f.readValues()).routineFqcControl,
  ).documents.find((d) => d.id === 'photo-report').flow;
  assert(flow.pendingId);
  assert.equal(
    flow.cases.find((r) => r.id === flow.pendingId).actor.id,
    'frank',
  );
}
try {
  for (let round = 0; round < rounds; round++) {
    const fixture = await createPhotoEntryFixture();
    try {
      for (const target of targets) {
        const context = await browser.newContext({
          viewport: { width: 1365, height: 900 },
          serviceWorkers: 'block',
        });
        try {
          await context.route('**/*', async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== fixture.url.origin) return route.abort();
            if (delay && url.pathname.startsWith('/api/'))
              await new Promise((resolve) => setTimeout(resolve, delay));
            return route.continue();
          });
          const page = await context.newPage();
          await login(page, fixture);
          for (const entry of ['first', 'return']) {
            const result = await visit(page, target);
            assert(result.first >= 0 && result.use >= result.first);
            console.log(
              JSON.stringify({ round, target: target.name, entry, ...result }),
            );
            if (
              process.argv.includes('--routine-actions') &&
              target.name === 'routine' &&
              entry === 'return'
            )
              await routineActions(page, fixture, round);
            await page.locator('[data-dual-view="quality-dashboard"]').click();
            await page.waitForFunction(
              () =>
                window.ProcessSync?.destination?.view === 'quality-dashboard',
            );
            await ready(page);
          }
        } finally {
          await context.close();
        }
      }
    } finally {
      await fixture.close();
    }
  }
} finally {
  await browser.close();
}
