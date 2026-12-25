// Reviewer probe 2 UX-2: comparison grids, Nash chart, drawer, drill Space on a mini grid cell, postflop lab.
const { chromium } = require('playwright');
const URL = 'http://localhost:4177/'; const log = (n, v) => console.log(n + ': ' + JSON.stringify(v));
(async () => {
  const b = await chromium.launch();
  const over = (p) => p.evaluate(() => [...document.querySelectorAll('.grid')].map((g) => { const cs = [...g.querySelectorAll('.cell')]; const bad = cs.filter((c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll('span')].some((s) => { const q = s.getBoundingClientRect(); return q.left < r.left - .6 || q.right > r.right + .6 || q.top < r.top - .6 || q.bottom > r.bottom + .6; }); }); return [g.className, g.offsetWidth, bad.length, bad.slice(0, 4).map((x) => x.textContent)]; }));
  for (const width of [390, 1120]) {
    const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => log('PAGEERROR', e.message));
    await p.goto(URL); await p.waitForSelector('header nav button');
    const step = async (n, f) => { try { await f(); } catch (e) { log(`${width} ${n} FAILED`, e.message.slice(0, 200)); } };
    const tab = (n) => p.locator('header nav button', { hasText: n }).first().click();
    const btn = (n) => p.locator('main button', { hasText: n }).first().click();
    await step('drill', async () => {
      await btn('Chơi tay đầu tiên'); await p.waitForSelector('.dr-spot .hand', { timeout: 60000 }); await p.waitForTimeout(500);
      await p.keyboard.press('f'); await p.waitForSelector('.dr-grid .cell');
      await p.locator('.dr-grid .cell').nth(5).click(); await p.keyboard.press('ArrowRight');
      const y = await p.evaluate(() => [document.activeElement.dataset.h, scrollY]);
      await p.keyboard.press(' '); await p.waitForTimeout(800);
      log(`${width} drill space`, [y, await p.locator('.dr-feedback').count(), await p.evaluate(() => [document.activeElement.className || document.activeElement.tagName, scrollY])]);
    });
    await step('study', async () => {
      await tab('Study'); await p.waitForSelector('.st-grid .cell'); await btn('So sánh chipEV'); await p.waitForFunction(() => document.querySelectorAll('.st-grid').length === 3, null, { timeout: 90000 });
      log(`${width} compare`, await over(p)); await p.screenshot({ path: `/tmp/cmp${width}.png`, fullPage: true });
    });
    await step('preflop', async () => {
      await btn('Preflop 15–60bb'); await p.waitForSelector('h3.pf-title, main button:has-text("Giải")'); await p.waitForTimeout(2500); log(`${width} pf`, [await over(p), await p.locator('.pf-grid').getAttribute('aria-label'), await p.locator('h3.pf-title').textContent()]); await p.screenshot({ path: `/tmp/pf${width}.png`, fullPage: true });
    });
    await step('nash', async () => { await tab('Push/Fold'); await btn('Nash chart'); await p.waitForSelector('.nc-grid .cell'); log(`${width} nash`, await over(p)); await p.screenshot({ path: `/tmp/nash${width}.png`, fullPage: true }); });
    await step('drawer', async () => { await p.locator('.settings-btn').click(); await p.waitForSelector('.drawer'); await p.waitForTimeout(400); await p.locator('.drawer').evaluate((d) => { d.style.height = 'auto'; }); await p.locator('.drawer').screenshot({ path: `/tmp/drawer${width}.png` }); });
    await step('lab', async () => {
      await p.goto(URL + '?lab=postflop'); await p.waitForTimeout(1500); await p.locator('button', { hasText: /^Giải/ }).first().click(); await p.waitForSelector('.pfl-grid .cell', { timeout: 90000 });
      const c = p.locator('.pfl-grid .cell').nth(20); await c.focus(); await p.keyboard.press('Enter'); const t = await p.locator('.pfl-detail').textContent(); await p.keyboard.press(' ');
      log(`${width} lab`, [t.slice(0, 80), (await p.locator('.pfl-detail').textContent()).slice(0, 40), await over(p)]);
    });
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
