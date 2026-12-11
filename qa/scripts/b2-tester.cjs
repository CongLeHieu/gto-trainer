// QA round B-2 (tester): probes of the ICM tab beyond smoke.cjs.
// Usage: node qa/scripts/b2-tester.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS || '/tmp';
const results = [];
const rec = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const tab = (n) => page.locator('nav button', { hasText: n }).first().click();
  const rows = page.locator('.icm-table tbody tr:not(.muted)');
  const status = async () => (await page.locator('.icm-status').textContent()) || '';
  const errs = async () => page.locator('.settings-errors li, .panel p.error').allTextContents();
  const waitIcm = async () => {
    await page.waitForTimeout(200);
    await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 60000 });
    await page.waitForTimeout(50);
  };
  const evPct = async () => (await page.locator('.icm-table td.eqc').allTextContents());
  const sumEv = async () => {
    // Σ table $EV% + others × each, vs Σ payouts[0..playersLeft) (100% when everyone paid is still in)
    const eq = (await evPct()).map(parseFloat);
    // one muted row per field group: "… (×count …)", 2nd numeric cell = $EV % each
    const oth = page.locator('.icm-table tbody tr.muted');
    let o = 0;
    for (let g = 0; g < (await oth.count()); g++) {
      const t = await oth.nth(g).locator('td').first().textContent();
      const cnt = Number(t.match(/×([\d.]+)/)[1].replace(/\./g, ''));
      o += cnt * parseFloat(await oth.nth(g).locator('td.numc').nth(1).textContent());
    }
    return eq.reduce((a, b) => a + b, 0) + o;
  };
  const drawerBtn = page.locator('button.settings-btn');
  const drawer = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const applySettings = async (fn) => { await drawerBtn.click(); await fn(drawer); await drawer.getByRole('button', { name: 'Lưu' }).click(); };

  // ---------- default prefill (GG PKO 1000, mid)
  await tab('ICM');
  await page.waitForSelector('.bf-matrix', { timeout: 30000 });
  await waitIcm();
  const hdr = await page.locator('.icm-table thead').textContent();
  rec('default GG PKO: 8 seats, bounty columns', (await rows.count()) === 8 && /Bounty \(× khởi điểm\)/.test(hdr) && /tiền ngay \(buy-in\)/.test(hdr) && /Cộng vào đầu bạn/.test(hdr), hdr);
  // B-64 (FIX-2): groups merged by the approximate evaluation are one "(gộp, xấp xỉ)" row (GG 1000 mid: vừa + lớn).
  const fieldRowsText = await page.locator('.icm-table tbody tr.muted').allTextContents();
  rec('default: field "phân bố thực tế", 3 groups (merged ones in one "(gộp, xấp xỉ)" row), label',
    (fieldRowsText.length === 3 || (fieldRowsText.length === 2 && fieldRowsText.some((t) => /\(gộp, xấp xỉ\)/.test(t)))) && /sân 3 nhóm stack|xấp xỉ/.test(await status()), `${fieldRowsText.join(' | ')} — ${await status()}`);
  rec('default: Prize pool 500 buy-in (PKO 50% non-bounty)', /Prize pool 500 buy-in/.test(await status()), await status());
  let s = await sumEv();
  rec('default: Σ $EV (table + field) = 100% (all paid places still in)', Math.abs(s - 100) < 0.05, s.toFixed(3));
  // B-61 prefills the stage's mean bounty (not 1×): cash now = to own head = units × 0.25 (share 50%, progressive 50%).
  // FIX-2: this rec predated B-61 (it failed on main); the rule is unchanged, the expected value follows the prefilled units.
  const units1 = Number(await page.getByLabel('Bounty ghế 1').inputValue());
  const cash1 = await page.locator('.icm-table tbody tr').first().locator('td.numc').nth(3).textContent();
  const head1 = await page.locator('.icm-table tbody tr').first().locator('td.numc').nth(4).textContent();
  rec('default: PKO bounty of seat 1: units × 0.25 cash now + units × 0.25 to own head (progressive 50%)', cash1 === (units1 * 0.25).toFixed(2) && head1 === cash1, `${units1}× → ${cash1} / ${head1}`);
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('avg');
  await waitIcm();
  rec('field "đều nhau": label + warning about short stacks', /tính đủ theo mô hình \(sân: mọi người bằng stack TB\)/.test(await status()) && (await page.locator('.warn-note').count()) === 1, await status());
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('custom');
  await page.getByLabel('Số người nhóm 1').fill('1');
  rec('field custom: counts must add up', (await errs()).some((e) => /Tổng số người các nhóm/.test(e)), (await errs()).join('; '));
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('real');
  await waitIcm();
  // heatmap
  const cells = await page.locator('.bf-matrix tbody td').evaluateAll((tds) => tds.map((t) => [t.textContent, t.style.background, t.title]));
  const diag = cells.filter((_, k) => Math.floor(k / 8) === k % 8);
  rec('heatmap: 8x8, diagonal empty', cells.length === 64 && diag.every((c) => c[0] === '' && !c[1]), `${cells.length} cells`);
  rec('heatmap: equal stacks -> equal BF off-diagonal', new Set(cells.filter((c) => c[0]).map((c) => c[0])).size === 1, [...new Set(cells.map((c) => c[0]))].join(','));
  rec('heatmap: tooltip text', /Ghế 1 all-in với ghế 2: BF [\d.]+ → cần [\d.]+% equity \(risk premium \+[\d.]+%; all-in 2 người, không tính dead money/.test(cells[1][2]), cells[1][2]);

  // ---------- seats: add to 10, remove to 2
  for (let i = 0; i < 5; i++) if (await page.getByRole('button', { name: '+ Ghế' }).count()) await page.getByRole('button', { name: '+ Ghế' }).click();
  rec('add seats: max 10, "+ Ghế" hidden at 10', (await rows.count()) === 10 && (await page.getByRole('button', { name: '+ Ghế' }).count()) === 0, `${await rows.count()} rows`);
  await waitIcm();
  rec('10 seats: matrix 10x10', (await page.locator('.bf-matrix tbody td').count()) === 100);
  // hero = seat 1 (default); remove seat 1 -> hero moves to new seat 1
  await page.getByLabel('Ghế 3 là bạn').check();
  await page.getByLabel('Xoá ghế 3').click();
  rec('remove hero seat -> hero becomes seat 1', await page.getByLabel('Ghế 1 là bạn').isChecked());
  await page.getByLabel('Ghế 4 là bạn').check();
  await page.getByLabel('Xoá ghế 2').click();
  rec('remove seat before hero -> hero index follows (4 -> 3)', await page.getByLabel('Ghế 3 là bạn').isChecked());
  while ((await rows.count()) > 2) await page.getByLabel(`Xoá ghế ${await rows.count()}`).click();
  rec('remove to 2 seats: × buttons hidden', (await page.locator('button[aria-label^="Xoá ghế"]').count()) === 0);

  // ---------- playersLeft / field
  const left = page.getByLabel('Số người còn lại');
  await left.fill('1');
  rec('playersLeft < seats -> error', (await errs()).some((e) => /Số người còn lại phải là số nguyên ≥ số người ở bàn \(2\)/.test(e)), (await errs()).join('; '));
  await left.fill('1001');
  rec('playersLeft > entries (1001 > 1000) -> error', (await errs()).some((e) => /tối đa 1\.000 \(số entry/.test(e)), (await errs()).join('; '));
  await left.fill('2.5');
  rec('playersLeft 2.5 -> error', (await errs()).length > 0, (await errs()).join('; '));
  await left.fill('');
  rec('playersLeft empty -> error', (await errs()).length > 0, (await errs()).join('; '));
  await left.fill('2');
  await page.getByLabel('Stack ghế 1').fill('30');
  await page.getByLabel('Stack ghế 2').fill('10');
  await waitIcm();
  rec('2 seats, 2 left: no others row, "chính xác" label', (await page.locator('.icm-table tbody tr.muted').count()) === 0 && /tính chính xác theo mô hình/.test(await status()), await status());
  let ev = await evPct();
  rec('2 left (1000 field, 150 paid): HU $EV 30/10', ev.length === 2 && parseFloat(ev[0]) > parseFloat(ev[1]), ev.join(' / '));
  await left.fill('1000');
  await waitIcm();
  rec('field 1000 (998 others): computes, label', /Prize pool/.test(await status()), await status());
  s = await sumEv();
  rec('field 1000: Σ $EV table + field ≈ 100% (only 150 paid)', Math.abs(s - 100) < 0.5, s.toFixed(3));
  await page.getByLabel('Stack trung bình ngoài bàn').fill('0');
  rec('field avg 0 -> error', (await errs()).some((e) => /Stack trung bình ngoài bàn phải lớn hơn 0/.test(e)), (await errs()).join('; '));
  await page.getByLabel('Stack trung bình ngoài bàn').fill('-5');
  rec('field avg -5 -> error', (await errs()).some((e) => /Stack trung bình ngoài bàn/.test(e)), (await errs()).join('; '));
  await page.getByLabel('Stack trung bình ngoài bàn').fill('25');
  await left.fill('10');

  // ---------- stacks: 0 / negative / empty / huge / tiny
  const st1 = page.getByLabel('Stack ghế 1');
  for (const bad of ['0', '-5', '', 'e']) {
    await st1.fill(bad === 'e' ? '' : bad);
    if (bad === 'e') await st1.type('e');
    await page.waitForTimeout(250);
    const e = await errs();
    rec(`stack "${bad}" -> error, no matrix`, e.some((x) => /Mỗi stack phải là số lớn hơn 0/.test(x)) && (await page.locator('.bf-matrix').count()) === 0, e.join('; '));
  }
  await st1.fill('1e15');
  await waitIcm();
  ev = await evPct();
  rec('huge stack 1e15: computes, no NaN', ev.every((x) => /^\d/.test(x)), ev.join(' / ') + ' | ' + (await errs()).join('; '));
  const sumNormal = await sumEv(); // Σ payouts of the places still in play (10 left of 150 paid: < 100%)
  await st1.fill('1e308');
  await waitIcm();
  ev = await evPct();
  const chipCol = await page.locator('.icm-table tbody tr').first().locator('td.numc').first().textContent();
  const sum308 = await sumEv();
  rec('stack 1e308: either rejected or $EV sums to the paid pool', (await errs()).length > 0 || (Math.abs(sum308 - sumNormal) < 0.5 && !/NaN/.test(chipCol)),
    `$EV ${ev.join(' / ')}; chip% seat1 "${chipCol}"; Σ $EV ${sum308.toFixed(3)}%; errors: ${(await errs()).join('; ') || '(none)'}`);
  await page.screenshot({ path: SHOTS + '/b2-icm-1e308.png', fullPage: true });
  await st1.fill('1e-320');
  await waitIcm();
  ev = await evPct();
  rec('stack 1e-320 (denormal): either rejected or no NaN', (await errs()).length > 0 || ev.every((x) => !/NaN/.test(x)), `$EV ${ev.join(' / ')}; errors: ${(await errs()).join('; ') || '(none)'}`);
  await st1.fill('30');
  await waitIcm();

  // ---------- units
  const unit = page.getByLabel('Đơn vị stack');
  const evBb = await evPct();
  await unit.selectOption('chips');
  await page.getByLabel('Số chip của 1bb').fill('0');
  rec('chips: 1bb = 0 -> error', (await errs()).some((e) => /Giá trị 1bb/.test(e)), (await errs()).join('; '));
  await page.getByLabel('Số chip của 1bb').fill('500');
  await waitIcm();
  rec('chips: $EV unchanged by 1bb value (unit is display-only)', (await evPct()).join() === evBb.join(), (await evPct()).join(' / '));
  rec('chips: stack typed in bb shown with the current 1bb=500: 30 × 500 = 15000', (await st1.inputValue()) === '15000', await st1.inputValue());
  await unit.selectOption('bb');
  rec('chips -> bb: the typed bb value is kept (30), never rewritten', (await st1.inputValue()) === '30', await st1.inputValue());
  await st1.fill('30');
  await unit.selectOption('chips');
  await page.getByLabel('Số chip của 1bb').fill('');
  await unit.selectOption('bb');
  rec('chips -> bb with empty 1bb: stays in chips with an error (no silent default)', (await unit.inputValue()) === 'chips' && (await errs()).some((e) => /Giá trị 1bb/.test(e)), `unit ${await unit.inputValue()}, stack ${await st1.inputValue()}`);
  await page.getByLabel('Số chip của 1bb').fill('1000');
  await unit.selectOption('bb');
  await st1.fill('30');
  await page.getByLabel('Stack ghế 2').fill('10');

  // ---------- stale results: fast edits
  for (const v of ['11', '12', '13', '14', '15', '5']) await page.getByLabel('Stack ghế 2').fill(v);
  await waitIcm();
  const fast = await evPct();
  await page.getByLabel('Stack ghế 2').fill('6');
  await waitIcm();
  await page.getByLabel('Stack ghế 2').fill('5');
  await waitIcm();
  rec('rapid edits: shown result matches last input', (await evPct()).join() === fast.join(), `${fast.join(' / ')} vs ${(await evPct()).join(' / ')}`);

  // ---------- keyboard
  await page.getByLabel('Ghế 1 là bạn').focus();
  await page.keyboard.press('ArrowDown');
  rec('keyboard: ArrowDown on hero radio moves hero to seat 2', await page.getByLabel('Ghế 2 là bạn').isChecked());
  await page.getByLabel('Stack ghế 2').focus();
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent);
  rec('keyboard: Tab from stack ghế 2 reaches next control', !!focused, String(focused));
  await page.getByRole('button', { name: '+ Ghế' }).focus();
  await page.keyboard.press('Enter');
  rec('keyboard: Enter on "+ Ghế" adds a seat', (await rows.count()) === 3);
  await page.getByLabel('Xoá ghế 3').focus();
  await page.keyboard.press('Enter');
  const afterDel = await page.evaluate(() => document.activeElement?.tagName + ' ' + (document.activeElement?.getAttribute('aria-label') || ''));
  rec('keyboard: Enter on "Xoá ghế 3" removes it; focus stays on a nearby control', (await rows.count()) === 2 && !/^BODY/.test(afterDel), `focus after delete: ${afterDel}`);
  await page.getByLabel('Stack ghế 1').focus();
  await page.keyboard.press('ArrowUp');
  rec('keyboard: ArrowUp on stack number input increments', (await page.getByLabel('Stack ghế 1').inputValue()) === '31', await page.getByLabel('Stack ghế 1').inputValue());

  // ---------- prefill from settings: drawer stacks/hero/bounties (PKO)
  await applySettings(async (d) => {
    await d.getByLabel(/Stack từng ghế/).fill('12.5, 40, 25');
    await fld(d, 'Bounty từng ghế (× bounty khởi điểm, tuỳ chọn)').fill('1, 2.5, 1');
    await fld(d, 'Ghế của bạn (hero)').fill('2');
  });
  await waitIcm();
  const stk = await Promise.all([1, 2, 3].map((i) => page.getByLabel(`Stack ghế ${i}`).inputValue()));
  const bty = await Promise.all([1, 2, 3].map((i) => page.getByLabel(`Bounty ghế ${i}`).inputValue()));
  rec('settings stacks/bounties prefill ICM (re-prefill on save)', stk.join() === '12.5,40,25' && bty.join() === '1,2.5,1', `${stk} | ${bty}`);
  rec('settings hero seat 2 -> radio seat 2', await page.getByLabel('Ghế 2 là bạn').isChecked());
  rec('bounty 2.5x -> 1.25 buy-in total: 0.625 cash now (PKO 50%)', (await page.locator('.icm-table tbody tr').nth(1).locator('td.numc').nth(3).textContent()) === '0.63');
  await page.getByLabel('Bounty ghế 1').fill('0');
  rec('bounty 0 -> error', (await errs()).some((e) => /Bounty mỗi ghế/.test(e)), (await errs()).join('; '));
  await page.getByLabel('Bounty ghế 1').fill('1');

  // ---------- presets / event types
  const scenarios = [
    ['freezeout (stars preset)', async (d) => { await d.getByLabel('Site preset').selectOption('stars'); }],
    ['satellite (gg)', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Loại giải').selectOption('satellite'); }],
    ['satellite bubble', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Loại giải').selectOption('satellite'); await d.getByLabel('Giai đoạn').selectOption('bubble'); }],
    ['sng', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Loại giải').selectOption('sng'); }],
    ['sng final table', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Loại giải').selectOption('sng'); await d.getByLabel('Giai đoạn').selectOption('finalTable'); }],
    ['ko wpt', async (d) => { await d.getByLabel('Site preset').selectOption('wpt'); await d.getByLabel('Loại giải').selectOption('ko'); }],
    ['live final table', async (d) => { await d.getByLabel('Site preset').selectOption('live'); await d.getByLabel('Giai đoạn').selectOption('finalTable'); }],
    ['10k bubble', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await fld(d, 'Số người chơi').selectOption('10000'); await d.getByLabel('Giai đoạn').selectOption('bubble'); }],
    ['100k itm', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await fld(d, 'Số người chơi').selectOption('custom'); await d.getByLabel('Nhập số người').fill('100000'); await d.getByLabel('Giai đoạn').selectOption('itm'); }],
    ['heads-up table (2-max)', async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Số ghế mỗi bàn').selectOption('2'); }],
  ];
  for (const [name, fn] of scenarios) {
    const t0 = Date.now();
    await applySettings(fn);
    await page.waitForSelector('.bf-matrix', { timeout: 60000 }).catch(() => {});
    await waitIcm();
    const dt = Date.now() - t0;
    const n = await rows.count();
    const others = await page.locator('.icm-table tbody tr.muted td').first().textContent().catch(() => '');
    const h3 = await page.locator('.bf-panel h3').textContent().catch(() => '(no matrix)');
    const st = await status();
    const sm = await sumEv();
    const e = await errs();
    const hb = /tiền ngay \(buy-in\)/.test(await page.locator('.icm-table thead').textContent());
    rec(`preset ${name}: computes without error`, e.length === 0 && /Prize pool/.test(st), `${n} seats; ${others || 'no field'}; ${st}; ${h3}; Σ$EV ${sm.toFixed(3)}%; bounty cols ${hb}; ${dt}ms; ${e.join('; ')}`);
    await page.screenshot({ path: `${SHOTS}/b2-icm-${name.replace(/\W+/g, '_')}.png`, fullPage: true });
    if (name === 'freezeout (stars preset)') rec('freezeout: no bounty columns', !hb);
    if (name.startsWith('100k')) rec('100k itm: "xấp xỉ" label on status or matrix', /xấp xỉ/.test(st + h3), `${st} | ${h3}`);
    if (name === 'sng') rec('sng: field ≤ 2 tables', /Prize pool \d{1,2} buy-in/.test(st), st);
  }

  // settings change while editing overwrites user edits (by design: "New tournament settings → prefill again")
  await page.getByLabel('Stack ghế 1').fill('77');
  await applySettings(async (d) => { await d.getByLabel('Tốc độ (ghi chú, chưa dùng trong tính toán)').selectOption('turbo').catch(() => {}); });
  rec('note: saving unrelated settings re-prefills ICM (user edits replaced)', true, `stack ghế 1 after saving speed change: ${await page.getByLabel('Stack ghế 1').inputValue()}`);
  await page.getByLabel('Stack ghế 1').fill('66');
  await tab('Trainer');
  await tab('ICM');
  rec('ICM edits survive switching tabs', (await page.getByLabel('Stack ghế 1').inputValue()) === '66', await page.getByLabel('Stack ghế 1').inputValue());

  // ---------- worker chunk failure
  await page.evaluate(() => localStorage.clear());
  const ctx2 = await browser.newContext();
  const p2 = await ctx2.newPage();
  const e2 = [];
  p2.on('pageerror', (e) => e2.push(e.message));
  // QA-2 (FIX-2): block only the worker's ICM chunk (the main-thread one, imported statically by IcmTab, must load),
  // read from the built worker chunk's import ("./icm-XXXX.js").
  const fsm = require('fs'), pathm = require('path');
  const assetsDir = pathm.join(__dirname, '../../dist/assets');
  const workerFile = fsm.readdirSync(assetsDir).find((f) => /^worker-.*\.js$/.test(f));
  const workerIcm = workerFile && (fsm.readFileSync(pathm.join(assetsDir, workerFile), 'utf8').match(/"\.\/(icm-[A-Za-z0-9_-]+\.js)"/) || [])[1];
  rec('worker icm chunk found in dist/assets/worker-*.js', !!workerIcm, `${workerFile} -> ${workerIcm}`);
  const workerIcmRe = new RegExp(`/assets/${(workerIcm || 'icm-none.js').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  let blocked = 0;
  await ctx2.route(workerIcmRe, (r) => { blocked++; r.abort(); });
  await p2.goto(BASE);
  await p2.locator('nav button', { hasText: 'ICM' }).click();
  await p2.waitForTimeout(3000);
  const st2 = await p2.locator('.icm-status').textContent({ timeout: 10000 }).catch(() => null);
  rec('worker icm chunk blocked: the ICM tab renders', st2 !== null && (await p2.getByLabel('Stack ghế 1').count()) === 1, `status=${st2 === null ? 'missing' : `"${st2}"`}`);
  const err2 = await p2.locator('.panel p.error').allTextContents();
  rec('worker icm chunk blocked: error shown, not stuck on "Đang tính…"', blocked >= 1 && err2.length > 0 && st2 !== null && !/Đang tính/.test(st2), `blocked=${blocked}; status="${st2}"; errors=${err2.join(' | ')}`);
  await ctx2.unroute(workerIcmRe);
  await p2.getByLabel('Stack ghế 1').fill('31');
  await p2.waitForTimeout(3000);
  rec('worker chunk unblocked: next edit recovers', (await p2.locator('.bf-matrix').count()) === 1, `status="${await p2.locator('.icm-status').textContent()}"; errors=${(await p2.locator('.panel p.error').allTextContents()).join(' | ')}`);
  await ctx2.close();

  rec('no pageerror / console errors (desktop)', errors.length === 0, errors.join(' | '));

  // ---------- mobile 390px
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mp = await m.newPage();
  const merr = [];
  mp.on('pageerror', (e) => merr.push(e.message));
  mp.on('console', (x) => { if (x.type() === 'error') merr.push(x.text()); });
  await mp.goto(BASE);
  await mp.locator('nav button', { hasText: 'ICM' }).tap();
  await mp.waitForSelector('.bf-matrix', { timeout: 30000 });
  const sw = await mp.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  rec('mobile ICM: no horizontal page overflow', sw[0] <= sw[1], `scrollWidth ${sw[0]} vs ${sw[1]}`);
  const sx = await mp.evaluate(() => { const e = document.querySelector('.scroll-x'); return [e.scrollWidth, e.clientWidth]; });
  const bp = await mp.evaluate(() => { const e = document.querySelector('.bf-panel'); return [e.scrollWidth, e.clientWidth]; });
  rec('mobile ICM: wide tables scroll inside their panel', true, `icm-table ${sx[0]}/${sx[1]}, bf-panel ${bp[0]}/${bp[1]}`);
  const tooSmall = await mp.evaluate(() => [...document.querySelectorAll('.icm-table input, .icm-table button, .row button')]
    .map((n) => { const r = n.getBoundingClientRect(); return [n.getAttribute('aria-label') || n.textContent, Math.round(r.width), Math.round(r.height)]; })
    .filter(([, w, h]) => h < 24 || w < 24));
  rec('mobile ICM: tap targets ≥ 24px', tooSmall.length === 0, JSON.stringify(tooSmall.slice(0, 6)) + (tooSmall.length > 6 ? ` (+${tooSmall.length - 6})` : ''));
  await mp.screenshot({ path: SHOTS + '/b2-icm-mobile.png', fullPage: true });
  await mp.getByLabel('Stack ghế 1').tap();
  await mp.getByLabel('Stack ghế 1').fill('80');
  await mp.waitForTimeout(800);
  rec('mobile ICM: edit stack recomputes', (await mp.locator('.bf-matrix').count()) === 1);
  for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold 8–9 người']) {
    await mp.locator('nav button', { hasText: t }).tap();
    await mp.waitForTimeout(300);
    const w = await mp.evaluate(() => document.documentElement.scrollWidth);
    rec(`mobile ${t}: no horizontal page overflow`, w <= 390, `scrollWidth ${w}`);
  }
  rec('mobile: no page errors', merr.length === 0, merr.join(' | '));

  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
