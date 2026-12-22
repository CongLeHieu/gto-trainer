// DRILL-1 perf review probe: interleaved browser A/B of two builds (A = origin/main served from a directory through
// page.route on http://a.local/, B = the branch preview, e.g. port 4176): Push/Fold multiway ICM solve with the 100k
// field (app.pushfoldMulti.icm100k.solve) and the Study chipEV <-> ICM comparison (app.study.compareIcm).
// Usage: node qa/scripts/drill1-perf-ab.cjs <mainDistDir> [branchUrl] [rounds]
const { chromium } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join, extname } = require('node:path');
const { loadavg } = require('node:os');
const DIR = process.argv[2];
const B = process.argv[3] || 'http://localhost:4176/';
const ROUNDS = +(process.argv[4] || 3);
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const now = (p) => p.evaluate(() => performance.now());
(async () => {
  const browser = await chromium.launch();
  const out = { A: { pf: [], st: [] }, B: { pf: [], st: [] } };
  const open = async (which) => {
    const ctx = await browser.newContext();
    if (which === 'A') await ctx.route('http://a.local/**', (route) => {
      let p = new URL(route.request().url()).pathname;
      if (p === '/' || !existsSync(join(DIR, p))) p = '/index.html';
      route.fulfill({ status: 200, body: readFileSync(join(DIR, p)), headers: { 'content-type': TYPES[extname(p)] || 'application/octet-stream' } });
    });
    const page = await ctx.newPage();
    await page.goto(which === 'A' ? 'http://a.local/' : B);
    await page.locator('button.settings-btn').waitFor();
    return { ctx, page };
  };
  for (let r = 0; r < ROUNDS; r++) {
    for (const which of r % 2 ? ['B', 'A'] : ['A', 'B']) {
      { // 100k-field Push/Fold ICM solve
        const { ctx, page } = await open(which);
        await page.locator('button.settings-btn').click();
        const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
        await d.getByLabel('Trả thưởng').selectOption('top20');
        await d.getByLabel('Số người chơi').selectOption('custom');
        const input = d.getByLabel('Nhập số người');
        await input.fill('100000');
        await d.getByText(/20000 giải/).waitFor();
        await d.getByRole('button', { name: 'Lưu', exact: true }).click();
        await d.waitFor({ state: 'detached' });
        await page.locator('nav button', { hasText: 'Push/Fold' }).click();
        await page.getByRole('button', { name: /Nhiều người/ }).click();
        await page.getByLabel('Mô hình EV').selectOption('icm');
        const slider = page.locator('#pf-uniform');
        await slider.focus();
        for (let i = 0; i < 10; i++) await slider.press('ArrowLeft');
        await page.waitForTimeout(300);
        const t = await now(page);
        await page.getByRole('button', { name: 'Giải', exact: true }).click();
        await page.locator('.pf-summary', { hasText: 'ICM' }).waitFor({ timeout: 120000 });
        out[which].pf.push((await now(page)) - t);
        await ctx.close();
      }
      { // Study comparison
        const { ctx, page } = await open(which);
        await page.locator('nav button', { hasText: 'Study' }).click();
        await page.waitForSelector('.st-grid', { timeout: 120000 });
        const t = await now(page);
        await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
        await page.waitForSelector('.st-diff', { timeout: 120000 });
        await page.waitForFunction(() => !document.querySelector('.study-spot [role=status]'));
        out[which].st.push((await now(page)) - t);
        await ctx.close();
      }
      console.log(`round ${r} ${which}: pf100k ${out[which].pf.at(-1).toFixed(0)} ms, studyCompare ${out[which].st.at(-1).toFixed(0)} ms, load ${loadavg()[0].toFixed(2)}`);
    }
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  for (const w of ['A', 'B']) console.log(`${w === 'A' ? 'origin/main' : 'branch'}: pf100k median ${med(out[w].pf).toFixed(0)} ms, studyCompare median ${med(out[w].st).toFixed(0)} ms`);
  await browser.close();
})();
