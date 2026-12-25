// Helpers of the UX-3 tester scripts. Every script: node qa/scripts/ux3-tester-<x>.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/';
exports.BASE = BASE;
exports.run = async (cases) => {
  const browser = await chromium.launch();
  let bad = 0;
  const rec = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? '  -- ' + (typeof d === 'string' ? d : JSON.stringify(d)).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
  await Promise.all(Object.entries(cases).map(async ([name, f]) => {
    const errors = [];
    const open = async (opts = {}, init) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
      if (init) await ctx.addInitScript(init);
      const page = await ctx.newPage();
      page.setDefaultTimeout(20000);
      page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text()); });
      return page;
    };
    try { await f({ open, rec: (n, ok, d) => rec(`${name}: ${n}`, ok, d) }); } catch (e) { rec(`${name}: script finished`, false, e.message); }
    rec(`${name}: no page or console errors`, !errors.length, errors.join(' | '));
  }));
  await browser.close();
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
};
/** Opens a view through the navigation. */
exports.nav = async (p, section, view) => {
  await p.locator('.main-nav button', { hasText: section }).click();
  if (view) await p.locator('.section-nav').getByRole('button', { name: view, exact: true }).click();
};
/** "Section/View" of the open place. */
exports.at = (p) => p.evaluate(() => ['.main-nav', '.section-nav'].map((s) => document.querySelector(s + ' [aria-current="page"]')?.textContent).filter(Boolean).join('/'));
exports.ready = (p) => p.waitForFunction(() => { const m = document.querySelector('main'); return m && m.innerText.trim() && ![...m.querySelectorAll(':scope > p.muted')].some((e) => e.textContent === 'Đang tải…'); });
exports.VIEWS = [['Hôm nay'], ['Luyện tập', 'Push/fold ≤ 20bb'], ['Luyện tập', 'Preflop 15–60bb'], ['Chơi', 'Đấu bot'], ['Chơi', 'Giải tay đôi'], ['Chơi', 'Chơi cả giải'],
  ['Tra cứu', 'Lời giải'], ['Tra cứu', 'Bảng push/fold'], ['Tra cứu', 'Range'], ['Tra cứu', 'Equity'], ['Tra cứu', 'ICM'], ['Soi hand']];
