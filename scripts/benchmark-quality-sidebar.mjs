import assert from 'node:assert/strict';
// All data and HTTP calls belong to the local Miniflare fixture.
export function populateSidebar(values) {
  const templates = JSON.parse(values.processMasterData);
  const [stage, rows] = Object.entries(templates).find(
    ([, rows]) => rows.length,
  );
  templates[stage] = Array.from({ length: 48 }, (_, i) => ({
    ...rows[0],
    id: 'fixture-template-' + i,
    name: 'Synthetic instruction ' + i,
  }));
  values.processMasterData = JSON.stringify(templates);
  const bom = JSON.parse(values.bomMasterControl),
    flow = bom.workflow;
  const stamp = {
    actor: { id: 'writer', name: 'Synthetic writer' },
    at: '2026-11-01T00:00:00Z',
  };
  const content = structuredClone(flow.working);
  content.bom.PAB[1].itemName = 'Synthetic changed part';
  const saved = {
    ...stamp,
    id: 'sidebar-save',
    revision: 1,
    content,
    contributors: {},
  };
  const item = {
    ...stamp,
    id: 'sidebar-case',
    reason: 'Synthetic review',
    savedId: saved.id,
    baseId: flow.active.id,
    before: flow.working,
    content,
    status: 'pending',
  };
  Object.assign(flow, {
    revision: 2,
    working: content,
    saved,
    saves: [saved],
    pendingId: item.id,
    cases: [item],
  });
  bom.versions.push({
    ...bom.versions[0],
    id: item.id,
    status: 'pending',
    number: 2,
    snapshot: content,
  });
  values.bomMasterControl = JSON.stringify(bom);
}

export async function runSidebar({ browser, fixture, cookie }) {
  const { createServer } = await import('node:http');
  const { once } = await import('node:events');
  const server = createServer(async (req, res) => {
    try {
      // Local worker only. Synthetic TEST origin exercises the feature gate.
      const url = new URL(
        req.url,
        'https://process-os-test.franktsai0421.chatgpt.site',
      );
      if (req.method !== 'GET') throw Error('unexpected method ' + req.method);
      const upstream = await fixture.mf.dispatchFetch(url.href, {
        headers: { ...req.headers, host: url.host },
        redirect: 'manual',
      });
      res.writeHead(
        upstream.status,
        Object.fromEntries(
          [...upstream.headers].filter(
            ([k]) =>
              ![
                'content-encoding',
                'content-length',
                'transfer-encoding',
              ].includes(k),
          ),
        ),
      );
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (e) {
      res.writeHead(500);
      res.end();
      console.error(e.message);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (let i = 0; i < Number(process.env.NAV_ROUNDS || 5); i++) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
        serviceWorkers: 'block',
      });
      await ctx.addCookies([
        { name: 'process_demo', value: cookie, url: origin },
      ]);
      await ctx.addInitScript(() =>
        localStorage.setItem('processUILanguage', 'zh'),
      );
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (request.method() !== 'GET') errors.push(request.method());
      });
      await page.goto(
        origin + '/process/?system=quality&view=quality-dashboard',
      );
      const ready = () =>
        page.waitForFunction(
          () =>
            document.documentElement.dataset.processNavigationStatus ===
              'ready' && !document.querySelector('#process-boot'),
        );
      await ready();
      const revision = async () =>
        (
          await fixture.db
            .prepare('SELECT revision FROM shared_state WHERE id=1')
            .first()
        ).revision;
      const initialRevision = await revision();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 80,
        downloadThroughput: 5000000 / 8,
        uploadThroughput: 1000000 / 8,
      });
      for (const phase of ['first', 'repeat']) {
        for (const [dest, sel, content] of [
          [
            'quality-inspections',
            '[data-dual-view=quality-inspections]',
            '.rf-source-picker tbody tr:first-child strong',
          ],
          [
            'approval',
            '[data-dual-view=approval]',
            '#approval-panel-master [data-master-review="BOM:sidebar-case"]',
          ],
          ['dashboard', '.system-switcher', '.line-list .line-row'],
          ['quality-dashboard', '.system-switcher', '.quality-overview'],
        ]) {
          await page.locator('#menu-toggle').tap();
          await page.waitForTimeout(300);
          await page.evaluate((sel) => {
            performance.clearResourceTimings();
            window.__click = null;
            document
              .querySelector(sel)
              .addEventListener(
                'click',
                () => (window.__click = performance.now()),
                { capture: true, once: true },
              );
          }, sel);
          await page.locator(sel).tap();
          const result = await page.evaluate(
            async ({ dest, content }) => {
              const start = window.__click;
              if (start === null) throw Error('missing click');
              while (performance.now() - start < 12000) {
                await new Promise(requestAnimationFrame);
                const el = document.querySelector(content);
                if (
                  document.documentElement.dataset.processNavigationStatus ===
                    'ready' &&
                  window.ProcessDeliveryNavigation.current().view === dest &&
                  el?.getClientRects().length &&
                  (dest !== 'quality-inspections' ||
                    (document.querySelectorAll('.rf-source-picker tbody tr')
                      .length === 40 &&
                      document.querySelector('.rf-tabs button:enabled')))
                ) {
                  return {
                    ms: Math.round(performance.now() - start),
                    visible: el.textContent.trim().slice(0, 90),
                  };
                }
              }
              throw Error(
                dest +
                  ' timeout ' +
                  document.querySelector('#view-root').innerText.slice(0, 400),
              );
            },
            { dest, content },
          );
          await page.waitForTimeout(800);
          const calls = await page.evaluate(() =>
            performance
              .getEntriesByType('resource')
              .filter(
                (r) =>
                  r.startTime >= window.__click &&
                  new URL(r.name).pathname.startsWith('/api/'),
              )
              .map((r) => [
                new URL(r.name).pathname + new URL(r.name).search,
                r.decodedBodySize,
                Math.round(r.startTime - window.__click),
                Math.round(r.responseEnd - window.__click),
                r.responseStatus,
              ]),
          );
          assert.ok(calls.every((call) => call[4] === 200));
          if (dest === 'approval')
            assert.equal(
              await page
                .locator('#approval-tab-master')
                .getAttribute('aria-selected'),
              'true',
            );
          if (dest !== 'quality-dashboard')
            console.log(JSON.stringify({ i, phase, dest, ...result, calls }));
        }
      }
      assert.deepEqual(errors, []);
      assert.equal(await revision(), initialRevision);
      await ctx.close();
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
