// QA round B-1 (tester): probes of the tournament settings drawer beyond tournament-settings.cjs.
// Usage: node qa/scripts/b1-tester.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS || '/tmp';
const results = [];
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();
const rec = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const btn = page.locator('button.settings-btn');
  const drawer = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const saveBtn = drawer.getByRole('button', { name: 'Lưu' });
  const errList = async () => (await drawer.locator('.settings-errors li').allTextContents());
  const preview = async () => { try { await drawer.locator('.payout-preview').first().waitFor({ timeout: 5000 }); } catch { return ''; } return drawer.locator('.payout-preview').first().textContent(); };

  // ---- every site preset loads valid, header summary
  await btn.click();
  for (const [id, re] of [['stars', /9-max/], ['wpt', /9-max/], ['live', /9-max/], ['gg', /8-max/]]) {
    await drawer.getByLabel('Site preset').selectOption(id);
    const errs = await errList();
    rec(`preset ${id}: no validation errors, Save enabled`, errs.length === 0 && !(await saveBtn.isDisabled()), errs.join('; '));
  }
  await drawer.getByLabel('Site preset').selectOption('wpt');
  rec('preset wpt: classic ante 0.125', (await fld(drawer, 'Ante').inputValue()) === 'classic' && (await drawer.getByLabel('Mức ante (bb)').inputValue()) === '0.125');
  rec('preset wpt: 500 entries, top12.5 -> 63 places', /^63 giải/.test(await preview()), await preview());

  // ---- payout presets for each field size
  await drawer.getByLabel('Site preset').selectOption('gg');
  for (const n of ['9', '18', '45', '100', '10000']) {
    await fld(drawer, 'Số người chơi').selectOption(n);
    for (const pp of ['top10', 'top12_5', 'top15', 'top20', 'winnerHeavy', 'flat']) {
      await drawer.getByLabel('Trả thưởng').selectOption(pp);
      const errs = await errList();
      if (errs.length) rec(`payout ${pp} @ ${n}: valid`, false, errs.join('; '));
    }
  }
  rec('payout presets x field sizes (30 combos) all valid', !results.some((r) => !r.pass && r.name.startsWith('payout ')));
  await fld(drawer, 'Số người chơi').selectOption('9');
  await drawer.getByLabel('Trả thưởng').selectOption('top15');
  rec('9 players top15 -> 3 places', /^3 giải/.test(await preview()), await preview());

  // ---- custom field size
  await fld(drawer, 'Số người chơi').selectOption('custom');
  const nInput = drawer.getByLabel('Nhập số người');
  await nInput.fill('1');
  rec('field size 1 -> error', (await errList()).some((e) => e.startsWith('Số người chơi phải là số nguyên từ 2')), (await errList()).join('; '));
  await nInput.fill('100001');
  rec('field size 100001 -> error', (await errList()).some((e) => e.startsWith('Số người chơi')), (await errList()).join('; '));
  await nInput.fill('');
  rec('field size empty -> error, Save disabled', (await errList()).length > 0 && await saveBtn.isDisabled(), (await errList()).join('; '));
  await nInput.fill('237');
  rec('field size 237 -> 36 places, valid', /^36 giải/.test(await preview()) && (await errList()).length === 0, await preview());

  // ---- custom paste variants
  await drawer.getByLabel('Trả thưởng').selectOption('custom');
  const paste = drawer.getByLabel(/Dán bảng trả thưởng/);
  const pasteMsg = async () => (await drawer.locator('label.field span.small').count()) ? drawer.locator('label.field span.small').first().textContent() : '';
  const tryPaste = async (txt) => { await paste.fill(txt); return { msg: await pasteMsg(), prev: await preview(), errs: await errList() }; };
  let r = await tryPaste('50%\n30%\n20%');
  rec('paste percents multi-line', /phần trăm — 3 giải/.test(r.msg) && r.errs.length === 0, r.msg);
  r = await tryPaste('50 30 20');
  rec('paste single line space-separated', /3 giải/.test(r.msg) && r.errs.length === 0, r.msg);
  r = await tryPaste('$1,200\n$600\n$200');
  rec('paste amounts with thousands comma (multi-line)', /3 giải/.test(r.msg) && /1st 60\.0%/.test(r.prev), r.msg + ' | ' + r.prev);
  r = await tryPaste('$1,200, $600, $200');
  rec('paste amounts with thousands comma (single line)', /3 giải/.test(r.msg) && /1st 60\.0%/.test(r.prev), r.msg + ' | ' + r.prev);
  r = await tryPaste('1. 50,5%\n2. 30%\n3. 19,5%');
  rec('paste decimal comma "50,5%" (vi-VN)', /1st 50\.5%/.test(r.prev), r.msg + ' | ' + r.prev);
  r = await tryPaste('1. 12.000.000 đ\n2. 6.000.000 đ\n3. 2.000.000 đ');
  rec('paste vi-VN amounts "12.000.000 đ"', /3 giải/.test(r.msg) && /1st 60\.0%/.test(r.prev), r.msg + ' | ' + r.prev + ' | ' + r.errs.join('; '));
  r = await tryPaste('1: 30%\n2: 20%\n3: 15%\n4-5: 10%\n6-9: 3.75%');
  rec('paste with place ranges "4-5: 10%" expands to 9 places', /9 giải/.test(r.msg), r.msg + ' | ' + r.prev);
  r = await tryPaste('20%\n50%\n30%');
  rec('paste increasing table -> "giảm dần" error, Save disabled', r.errs.includes('Giải thưởng phải giảm dần theo thứ hạng') && await saveBtn.isDisabled(), r.errs.join('; '));
  r = await tryPaste('abc');
  rec('paste junk -> Vietnamese error, Save disabled', r.errs.some((e) => e.startsWith('Không đọc được số')) && await saveBtn.isDisabled(), r.errs.join('; '));
  r = await tryPaste(Array.from({ length: 300 }, () => '1').join('\n'));
  rec('paste 300 places > 237 players -> error', r.errs.includes('Số giải trả thưởng không được nhiều hơn số người chơi'), r.errs.join('; '));
  r = await tryPaste('');
  rec('clearing paste -> no paste error', !r.errs.some((e) => e.startsWith('Không đọc')), r.errs.join('; '));

  // ---- satellite + custom payouts
  await drawer.getByLabel('Loại giải').selectOption('satellite');
  rec('satellite: payout preset satellite, seats default', (await drawer.getByLabel('Trả thưởng').inputValue()) === 'satellite' && (await drawer.getByLabel('Số ghế (seat)').inputValue()) === '24', await drawer.getByLabel('Số ghế (seat)').inputValue());
  await drawer.getByLabel('Số ghế (seat)').fill('237');
  rec('satellite: seats == field -> error', (await errList()).includes('Số ghế satellite phải ít hơn số người chơi'), (await errList()).join('; '));
  await drawer.getByLabel('Số ghế (seat)').fill('10');
  rec('satellite: 10 seats valid, preview 10 giải', (await errList()).length === 0 && /^10 giải/.test(await preview()), await preview());
  await drawer.getByLabel('Trả thưởng').selectOption('custom');
  await paste.fill('1\n1\n1\n1\n1\n1\n1\n1\n1\n1');
  const satCustomErrs = await errList();
  rec('satellite + custom pasted 10 equal seats can be saved', satCustomErrs.length === 0 && !(await saveBtn.isDisabled()),
    `errors: ${satCustomErrs.join('; ') || '(none)'}; seats input visible: ${await drawer.getByLabel('Số ghế (seat)').count()}`);
  await drawer.getByLabel('Loại giải').selectOption('freezeout');

  // ---- other validation messages
  await fld(drawer, 'Ante').selectOption('bb');
  await drawer.getByLabel('Mức ante (bb)').fill('3');
  rec('ante 3bb -> error', (await errList()).includes('Mức ante phải lớn hơn 0 và không quá 2bb'));
  await drawer.getByLabel('Mức ante (bb)').fill('1');
  await drawer.getByLabel('Open size (bb)').fill('6');
  rec('open 6bb -> error', (await errList()).includes('Open size phải từ 2bb đến 5bb'));
  await drawer.getByLabel('Open size (bb)').fill('');
  rec('open empty -> error', (await errList()).includes('Open size phải từ 2bb đến 5bb'));
  // typing a decimal key by key into a controlled number input
  await drawer.getByLabel('Open size (bb)').click();
  await drawer.getByLabel('Open size (bb)').press('Control+a');
  await page.keyboard.type('2.5');
  rec('open size typed "2.5" key by key keeps 2.5', (await drawer.getByLabel('Open size (bb)').inputValue()) === '2.5', await drawer.getByLabel('Open size (bb)').inputValue());
  const stacks = drawer.getByLabel(/Stack từng ghế/);
  await stacks.fill('20, abc');
  rec('stacks non-number -> error', (await errList()).includes('Stack phải là số (bb), cách nhau bởi dấu phẩy'));
  await stacks.fill('20');
  rec('single stack -> error', (await errList()).includes('Cần ít nhất 2 stack'));
  await stacks.fill('20, 0');
  rec('zero stack -> error', (await errList()).includes('Mỗi stack phải là số bb lớn hơn 0'));
  await stacks.fill('20, 30');
  await drawer.getByLabel('Loại giải').selectOption('pko');
  await drawer.getByLabel('Bounty (% buy-in)').fill('100');
  rec('bounty 100% -> error', (await errList()).includes('Tỉ lệ bounty phải nhỏ hơn 100% buy-in'));
  await drawer.getByLabel('Bounty (% buy-in)').fill('50');
  await drawer.getByLabel('Cộng vào đầu mình (%)').fill('150');
  rec('progressive 150% -> error', (await errList()).includes('Phần bounty cộng vào đầu mình phải từ 0 đến 100%'));
  await drawer.getByLabel('Cộng vào đầu mình (%)').fill('50');
  rec('all fixed -> valid', (await errList()).length === 0, (await errList()).join('; '));

  // ---- Cancel / Esc / backdrop discard edits
  await drawer.getByRole('button', { name: 'Huỷ' }).click();
  rec('Huỷ closes without saving', !(await drawer.isVisible()) && /GGPoker · 8-max · PKO · 1,000/.test(await btn.textContent()), await btn.textContent());
  await btn.click();
  await drawer.getByLabel('Số ghế mỗi bàn').selectOption('6');
  await drawer.getByLabel('Số ghế mỗi bàn').press('Escape');
  rec('Esc from a focused select closes, discards edit', !(await drawer.isVisible()) && /8-max/.test(await btn.textContent()));
  await btn.click();
  await page.mouse.click(10, 300);
  rec('backdrop click closes', !(await drawer.isVisible()));

  // ---- focus management / keyboard
  await btn.click();
  const focusInDrawer = await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
  rec('focus moves into dialog on open', focusInDrawer, 'activeElement=' + (await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60))));
  rec('dialog has aria-modal="true"', (await drawer.getAttribute('aria-modal')) === 'true', 'aria-modal=' + (await drawer.getAttribute('aria-modal')));
  // Tab cycling: does focus escape the dialog?
  let escaped = false;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')))) { escaped = true; break; }
  }
  rec('Tab focus stays inside dialog (focus trap)', !escaped);
  await page.keyboard.press('Escape');
  const backToBtn = await page.evaluate(() => document.activeElement?.classList.contains('settings-btn'));
  rec('focus returns to settings button after Esc', !!backToBtn, 'activeElement=' + (await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60))));

  // ---- drill shortcuts while drawer is open (T-6; rewritten on the tournament drill, B-67 removed the RFI drill)
  await page.locator('nav button', { hasText: 'Trainer' }).first().click();
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.waitForSelector('.dr-spot', { timeout: 60000 });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await btn.click(); // focus is now on the header button (outside the dialog)
  await page.keyboard.press('KeyS');
  await drawer.getByRole('button', { name: 'Huỷ' }).focus();
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(300);
  const fbWhileOpen = await page.locator('.dr-feedback').count();
  rec('S/F while drawer is open do not answer the drill behind it', fbWhileOpen === 0, `.dr-feedback count ${fbWhileOpen}`);
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('KeyF');
  const answered = await page.waitForSelector('.dr-feedback', { timeout: 10000 }).then(() => true, () => false);
  rec('F answers the drill again after the drawer closes', answered);

  // ---- persistence across reload of every field
  await btn.click();
  await drawer.getByLabel('Site preset').selectOption('wpt');
  await drawer.getByLabel('Số ghế mỗi bàn').selectOption('6');
  await drawer.getByLabel('Loại giải').selectOption('ko');
  await drawer.getByLabel('Tốc độ').selectOption('hyper');
  await fld(drawer, 'Số người chơi').selectOption('custom');
  await drawer.getByLabel('Nhập số người').fill('777');
  await drawer.getByLabel('Trả thưởng').selectOption('winnerHeavy');
  await drawer.getByLabel('Giai đoạn').selectOption('ftBubble');
  await drawer.getByLabel(/Stack từng ghế/).fill('12.5, 40, 25');
  await drawer.getByLabel('Open size (bb)').fill('2.3');
  await drawer.getByLabel('SB').selectOption('limpRaise');
  const before = await page.evaluate(() => 1);
  await saveBtn.click();
  const status = await page.locator('header span.small.ok').textContent().catch(() => '');
  rec('save shows local status message', /Đã lưu trên máy này/.test(status), status);
  await page.reload();
  await btn.click();
  const vals = {
    site: await drawer.getByLabel('Site preset').inputValue(), table: await drawer.getByLabel('Số ghế mỗi bàn').inputValue(),
    ev: await drawer.getByLabel('Loại giải').inputValue(), speed: await drawer.getByLabel('Tốc độ').inputValue(),
    field: await drawer.getByLabel('Nhập số người').inputValue(), payout: await drawer.getByLabel('Trả thưởng').inputValue(),
    stage: await drawer.getByLabel('Giai đoạn').inputValue(), stacks: await drawer.getByLabel(/Stack từng ghế/).inputValue(),
    open: await drawer.getByLabel('Open size (bb)').inputValue(), sb: await drawer.getByLabel('SB').inputValue(),
    progressive: await drawer.getByLabel('Cộng vào đầu mình (%)').inputValue(),
  };
  const exp = { site: 'wpt', table: '6', ev: 'ko', speed: 'hyper', field: '777', payout: 'winnerHeavy', stage: 'ftBubble', stacks: '12.5, 40, 25', open: '2.3', sb: 'limpRaise', progressive: '0' };
  rec('all fields persist across reload', JSON.stringify(vals) === JSON.stringify(exp), JSON.stringify(vals));
  rec('header after reload', /WPT · 6-max · KO · 777 người/.test(await btn.textContent()), await btn.textContent());
  await page.keyboard.press('Escape');
  // persisted payouts with custom paste survive reload
  await btn.click();
  await drawer.getByLabel('Trả thưởng').selectOption('custom');
  await drawer.getByLabel(/Dán bảng trả thưởng/).fill('60\n40');
  await saveBtn.click();
  await page.reload();
  await btn.click();
  rec('custom payouts persist (preview 2 giải 60/40)', /^2 giải · 1st 60\.0% · 2nd 40\.0%/.test(await preview()), await preview());
  rec('custom payout textarea after reload', true, `textarea="${await drawer.getByLabel(/Dán bảng trả thưởng/).inputValue()}" (pasted text not restored)`);
  await drawer.getByRole('button', { name: /Mặc định/ }).click();
  rec('"Mặc định" resets to GG default', (await drawer.getByLabel('Site preset').inputValue()) === 'gg' && (await errList()).length === 0);
  await saveBtn.click();

  // ---- storage edge cases
  await page.evaluate(() => localStorage.setItem('gto.tournamentSettings:anon', 'not json'));
  await page.reload();
  rec('garbage localStorage -> default, no crash', /GGPoker · 8-max · PKO/.test(await btn.textContent()));
  await page.evaluate(() => localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify({ v: 2, settings: {} })));
  await page.reload();
  rec('future version -> default', /GGPoker/.test(await btn.textContent()));

  rec('no pageerror / console errors (desktop)', errors.length === 0, errors.join(' | '));

  // ---- mobile 390px
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mp = await m.newPage();
  const merr = [];
  mp.on('pageerror', (e) => merr.push(e.message));
  await mp.goto(BASE);
  const sw = await mp.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  rec('mobile: no horizontal page overflow (header)', sw[0] <= sw[1], `scrollWidth ${sw[0]} vs ${sw[1]}`);
  await mp.screenshot({ path: SHOTS + '/b1-mobile-header.png' });
  await mp.locator('button.settings-btn').tap();
  const md = mp.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const box = await md.boundingBox();
  rec('mobile: drawer fills width (390px)', box && Math.round(box.width) === 390 && box.x === 0, JSON.stringify(box));
  const over = await md.evaluate((el) => {
    const bad = [];
    for (const n of el.querySelectorAll('select,input,textarea,button')) { const r = n.getBoundingClientRect(); if (r.right > el.clientWidth + 1 || r.left < 0) bad.push(n.outerHTML.slice(0, 50) + ' right=' + Math.round(r.right)); }
    return { bad, sw: el.scrollWidth, cw: el.clientWidth };
  });
  rec('mobile: no control overflows the drawer', over.bad.length === 0 && over.sw <= over.cw, JSON.stringify(over));
  await mp.screenshot({ path: SHOTS + '/b1-mobile-drawer.png' });
  await md.getByLabel('Trả thưởng').selectOption('custom');
  await md.getByLabel('Loại giải').selectOption('pko');
  await md.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const saveBox = await md.getByRole('button', { name: 'Lưu' }).boundingBox();
  rec('mobile: Save reachable after scrolling the drawer', saveBox && saveBox.y + saveBox.height <= 844, JSON.stringify(saveBox));
  await mp.screenshot({ path: SHOTS + '/b1-mobile-drawer-bottom.png' });
  await md.getByRole('button', { name: 'Đóng' }).tap();
  rec('mobile: ✕ closes', !(await md.isVisible()));
  rec('mobile: no page errors', merr.length === 0, merr.join(' | '));

  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
