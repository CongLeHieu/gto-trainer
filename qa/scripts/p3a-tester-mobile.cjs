// P3-1a tester: preflop Study at 390px (overflow, tap detail, screenshots) and every other tab after visiting it.
// Usage: node qa/scripts/p3a-tester-mobile.cjs [baseUrl]  (screenshots → qa/reports/P3-1a/)
const path = require('path');
const { chromium } = require('playwright');
const L = require('./p3a-tester-lib.cjs');
const { rec, info } = L;
const OUT = path.join(__dirname, '..', 'reports', 'P3-1a');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => L.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') L.errors.push('console: ' + m.text()); });
  await page.goto(L.BASE);
  await L.gotoPreflop(page);
  await L.idle(page);
  const overflow = async () => page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('.pfs-spot *, .pfs-results *, .pfs-why *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && (r.right > W + 1) && !e.closest('.scroll-x');
    }).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} right=${Math.round(e.getBoundingClientRect().right)}`);
    return { W, sw: document.documentElement.scrollWidth, wide: wide.slice(0, 8) };
  });
  let o = await overflow();
  rec('390px RFI: no horizontal page overflow', o.sw <= o.W && o.wide.length === 0, JSON.stringify(o));
  const cell = await page.locator('.pf-grid .pf-cell').first().boundingBox();
  const grid = await page.locator('.pf-grid').boundingBox();
  info('390px grid / cell', `grid ${Math.round(grid.width)}x${Math.round(grid.height)} cell ${cell.width.toFixed(1)}x${cell.height.toFixed(1)}`);
  rec('390px: grid fits the viewport', grid.x >= 0 && grid.x + grid.width <= 390);
  const fs = await page.locator('.pf-grid .pf-hand').first().evaluate((e) => getComputedStyle(e).fontSize);
  info('cell label font-size', fs);
  await page.locator('.pf-grid .pf-cell').nth(13 * 4 + 9).tap(); // row 4 col 9
  const det = await L.text(page, '.pf-detail');
  rec('tap a cell shows the detail', /combo/.test(det), det.slice(0, 80));
  await page.screenshot({ path: path.join(OUT, 'tester-mobile-rfi.png'), fullPage: true });
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await L.idle(page);
  await page.locator('.pf-grid .pf-cell').first().tap();
  o = await overflow();
  rec('390px BB vs BTN (4 actions): no horizontal page overflow', o.sw <= o.W && o.wide.length === 0, JSON.stringify(o));
  const tbl = await page.locator('.pf-detail table').boundingBox();
  info('detail table width', `${Math.round(tbl.width)}`);
  await L.quick(page, 15); await L.idle(page);
  o = await overflow();
  rec('390px 15bb with push/fold note: no overflow', o.sw <= o.W && o.wide.length === 0, JSON.stringify(o));
  // Fixer P3-1a R-7 / T-5: facing a min-raise has no push/fold counterpart, so no link there.
  rec('390px 15bb facing a raise: no push/fold link', (await page.getByRole('button', { name: 'Mở Study push/fold 15bb' }).count()) === 0);
  await page.locator('.pf-grid .pf-cell').first().tap();
  // Fixer P3-1a T-6: the "★ tốt nhất" column is not clipped by the scroll box at 390px.
  const clip = await page.evaluate(() => {
    const box = document.querySelector('.pf-detail .scroll-x').getBoundingClientRect();
    const t = document.querySelector('.pf-detail table').getBoundingClientRect();
    return { box: Math.round(box.right), table: Math.round(t.right) };
  });
  rec('390px detail table fits (★ tốt nhất not clipped)', clip.table <= clip.box + 1, JSON.stringify(clip));
  const tapTargets = await page.locator('[aria-label="Stack nhanh"] button').evaluateAll((b) => b.map((x) => Math.round(x.getBoundingClientRect().height)));
  info('quick stack buttons heights', tapTargets.join(','));
  await page.screenshot({ path: path.join(OUT, 'tester-mobile-bb15.png'), fullPage: true });
  // Other tabs at 390 px
  for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold', 'ICM', 'Study']) {
    await page.locator('nav button', { hasText: t }).first().click();
    await page.waitForTimeout(800);
    const sw = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    info(`390px tab ${t}`, `scrollWidth ${sw[0]} / ${sw[1]}`);
  }
  rec('Study tab returns to the preflop view with the last spot', /BB vs BTN open 2bb — 15bb/.test(await L.title(page)), await L.title(page));
  await ctx.close();

  // Desktop: other tabs still work after the preflop view ran a solve
  const { page: p2 } = await (async () => { const pg = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    pg.on('pageerror', (e) => L.errors.push('pageerror: ' + e.message)); pg.on('console', (m) => { if (m.type() === 'error') L.errors.push('console: ' + m.text()); });
    await pg.goto(L.BASE); return { page: pg }; })();
  await L.gotoPreflop(p2); await L.idle(p2);
  await p2.locator('nav button', { hasText: 'Equity' }).first().click();
  await p2.getByRole('button', { name: /Tính|Chạy/ }).first().click().catch(() => {});
  await p2.waitForTimeout(3000);
  info('Equity after preflop', (await p2.locator('main').textContent()).replace(/\s+/g, ' ').slice(0, 200));
  await p2.locator('nav button', { hasText: 'Push/Fold' }).first().click();
  await p2.waitForTimeout(1500);
  await p2.locator('nav button', { hasText: 'ICM' }).first().click();
  await p2.waitForTimeout(1000);
  await p2.locator('nav button', { hasText: 'Study' }).first().click();
  await p2.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
  await p2.waitForSelector('h3.st-title', { timeout: 60000 });
  rec('push/fold Study still renders after the preflop view', /shove|call/.test(await p2.locator('h3.st-title').textContent()), await p2.locator('h3.st-title').textContent());
  await L.finish(browser);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
