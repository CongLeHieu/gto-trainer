// UX critic B-44a: screenshots of Preflop Study batch-2 nodes. node qa/reports/B-44a/ux/shoot.cjs
const { chromium } = require('playwright');
const path = require('path');
const OUT = __dirname;
const BASE = 'http://localhost:4175/';
const NODES = ['Open (RFI)', 'Gặp open raise', 'Gặp open shove', 'Gặp 3-bet', 'Gặp 3-bet shove', 'Gặp 4-bet', 'Gặp 4-bet shove', 'Gặp 5-bet shove'];
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();

async function open(page) {
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForSelector('.pf-nodes');
}
async function settle(page) {
  await page.waitForTimeout(400);
  for (let i = 0; i < 120; i++) {
    if (await page.locator('.pf-status').count() === 0) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(300);
}

(async () => {
  const browser = await chromium.launch();
  const info = {};
  for (const [vw, vh, tag] of [[1280, 800, 'd'], [375, 812, 'm']]) {
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await open(page);
    for (const stack of [25, 60]) {
      await page.locator('[aria-label="Stack nhanh"] button', { hasText: new RegExp(`^${stack}$`) }).click();
      for (const nlabel of NODES) {
        await page.getByRole('radio', { name: nlabel, exact: true }).check();
        await settle(page);
        const f = `${tag}-${stack}-${slug(nlabel)}.png`;
        await page.screenshot({ path: path.join(OUT, f), fullPage: true });
        const txt = await page.evaluate(() => ({
          title: document.querySelector('.pf-title')?.textContent,
          summary: document.querySelector('.pf-summary')?.textContent,
          missing: document.querySelector('.pf-missing')?.textContent,
          rare: [...document.querySelectorAll('.st-rare')].map((e) => e.textContent),
          dim: document.querySelectorAll('.pf-cell.st-dim').length,
          selects: [...document.querySelectorAll('.pfs-spot select')].map((s) => s.getAttribute('aria-label') + '=' + s.selectedOptions[0]?.textContent),
          hscroll: document.documentElement.scrollWidth > window.innerWidth,
        }));
        info[f] = txt;
      }
    }
    // Dimmed cell hover / detail at 60bb Gặp 3-bet
    await page.getByRole('radio', { name: 'Gặp 3-bet', exact: true }).check();
    await settle(page);
    const dim = page.locator('.pf-cell.st-dim').last();
    if (await dim.count()) { await dim.click(); await page.waitForTimeout(200); await page.locator('.pfs-results').screenshot({ path: path.join(OUT, `${tag}-60-vs3bet-dimcell-detail.png`) }); }
    const aa = page.locator('.pf-cell').first();
    await aa.click(); await page.waitForTimeout(200);
    await page.locator('.pf-detail').screenshot({ path: path.join(OUT, `${tag}-60-vs3bet-AA-detail.png`) });
    await page.locator('.pfs-spot').screenshot({ path: path.join(OUT, `${tag}-controls.png`) });
    // radio geometry
    info[`${tag}-radios`] = await page.evaluate(() => [...document.querySelectorAll('.pf-nodes label')].map((l) => { const r = l.getBoundingClientRect(); const i = l.querySelector('input').getBoundingClientRect(); return [l.textContent.trim(), Math.round(r.top), Math.round(r.left), Math.round(r.width), Math.round(r.height), Math.round(i.width)]; }));
    // keyboard focus visibility on the radio
    await page.getByRole('radio', { name: 'Gặp 4-bet', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    await page.locator('.pf-nodes').screenshot({ path: path.join(OUT, `${tag}-radio-focus.png`) });
    info[`${tag}-errors`] = errs;
    await page.close();
  }
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})();
