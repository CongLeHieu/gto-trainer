// QA P3-1b: layout shift of the results panel while switching grid stacks (status row appears for a grid load).
// Usage: node qa/scripts/p3b-tester-shift.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  for (const vp of [{ width: 1280, height: 1000 }, { width: 390, height: 844 }]) {
    const ctx = await b.newContext({ viewport: vp });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.locator('nav button', { hasText: 'Study' }).click();
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.pfs-results') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      window.__ys = []; window.__cls = 0; window.__badge = new Set();
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: false });
      const tick = () => { const r = document.querySelector('.pfs-results'); if (r) { const y = Math.round(r.getBoundingClientRect().top); if (window.__ys[window.__ys.length - 1] !== y) window.__ys.push(y); } window.__raf = requestAnimationFrame(tick); };
      tick();
    });
    for (const s of [40, 15, 60, 20]) {
      await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: String(s), exact: true }).click();
      await page.waitForFunction((s) => new RegExp(`— ${s}bb`).test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), s);
      await page.waitForTimeout(200);
    }
    const r = await page.evaluate(() => ({ ys: window.__ys, cls: window.__cls }));
    console.log(JSON.stringify(vp), 'results top sequence (on 40,15,60,20):', r.ys.join(','), 'layout-shift sum (click-excluded):', r.cls.toFixed(4));
    await ctx.close();
  }
  await b.close();
})();
