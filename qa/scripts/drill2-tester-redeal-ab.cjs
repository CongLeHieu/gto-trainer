// DRILL-2 tester: A/B (interleaved) of Chia lại during the pre-solve → next hand, and Huỷ + Thử lại during the first
// solve → hand, on Cấp 2 and the U-9 bubble config. SEEDED=1: same spots on both builds (seeded Math.random). Usage: node qa/scripts/drill2-tester-redeal-ab.cjs headUrl baseUrl [n]
const { chromium } = require('playwright');
const [HEAD, BASE, N = '5'] = process.argv.slice(2);
const SEEDED = !!process.env.SEEDED;
const spotShown = (p) => p.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout: 180000 });
const now = (p) => p.evaluate(() => performance.now());
async function bubbleConfig(p) {
  await p.getByLabel('Độ khó').selectOption('custom');
  if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
  await p.getByLabel('Giai đoạn').selectOption('bubble');
  await p.getByLabel('Mô hình EV').selectOption('icm');
  await p.getByLabel('Số ghế').selectOption('8');
  await p.locator('.dr-config label', { hasText: 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
  await p.getByLabel('Stack nhỏ nhất').fill('5');
  await p.getByLabel('Stack lớn nhất').fill('20');
  for (const n of ['Open shove', 'Gặp shove']) {
    const box = p.locator('.dr-config label', { hasText: n }).locator('input');
    if (!(await box.isChecked())) await box.check();
  }
}
async function once(browser, url, cfg, seed) {
  const c = await browser.newContext();
  // Same spots on both builds: a seeded Math.random on the page (spots are generated on the main thread).
  if (seed) await c.addInitScript((s) => { let a = s >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }, seed);
  const p = await c.newPage();
  await p.goto(url);
  await p.locator('.dr-start').waitFor();
  if (cfg === 'bubble') await bubbleConfig(p); else await p.getByLabel('Độ khó').selectOption(cfg);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.locator('.dr-start').click();
  await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Huỷ', exact: true }).click({ timeout: 3000 }).catch(() => {});
  const t0 = await now(p);
  await p.getByRole('button', { name: 'Thử lại' }).click({ timeout: 3000 }).catch(() => {});
  await spotShown(p);
  const retry = (await now(p)) - t0;
  const redeals = [];
  for (let i = 0; i < 3; i++) {
    await p.waitForTimeout(1000);
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('KeyF');
    await p.waitForSelector('.dr-feedback');
    await p.keyboard.press('Space');
    await spotShown(p);
    await p.waitForTimeout(300);
    const t1 = await now(p);
    await p.locator('.dr-start').click();
    await spotShown(p);
    redeals.push((await now(p)) - t1);
  }
  await c.close();
  return { retry, redeals };
}
(async () => {
  const browser = await chromium.launch();
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  for (const cfg of (process.env.CFGS || '2,bubble').split(',')) {
    const out = { head: { retry: [], redeal: [] }, base: { retry: [], redeal: [] } };
    for (let i = 0; i < +N; i++) {
      for (const [k, url] of i % 2 ? [['base', BASE], ['head', HEAD]] : [['head', HEAD], ['base', BASE]]) {
        const r = await once(browser, url, cfg, SEEDED ? 1000 + i : 0);
        out[k].retry.push(Math.round(r.retry));
        out[k].redeal.push(...r.redeals.map(Math.round));
      }
    }
    for (const k of ['head', 'base']) console.log(`${cfg} ${k}: Huỷ→Thử lại→hand ${out[k].retry.join(',')} (median ${med(out[k].retry)}); Chia lại in pre-solve→hand ${out[k].redeal.join(',')} (median ${med(out[k].redeal)}, max ${Math.max(...out[k].redeal)})`);
  }
  await browser.close();
})();
