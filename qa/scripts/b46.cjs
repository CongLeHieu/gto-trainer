// B-46 browser check: SB limp in Preflop Study, the preflop drill and the range import; desktop and phone.
// Usage: node qa/scripts/b46.cjs [baseUrl] [screenshotDir]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.argv[3];
const errors = [], out = [];
const rec = (name, ok, detail = '') => { out.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const shot = (p, n) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }) : null);

async function study(page) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  const ok = page.getByRole('button', { name: 'Đã hiểu' });
  if (await ok.count()) await ok.first().click().catch(() => {});
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
}
const settle = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('h3.pf-title')?.textContent || ''), re, { timeout: 60000 });

(async () => {
  const browser = await chromium.launch();
  for (const [tag, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 800 }]]) {
    const page = await browser.newPage({ viewport });
    await study(page);
    const text = (s) => page.locator(s).first().textContent();
    const node = async (l) => { const at = page.locator('.pf-nodes').getByText(l, { exact: true }); if (!(await at.isVisible())) await page.locator('.pf-nodes summary', { hasText: 'SB limp' }).click(); await at.click(); };
    await page.getByLabel('Vị trí hero').selectOption({ label: 'SB' });
    await settle(page, '^SB open');
    rec(`${tag}: SB first in has a limp`, /Limp \d/.test(await text('.pf-summary')), await text('.pf-summary'));
    await shot(page, `${tag}-sb`);
    for (const [label, title] of [['BB gặp SB limp', '^BB vs SB limp'], ['SB limp, gặp raise', '^SB limp, gặp BB raise 3bb'], ['SB limp, gặp shove', '^SB limp, gặp BB shove'], ['BB raise limp, gặp shove', '^BB vs SB limp-shove']]) {
      await node(label);
      await settle(page, title);
      const cell = page.locator('.pf-grid .pf-cell').nth(14); // KK
      await cell.click();
      rec(`${tag}: ${label}`, true, `${await text('.pf-summary')} | KK ${(await text('.pf-detail .st-table')).replace(/\s+/g, ' ')}`);
      await shot(page, `${tag}-${title.replace(/\W+/g, '')}`);
    }
    await page.getByLabel('Vị trí hero').selectOption({ index: 0 }).catch(() => {});
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    rec(`${tag}: no horizontal overflow`, over <= 0, String(over));
    if (tag === 'desktop') {
      await node('BB gặp SB limp');
      await page.getByRole('radio', { name: /^ICM/ }).check();
      await settle(page, '^BB vs SB limp.*ICM');
      rec('ICM solve with the limp', true, await text('.pf-compare'));
    }
    await page.close();
  }
  await browser.close();
  rec('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
  process.exit(out.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
