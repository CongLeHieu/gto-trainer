// B-1 verify: exploratory probes (pending field size + Save, emptied paste box, slow chunk).
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();
(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext()).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(m.text()); });
  await page.goto(BASE); await page.evaluate(() => localStorage.clear()); await page.reload();
  const btn = page.locator('button.settings-btn'); const d = page.getByRole('dialog');
  const open = async () => { await btn.click(); await d.getByLabel('Site preset').waitFor(); };
  // 1. type 50000 and press Save immediately (pending debounce)
  await open(); await fld(d, 'Số người chơi').selectOption('custom'); await d.getByLabel('Nhập số người').fill('50000');
  await d.getByRole('button', { name: 'Lưu' }).click(); await page.waitForTimeout(300);
  console.log('pending field + Save ->', await btn.textContent(), '| dialog open:', await d.count());
  // 2. emptied paste box
  if (!(await d.count())) await open();
  await fld(d, 'Trả thưởng').selectOption('custom');
  const ta = d.getByLabel(/Dán bảng/); await ta.fill('1. 70%\n2. 30%'); await ta.fill('');
  console.log('emptied paste: errors=', await d.locator('.settings-errors li').allTextContents(), 'save disabled=', await d.getByRole('button', { name: 'Lưu' }).isDisabled(), 'preview=', (await d.locator('.payout-preview').textContent()).slice(0, 60));
  await page.keyboard.press('Escape');
  // 3. slow chunk: Esc while loading, R blocked
  await page.route(/TournamentSettingsDrawer/, async (r) => { await new Promise((x) => setTimeout(x, 1500)); r.continue(); });
  const p2 = await (await b.newContext()).newPage(); p2.on('pageerror', (e) => errs.push(e.message));
  await p2.route(/TournamentSettingsDrawer/, async (r) => { await new Promise((x) => setTimeout(x, 1500)); r.continue(); });
  await p2.goto(BASE); await p2.locator('button.settings-btn').click();
  console.log('loading fallback:', await p2.getByRole('dialog').getByText('Đang tải').isVisible());
  await p2.keyboard.press('r'); const c = await p2.locator('p.small', { hasText: 'Phiên này' }).textContent();
  await p2.keyboard.press('Escape'); console.log('esc during load closes:', (await p2.getByRole('dialog').count()) === 0, '| counter', c);
  console.log('errors:', errs);
  await b.close();
})();
