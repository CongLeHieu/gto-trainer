// UX-1 tester probe: at 390px, is the ICM "Kéo ngang để xem thêm cột →" hint shown when the table does not scroll
// (non-bounty event)? Usage: node qa/scripts/ux1-tester-icm-hint-probe.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.locator('button.settings-btn').tap();
  const d = page.getByRole('dialog');
  const sel = d.getByLabel('Loại giải');
  const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
  console.log('event types:', JSON.stringify(opts));
  for (const [v, label] of opts) {
    if (!(await page.locator('[role=dialog]').count())) await page.locator('button.settings-btn').tap();
    await page.getByRole('dialog').getByLabel('Loại giải').selectOption(v);
    await page.getByRole('dialog').getByRole('button', { name: 'Lưu' }).tap();
    await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
    await page.locator('nav button', { hasText: 'ICM' }).tap();
    await page.waitForSelector('.icm-table td.eqc');
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => { const t = document.querySelector('.icm-table'); const p = t.parentElement; return { scrolls: p.scrollWidth > p.clientWidth, sw: p.scrollWidth, cw: p.clientWidth, hint: getComputedStyle(document.querySelector('.icm-scroll-hint')).display !== 'none', page: document.documentElement.scrollWidth }; });
    console.log(label, JSON.stringify(r));
    await page.locator('nav button', { hasText: 'Trainer' }).tap();
  }
  await browser.close();
})();
