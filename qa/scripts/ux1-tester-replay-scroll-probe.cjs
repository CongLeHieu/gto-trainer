// UX-1 tester probe: where the replayed hand lands after "Drill lại N lỗi này" at tablet widths (561–860px, one column,
// no programmatic scroll). Usage: node qa/scripts/ux1-tester-replay-scroll-probe.cjs [baseUrl] [shotsDir]
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:4175/';
const SHOTS = process.argv[3] || null;
(async () => {
  const browser = await chromium.launch();
  for (const [W, H] of [[600, 960], [768, 1024], [820, 1180]]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.locator('.dr-start').tap();
    const ready = () => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'));
    await ready();
    let bad = 0;
    for (let i = 0; i < 40 && bad < 3; i++) {
      await page.locator(i % 2 ? '.dr-spot button.dr-act-fold' : '.dr-spot button.dr-play').tap();
      await page.waitForSelector('.dr-feedback');
      if (/dr-g-(inaccuracy|mistake|blunder)/.test(await page.locator('.dr-feedback').getAttribute('class'))) bad++;
      if (bad < 3) { await page.getByRole('button', { name: /^Tiếp/ }).tap(); await ready(); }
    }
    await page.getByRole('button', { name: 'Báo cáo phiên' }).tap();
    await page.waitForSelector('.dr-report .dr-worst');
    await page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ }).tap();
    await ready();
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const s = document.querySelector('.dr-spot'); const sum = s.querySelector('.dr-summary').getBoundingClientRect();
      return { scrollY: Math.round(scrollY), spotTop: Math.round(s.getBoundingClientRect().top), summaryTop: Math.round(sum.top), banner: Math.round(s.querySelector('.dr-replay-banner')?.getBoundingClientRect().top ?? NaN), seatsTop: Math.round(s.querySelector('.dr-table').getBoundingClientRect().top), btnBottom: Math.round(s.querySelector('.dr-actions').getBoundingClientRect().bottom) };
    });
    console.log(`${W}x${H}:`, JSON.stringify(r));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `replay-${W}.png`) });
    await ctx.close();
  }
  await browser.close();
})();
