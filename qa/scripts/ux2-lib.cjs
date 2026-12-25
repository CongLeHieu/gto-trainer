// Shared helpers of the ux2-*.cjs exploratory checks (QA round UX-2). Needs `npx vite preview --port 4173`.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
exports.BASE = BASE;
exports.run = async (fn) => {
  const errors = [];
  let fails = 0;
  const rec = (name, pass, detail = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  -- ' + detail : ''}`); };
  const browser = await chromium.launch();
  const open = async (opts = {}, url = BASE) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.setDefaultTimeout(20000);
    await page.goto(url);
    return page;
  };
  try { await fn({ open, rec }); } catch (e) { rec('script ran to the end', false, e.message.slice(0, 600)); }
  rec('no page / console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  console.log(`${fails} failed`);
};
exports.tab = (page, name) => page.locator('nav[aria-label="Mục chính"] button', { hasText: name }).first().click();
const act = (page) => page.evaluate(() => ({ h: +(document.activeElement?.dataset?.h ?? -1), grid: !!document.activeElement?.closest('[role=grid]'), text: document.activeElement?.textContent?.slice(0, 40) }));
exports.act = act;
/** Full keyboard walk on one grid (locator): one stop, arrows, clamps, Home/End, Ctrl+Home/End, Tab out both ways. */
exports.gridKeys = async (page, grid, name, rec) => {
  const bad = [];
  const n = await grid.locator('[role=gridcell]').count();
  const stops = () => grid.locator('[role=gridcell][tabindex="0"]').count();
  if (n !== 169) bad.push(`cells ${n}`);
  if (await stops() !== 1) bad.push(`stops before ${await stops()}`);
  await grid.locator('[data-h="84"]').focus();
  const seq = [['ArrowRight', 85], ['ArrowDown', 98], ['ArrowLeft', 97], ['ArrowUp', 84], ['Home', 78], ['ArrowLeft', 78], ['End', 90], ['ArrowRight', 90],
    ['Control+Home', 0], ['ArrowUp', 0], ['Control+End', 168], ['ArrowDown', 168], ['ArrowRight', 168], ['ArrowUp', 155]];
  for (const [k, want] of seq) {
    await page.keyboard.press(k);
    const a = await act(page);
    if (a.h !== want) bad.push(`${k}: ${a.h} != ${want}`);
  }
  if (await stops() !== 1) bad.push(`stops after ${await stops()}`);
  await page.keyboard.press('Tab');
  const out = await grid.evaluate((g) => g.contains(document.activeElement));
  if (out) bad.push('Tab stays in the grid');
  await page.keyboard.press('Shift+Tab');
  const back = await grid.evaluate((g) => g.contains(document.activeElement) ? +document.activeElement.dataset.h : -1);
  if (back !== 155) bad.push(`Shift+Tab back to ${back}`);
  await page.keyboard.press('Shift+Tab');
  if (await grid.evaluate((g) => g.contains(document.activeElement))) bad.push('Shift+Tab stays in the grid');
  rec(`grid keys: ${name}`, !bad.length, bad.join('; '));
};
