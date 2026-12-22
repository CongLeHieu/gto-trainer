// Interleaved A/B (origin/main vs B-81) on port 4176: first load, 5 tab switches, Study → Preflop (first / switchHero /
// switchStack), Nash chart (open / switch). One fresh browser context per sample; servers alternate.
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const WT = '/home/user/wt-feat-b81-range-import';
const DISTS = { main: process.argv[2], b81: process.argv[3] };
const ROUNDS = +(process.argv[4] || 5);
const PORT = 4176, BASE = `http://localhost:${PORT}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function serve(dir) {
  const p = spawn(`${WT}/node_modules/.bin/vite`, ['preview', '--port', String(PORT), '--strictPort', '--outDir', dir], { cwd: WT, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE)).ok) return p; } catch {} await sleep(100); }
  throw new Error('no server');
}
const now = (p) => p.evaluate(() => performance.now());
async function sample(browser) {
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const r = {};
  await page.goto(BASE); await page.locator('button.settings-btn').waitFor(); r.firstLoad = await now(page);
  for (const tab of ['Trainer', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) {
    const t = await now(page);
    await page.locator('nav button', { hasText: tab }).click();
    await page.waitForFunction((t) => document.querySelector('nav button.active')?.textContent === t && document.querySelector('main')?.children.length > 0, tab);
    r['tab.' + tab] = (await now(page)) - t; await page.waitForTimeout(150);
  }
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.waitForSelector('.st-grid', { timeout: 60000 });
  const idle = () => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results') && !document.querySelector('.pfs-results .warn'), null, { timeout: 60000 });
  let t = await now(page);
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 60000 });
  r.pfFirst = (await now(page)) - t;
  await idle();
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await page.getByLabel('Người open').selectOption({ label: 'BTN' });
  await idle();
  t = await now(page);
  await page.getByLabel('Vị trí hero').selectOption({ label: 'SB' });
  await page.waitForFunction(() => /^SB vs BTN open/.test(document.querySelector('h3.pf-title')?.textContent || ''));
  r.pfSwitchHero = (await now(page)) - t;
  await page.getByRole('radio', { name: 'Open (RFI)' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
  await idle(); await page.waitForTimeout(1000);
  t = await now(page);
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '40', exact: true }).click();
  await page.waitForFunction(() => /^BTN open \(RFI\) — 40bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
  r.pfSwitchStack = (await now(page)) - t;
  await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
  await page.locator('nav button', { hasText: 'Push/Fold' }).click();
  t = await now(page);
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.nc-grid .nc-cell').length === 169, null, { timeout: 30000 });
  r.ncOpen = (await now(page)) - t;
  const group = page.getByRole('group', { name: 'Vị trí shove' });
  const names = await group.getByRole('button').allTextContents(); const per = [];
  for (const nm of names.slice(1).concat(names[0])) {
    const a = await now(page);
    await group.getByRole('button', { name: nm, exact: true }).click();
    await page.waitForFunction((p) => document.querySelector('h3.nc-title')?.textContent.startsWith(p + ' '), nm);
    per.push((await now(page)) - a);
  }
  per.sort((a, b) => a - b); r.ncSwitch = per[per.length >> 1];
  await ctx.close(); return r;
}
(async () => {
  const browser = await chromium.launch(); const out = { main: [], b81: [] };
  for (let i = 0; i < ROUNDS; i++) for (const k of i % 2 ? ['b81', 'main'] : ['main', 'b81']) {
    const srv = await serve(DISTS[k]);
    try { out[k].push(await sample(browser)); } finally { srv.kill('SIGTERM'); await sleep(300); }
  }
  await browser.close();
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };
  console.log('| metric | origin/main | B-81 | delta |\n|---|---|---|---|');
  for (const m of Object.keys(out.main[0])) {
    const a = med(out.main.map((r) => r[m])), b = med(out.b81.map((r) => r[m]));
    console.log(`| ${m} | ${a.toFixed(1)} | ${b.toFixed(1)} | ${(100 * (b / a - 1)).toFixed(1)}% |`);
  }
  require('fs').writeFileSync(__dirname + '/ab.json', JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
