// QA round B-1 final verification: re-checks every T-/R-/P-/F- finding in the browser after the fixer + simplify changes.
// Usage: node qa/scripts/b1-verify.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const rec = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();

async function setup(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  const warnings = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning') warnings.push(m.text()); });
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const btn = page.locator('button.settings-btn');
  const drawer = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const open = async () => { await btn.click(); await drawer.getByLabel('Site preset').waitFor({ timeout: 5000 }); };
  const errList = () => drawer.locator('.settings-errors li').allTextContents();
  const preview = async () => { await drawer.locator('.payout-preview').waitFor({ timeout: 3000 }).catch(() => {}); return (await drawer.locator('.payout-preview').textContent().catch(() => '')) || ''; };
  const saveBtn = drawer.getByRole('button', { name: 'Lưu' });
  return { ctx, page, errors, warnings, requests, btn, drawer, open, errList, preview, saveBtn };
}

(async () => {
  const browser = await chromium.launch();
  const t = await setup(browser);
  const { page, btn, drawer, open, errList, preview, saveBtn } = t;

  // F-3 lazy drawer chunk: not requested before hover/open
  rec('F-3 drawer chunk not loaded at startup', !t.requests.some((u) => /TournamentSettingsDrawer/.test(u)));
  await open();
  rec('F-3 drawer chunk loaded on open', t.requests.some((u) => /TournamentSettingsDrawer/.test(u)));

  // T-5 focus management
  const focusInDialog = () => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
  rec('T-5 aria-modal=true', (await drawer.getAttribute('aria-modal')) === 'true');
  rec('T-5 focus moves into dialog on open', await focusInDialog());
  let trapped = true;
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); if (!(await focusInDialog())) { trapped = false; break; } }
  for (let i = 0; i < 20; i++) { await page.keyboard.press('Shift+Tab'); if (!(await focusInDialog())) { trapped = false; break; } }
  rec('T-5 Tab / Shift+Tab stay in dialog', trapped);
  await page.keyboard.press('Escape');
  rec('T-5 Esc closes, focus back on ⚙', (await drawer.count()) === 0 && await page.evaluate(() => document.activeElement?.classList.contains('settings-btn')));

  // T-6 drill keys behind the dialog (rewritten on the tournament drill; B-67 removed the RFI drill)
  await page.locator('nav button', { hasText: 'Trainer' }).first().click();
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.waitForSelector('.dr-spot', { timeout: 60000 });
  const fbCount = () => page.locator('.dr-feedback').count();
  await open();
  await drawer.locator('h2').click();
  for (const k of ['s', 'f', ' ', 'S', 'F']) await page.keyboard.press(k);
  await page.waitForTimeout(200);
  rec('T-6 S/F/Space ignored while dialog open', (await fbCount()) === 0, `.dr-feedback count ${await fbCount()}`);
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('f');
  const answered = await page.waitForSelector('.dr-feedback', { timeout: 10000 }).then(() => true, () => false);
  rec('T-6 shortcuts work again after close', answered);

  // Paste parser findings (T-1..T-3, P-4, P-5, R-7)
  await open();
  await fld(drawer, 'Trả thưởng').selectOption('custom');
  const paste = drawer.getByLabel(/Dán bảng trả thưởng/);
  const tryPaste = async (txt) => { await paste.fill(txt); return { prev: await preview(), errs: await errList(), warn: (await drawer.locator('span.warn').allTextContents()).join(' ') }; };
  let r = await tryPaste('1: 40%\n2: 25%\n3: 15%\n4-5: 10%');
  rec('T-1 "4-5: 10%" expands to 5 places', /^5 giải · 1st 40\.0% · 2nd 25\.0% · 3rd 15\.0%/.test(r.prev) && !r.errs.length, r.prev);
  r = await tryPaste('1-2: 500\n3-5: 200');
  rec('P-5 "1-2: 500 / 3-5: 200" -> 5 places', /^5 giải · 1st 31\.3% · 2nd 31\.3% · 3rd 12\.5%/.test(r.prev), r.prev);
  r = await tryPaste('1. 50%\n2-1. 30%');
  rec('T-1 backwards range is an error', r.errs.length > 0, r.errs.join('; '));
  r = await tryPaste('$1,200, $600, $200');
  rec('T-2 "$1,200, $600, $200" -> 60/30/10', /^3 giải · 1st 60\.0% · 2nd 30\.0% · 3rd 10\.0%/.test(r.prev), r.prev);
  r = await tryPaste('$1,200 $800 $500');
  rec('P-4 "$1,200 $800 $500" -> 48/32/20', /^3 giải · 1st 48\.0% · 2nd 32\.0% · 3rd 20\.0%/.test(r.prev), r.prev);
  r = await tryPaste('1. $1,500,000\n2. $900,000\n3. $600,000');
  rec('R-7 amounts >= 1,000,000', /^3 giải · 1st 50\.0% · 2nd 30\.0% · 3rd 20\.0%/.test(r.prev), r.prev);
  r = await tryPaste('1. 12.000.000 đ\n2. 6.000.000 đ\n3. 2.000.000 đ');
  rec('T-3 vi-VN "12.000.000 đ"', /^3 giải · 1st 60\.0% · 2nd 30\.0% · 3rd 10\.0%/.test(r.prev), r.prev);
  r = await tryPaste('1. 50,5%\n2. 30,5%\n3. 19%');
  rec('T-3 decimal comma "50,5%"', /^3 giải · 1st 50\.5% · 2nd 30\.5% · 3rd 19\.0%/.test(r.prev), r.prev);
  r = await tryPaste('1. 20%\n2. 12.5%\n3. 9%');
  rec('P-5 % sum < 100 warns', /Bảng chưa đủ 100%/.test(r.warn), r.warn);
  r = await tryPaste('1. 70%\n2. 50%');
  rec('P-5 % sum > 100 is an error, Save disabled', r.errs.length > 0 && await saveBtn.isDisabled(), r.errs.join('; '));
  r = await tryPaste('1. 60%\n2. 40%');
  rec('P-5 preview shows share of field paid', /trả .*% số người/.test(r.prev), r.prev);
  await saveBtn.click();
  await page.reload();
  await open();
  const ta = await drawer.getByLabel(/Dán bảng trả thưởng/).inputValue().catch(() => '');
  rec('T-8 pasted table restored after reload', /1\. 60%\s*\n2\. 40%/.test(ta), JSON.stringify(ta));
  rec('T-8 preview after reload 60/40', /^2 giải · 1st 60\.0% · 2nd 40\.0%/.test(await preview()), await preview());

  // T-4 / R-6 satellite + custom; R-1 seats crash; P-3 stale seats
  await drawer.getByRole('button', { name: /Mặc định/ }).click();
  await drawer.getByLabel('Loại giải').selectOption('satellite');
  const seats = drawer.getByLabel('Số ghế (seat)');
  rec('satellite: seats input visible', await seats.isVisible());
  await seats.fill('');
  await page.waitForTimeout(200);
  rec('R-1 clearing seats: no crash, error shown, Save disabled', (await drawer.count()) === 1 && (await errList()).length > 0 && await saveBtn.isDisabled(), (await errList()).join('; '));
  await seats.fill('999999999999');
  await page.waitForTimeout(300);
  rec('R-1 huge seats: no crash, error shown', (await drawer.count()) === 1 && (await errList()).length > 0, (await errList()).join('; '));
  await seats.fill('10');
  await page.waitForTimeout(100);
  rec('satellite 10 seats valid', (await errList()).length === 0 && /^10 giải/.test(await preview()), (await errList()).join('; ') + ' | ' + await preview());
  await fld(drawer, 'Trả thưởng').selectOption('custom');
  rec('T-4/R-6 seats input stays visible with custom table', await drawer.getByLabel('Số ghế (seat)').isVisible());
  await drawer.getByLabel(/Dán bảng trả thưởng/).fill('1-10: 10%');
  await page.waitForTimeout(100);
  rec('T-4/R-6 satellite + custom table can be saved', (await errList()).length === 0 && !(await saveBtn.isDisabled()), (await errList()).join('; '));
  // P-3: default seats follow field size
  await fld(drawer, 'Trả thưởng').selectOption('satellite');
  await drawer.getByRole('button', { name: /Mặc định/ }).click();
  await drawer.getByLabel('Loại giải').selectOption('satellite');
  const seatsBefore = await drawer.getByLabel('Số ghế (seat)').inputValue();
  await fld(drawer, 'Số người chơi').selectOption('100');
  const seatsAfter = await drawer.getByLabel('Số ghế (seat)').inputValue();
  rec('P-3 default seats follow a smaller field', (await errList()).length === 0 && Number(seatsAfter) < 100, `${seatsBefore} -> ${seatsAfter}; ${(await errList()).join('; ')}`);

  // R-2 huge custom field size does not freeze
  await drawer.getByLabel('Loại giải').selectOption('freezeout');
  await fld(drawer, 'Số người chơi').selectOption('custom');
  const n = drawer.getByLabel('Nhập số người');
  const t0 = Date.now();
  await n.fill('999999999999');
  await page.waitForTimeout(400);
  const ms = Date.now() - t0;
  rec('R-2 field 999999999999: error, no freeze', (await errList()).some((e) => /Số người chơi/.test(e)) && ms < 3000, `${ms} ms; ${(await errList()).join('; ')}`);
  await n.fill('');
  await page.waitForTimeout(100);
  rec('R-9/T-7 cleared field size: error, no crash', (await drawer.count()) === 1 && (await errList()).length > 0);
  await n.fill('100000');
  await n.blur();
  await page.waitForTimeout(400);
  rec('field 100000 applies (valid)', (await errList()).length === 0 && /giải/.test(await preview()), await preview());
  await saveBtn.click();
  const stored = await page.evaluate(() => localStorage.getItem('gto.tournamentSettings:anon') || '');
  rec('F-1 stored settings small at 100k field', stored.length > 0 && stored.length < 5000, `${stored.length} chars`);

  // P-2 SNG clamp
  await open();
  await drawer.getByRole('button', { name: /Mặc định/ }).click();
  await drawer.getByLabel('Loại giải').selectOption('sng');
  rec('P-2 SNG clamps field and validates', (await errList()).length === 0 && Number(await drawer.getByLabel('Nhập số người').inputValue().catch(async () => fld(drawer, 'Số người chơi').inputValue())) <= 16, (await errList()).join('; '));
  await fld(drawer, 'Số người chơi').selectOption('9').catch(() => {});
  const sngPrev = await preview();
  rec('P-2 9-player SNG pays 50/30/20', /^3 giải · 1st 50\.0% · 2nd 30\.0% · 3rd 20\.0%/.test(sngPrev), sngPrev);
  await fld(drawer, 'Số người chơi').selectOption('1000').catch(() => {});
  rec('P-2 SNG with 1000 entries is an error', (await errList()).some((e) => /Sit & Go/.test(e)), (await errList()).join('; '));

  // P-6 / P-7 ICM inputs; P-9 classic ante; P-8 / P-11 labels
  await drawer.getByRole('button', { name: /Mặc định/ }).click();
  for (const l of ['Số người còn lại', 'Stack TB (bb)', 'Stack đầu (bb)', 'Ghế của bạn (hero)', 'Ghế button']) rec(`P-6 input "${l}" present`, (await drawer.getByLabel(l).count()) === 1);
  rec('P-7 per-seat bounties input (PKO)', (await drawer.getByLabel(/Bounty từng ghế/).count()) === 1);
  await drawer.getByLabel('Giai đoạn').selectOption('bubble');
  const pl = await drawer.getByLabel('Số người còn lại').inputValue();
  rec('P-6 stage default for playersLeft (bubble)', Number(pl) > 2, pl);
  await drawer.getByLabel('Số người còn lại').fill('');
  rec('T-7 cleared playersLeft -> error, no crash', (await errList()).some((e) => /Số người còn lại/.test(e)));
  await drawer.getByLabel('Số người còn lại').fill(pl);
  await drawer.getByLabel(/Stack từng ghế/).fill('20, 30, 40');
  await drawer.getByLabel(/Bounty từng ghế/).fill('1, 2');
  rec('P-7 bounty count must match stacks', (await errList()).some((e) => /Số bounty/.test(e)), (await errList()).join('; '));
  await drawer.getByLabel(/Bounty từng ghế/).fill('1, 2, abc');
  rec('P-7 non-numeric bounty reported', (await errList()).some((e) => /Bounty từng ghế phải là số/.test(e)), (await errList()).join('; '));
  await drawer.getByLabel(/Bounty từng ghế/).fill('');
  await drawer.getByLabel(/Stack từng ghế/).fill('');
  await fld(drawer, 'Ante').selectOption('classic');
  await drawer.getByLabel('Mức ante (bb)').fill('1');
  rec('P-9 classic ante 1bb rejected', (await errList()).some((e) => /Ante cổ điển/.test(e)), (await errList()).join('; '));
  rec('P-9 classic ante total hint shown', await drawer.getByText(/tổng = mức × số người/).isVisible());
  const siteOpts = await drawer.getByLabel('Site preset').locator('option').allTextContents();
  rec('P-8 site presets labelled "(xấp xỉ)"', siteOpts.every((o) => /xấp xỉ/.test(o)), siteOpts.join(', '));
  rec('P-11 speed labelled as note', (await drawer.getByLabel(/Tốc độ \(ghi chú/).count()) === 1);
  const evOpts = await drawer.getByLabel('Loại giải').locator('option').allTextContents();
  rec('P-11 Rebuy and Re-entry are separate', evOpts.filter((o) => /Rebuy|Re-entry/i.test(o)).length >= 2, evOpts.join(', '));
  await page.keyboard.press('Escape');

  // R-8 prototype key / garbage storage
  for (const [name, val] of [
    ['R-8 payoutPreset "constructor"', (s) => ({ ...s, settings: { ...s.settings, payoutPreset: 'constructor' } })],
    ['R-8 payoutPreset "__proto__"', (s) => ({ ...s, settings: { ...s.settings, payoutPreset: '__proto__' } })],
  ]) {
    const cur = JSON.parse(await page.evaluate(() => localStorage.getItem('gto.tournamentSettings:anon')));
    await page.evaluate((v) => localStorage.setItem('gto.tournamentSettings:anon', v), JSON.stringify(val(cur)));
    await page.reload();
    rec(`${name} rejected (defaults shown)`, /GGPoker · 8-max · PKO/.test(await btn.textContent()), await btn.textContent());
  }

  // Legacy key migration
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await open();
  await drawer.getByLabel('Site preset').selectOption('wpt');
  await saveBtn.click();
  await page.evaluate(() => { const v = localStorage.getItem('gto.tournamentSettings:anon'); localStorage.clear(); localStorage.setItem('gto.tournamentSettings', v); });
  await page.reload();
  rec('legacy unkeyed copy migrated to :anon', /WPT/.test(await btn.textContent()) && await page.evaluate(() => localStorage.getItem('gto.tournamentSettings') === null && !!localStorage.getItem('gto.tournamentSettings:anon')));

  // Error boundary does not hide the app; all tabs render
  for (const tab of ['Ranges', 'Equity', 'Push/Fold', 'Trainer']) {
    const b = page.getByRole('button', { name: new RegExp(tab) }).first();
    if (await b.count()) await b.click();
  }
  rec('desktop: no pageerror / console errors', t.errors.length === 0, t.errors.join(' | '));
  rec('T-7/R-9 desktop: no React NaN warnings', !t.warnings.some((w) => /NaN/.test(w)), t.warnings.join(' | '));

  // ---- mobile 390px
  const m = await setup(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const overflow = () => m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  rec('mobile: page has no horizontal overflow', (await overflow()) <= 0, `${await overflow()} px`);
  await m.btn.tap();
  await m.drawer.getByLabel('Site preset').waitFor();
  const box = await m.drawer.boundingBox();
  rec('mobile: dialog fits 390px', box && box.x >= 0 && box.x + box.width <= 390.5, JSON.stringify(box));
  const wide = await m.page.evaluate(() => Array.from(document.querySelectorAll('[role=dialog] input, [role=dialog] select, [role=dialog] textarea, [role=dialog] button'))
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width && (r.right > 390.5 || r.left < -0.5)).length);
  rec('mobile: no control overflows the screen', wide === 0, `${wide} controls`);
  await fld(m.drawer, 'Trả thưởng').selectOption('custom');
  await m.drawer.getByLabel(/Dán bảng trả thưởng/).fill('1. 50%\n2. 30%\n3. 20%');
  const wide2 = await m.page.evaluate(() => Array.from(document.querySelectorAll('[role=dialog] *')).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.right > 390.5).length);
  rec('mobile: custom paste UI fits', wide2 === 0, `${wide2} elements overflow`);
  const scrollable = await m.page.evaluate(() => { const d = document.querySelector('[role=dialog]'); return d.scrollHeight <= d.clientHeight || ['auto', 'scroll'].includes(getComputedStyle(d).overflowY); });
  rec('mobile: dialog scrolls when taller than screen', scrollable);
  await m.drawer.getByRole('button', { name: 'Lưu' }).scrollIntoViewIfNeeded();
  await m.drawer.getByRole('button', { name: 'Lưu' }).tap();
  rec('mobile: save closes dialog', (await m.drawer.count()) === 0);
  const hb = await m.btn.boundingBox();
  rec('mobile: header button within screen', hb && hb.x + hb.width <= 390.5, JSON.stringify(hb));
  for (const tab of ['Ranges', 'Equity', 'Push/Fold', 'Trainer']) {
    const b = m.page.getByRole('button', { name: new RegExp(tab) }).first();
    if (await b.count()) { await b.tap(); await m.page.waitForTimeout(150); rec(`mobile: tab ${tab} no overflow`, (await overflow()) <= 0, `${await overflow()} px`); }
  }
  await m.page.screenshot({ path: '/tmp/b1-verify-mobile.png' }).catch(() => {});
  rec('mobile: no pageerror / console errors', m.errors.length === 0, m.errors.join(' | '));

  await browser.close();
  const failed = results.filter((x) => !x.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
