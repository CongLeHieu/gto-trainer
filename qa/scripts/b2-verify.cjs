// B-2 final verification: re-checks every tester / reviewer / poker-critic / performance finding in the browser.
// Usage: node qa/scripts/b2-verify.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS || '/tmp';
const results = [];
const rec = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const tab = (n) => page.locator('nav button', { hasText: n }).first().click();
  const rows = page.locator('.icm-table tbody tr:not(.muted)');
  const grp = page.locator('.icm-table tbody tr.muted');
  const status = async () => (await page.locator('.icm-status').textContent()) || '';
  const errs = async () => page.locator('.settings-errors li, .panel p.error').allTextContents();
  const waitIcm = async () => {
    await page.waitForTimeout(250);
    await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 60000 });
    await page.waitForTimeout(50);
  };
  const evPct = async () => page.locator('.icm-table td.eqc').allTextContents();
  const drawer = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const applySettings = async (fn) => { await page.locator('button.settings-btn').click(); await fn(drawer); await drawer.getByRole('button', { name: 'Lưu' }).click(); };
  const groupInfo = async () => (await grp.locator('td:first-child').allTextContents());
  const left = page.getByLabel('Số người còn lại');

  await tab('ICM');
  await page.waitForSelector('.bf-matrix', { timeout: 30000 });
  await waitIcm();

  // ---- R-1 / P-1 field groups presets
  let g = await groupInfo();
  const counts = g.map((t) => Number(t.match(/×([\d.]+)/)[1].replace(/\./g, '')));
  const nLeft = Number(await left.inputValue());
  // B-64 (FIX-2): groups merged by the approximate evaluation share one "(gộp, xấp xỉ)" row ("vừa + lớn" at GG 1000 mid).
  rec('P-1 default "real" field: 3 labelled groups ngắn/vừa/lớn (merged ones in one row)', /ngắn/.test(g[0]) && /vừa/.test(g.join(' ')) && /lớn/.test(g[g.length - 1])
    && (g.length === 3 || (g.length === 2 && /vừa \+ lớn \(gộp, xấp xỉ\)/.test(g[1]))), g.join(' | '));
  rec('P-1 group counts add up to players not at the table', counts.reduce((a, b) => a + b, 0) === nLeft - (await rows.count()), `${counts.join('+')} vs ${nLeft}-${await rows.count()}`);
  const evReal = (await evPct()).map(parseFloat);
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('avg');
  await waitIcm();
  rec('P-1 "đều nhau" mode: 1 group row + warning', (await grp.count()) === 1 && (await page.locator('.warn-note').count()) === 1, (await groupInfo()).join(' | '));
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('custom');
  await waitIcm();
  const nCustom = await page.locator('input[aria-label^="Số người nhóm"]').count();
  rec('P-1 "tự nhập": up to 3 group inputs, prefilled from preset, computes', nCustom === 3 && (await errs()).length === 0, `${nCustom} groups; errors ${(await errs()).join('; ')}`);
  // short-stack check: 1 short seat at table, uneven vs average field
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('real');
  await page.getByLabel('Stack ghế 1').fill('4');
  await waitIcm();
  const shortReal = parseFloat((await evPct())[0]);
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('avg');
  await waitIcm();
  const shortAvg = parseFloat((await evPct())[0]);
  rec('P-1 4bb seat: $EV with realistic field > with average field', shortReal > shortAvg, `real ${shortReal}% vs avg ${shortAvg}%`);
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('real');
  await page.getByLabel('Stack ghế 1').fill(String(evReal.length ? 25 : 25));
  await waitIcm();

  // ---- P-2 PKO cash vs head (B-61: the prefill is the stage's mean bounty, ≈ 1.41× at mid; set 1× explicitly)
  await page.getByLabel('Bounty ghế 1').fill('1');
  await waitIcm();
  const hdr = await page.locator('.icm-table thead').textContent();
  const r1 = page.locator('.icm-table tbody tr').first().locator('td.numc');
  rec('P-2 GG PKO default: cash 0.25 + head 0.25 for 1× bounty', /tiền ngay/.test(hdr) && /Cộng vào đầu bạn/.test(hdr) && (await r1.nth(3).textContent()) === '0.25' && (await r1.nth(4).textContent()) === '0.25');
  await page.getByLabel('Bounty ghế 1').fill('2');
  rec('P-2 2× bounty: 0.50 cash + 0.50 head', (await r1.nth(3).textContent()) === '0.50' && (await r1.nth(4).textContent()) === '0.50', `${await r1.nth(3).textContent()} / ${await r1.nth(4).textContent()}`);
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('wpt'); await d.getByLabel('Loại giải').selectOption('ko'); });
  await waitIcm();
  const hdrKo = await page.locator('.icm-table thead').textContent();
  rec('P-2 plain KO: bounty cash column, no "cộng vào đầu" column, 1× = all cash', /tiền ngay/.test(hdrKo) && !/Cộng vào đầu/.test(hdrKo), `${hdrKo} | row1 cash ${await r1.nth(3).textContent()}`);
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('stars'); });
  await waitIcm();
  rec('P-2 freezeout: no bounty columns', !/tiền ngay|Bounty/.test(await page.locator('.icm-table thead').textContent()));
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('gg'); });
  await waitIcm();

  // ---- R-3 players left capped by entries
  // QA-1 (FIX-2): read the field size from the ICM tab's text anywhere in <main> (the first .panel is another panel
  // since UX-1); never fill("NaN").
  const entryText = page.locator('main').getByText(/\([\d.]+ entry/).first();
  const fs = (await entryText.count()) ? (await entryText.textContent()).match(/\(([\d.]+) entry/) : null;
  const fieldSize = fs ? Number(fs[1].replace(/\./g, '')) : NaN;
  if (!Number.isInteger(fieldSize)) rec('R-3 field size read from the ICM tab', false, 'field size not found');
  else {
    await left.fill(String(fieldSize + 1));
    rec('R-3 players left = entries + 1 -> error', (await errs()).some((e) => /tối đa .*số entry/.test(e)) && (await page.locator('.bf-matrix').count()) === 0, `${fieldSize + 1}: ${(await errs()).join('; ')}`);
    await left.fill(String(fieldSize));
    await waitIcm();
    rec('R-3 players left = entries -> computes', (await errs()).length === 0 && /Prize pool/.test(await status()), await status());
  }
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.locator('xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="Số người chơi"]').locator('select').first().selectOption('10000'); });
  await waitIcm();
  await left.fill('10001');
  rec('R-3 cap follows settings (10000 entries)', (await errs()).some((e) => /tối đa 10\.000/.test(e)), (await errs()).join('; '));
  await left.fill('10000');
  await waitIcm();
  rec('R-3 10000 left of 10000: computes', (await errs()).length === 0, (await status()));
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.locator('xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="Số người chơi"]').locator('select').first().selectOption('1000'); });
  await waitIcm();

  // ---- T-1 / R-4 huge stacks (two 1e308), T-2 tiny
  await page.getByLabel('Stack ghế 1').fill('1e308');
  await page.getByLabel('Stack ghế 2').fill('1e308');
  await waitIcm();
  let ev = await evPct();
  let chip = await page.locator('.icm-table tbody tr td.numc:nth-of-type(1)').allTextContents();
  rec('T-1 two stacks of 1e308: no NaN/Infinity, seats 1 and 2 equal', !ev.concat(chip).some((x) => /NaN|Infinity/.test(x)) && ev[0] === ev[1] && (await errs()).length === 0, `$EV ${ev.slice(0, 3).join(' / ')}; errors ${(await errs()).join('; ')}`);
  const bfTxt = await page.locator('.bf-matrix tbody td').allTextContents();
  rec('T-1 matrix shows no NaN', !bfTxt.some((t) => /NaN|Infinity/.test(t)), [...new Set(bfTxt)].join(','));
  await page.getByLabel('Stack ghế 1').fill('1e-320');
  await page.getByLabel('Stack ghế 2').fill('1e-320');
  await waitIcm();
  ev = await evPct();
  rec('T-2 two denormal stacks: no NaN/Infinity, results shown', ev.length > 0 && !ev.some((x) => /NaN|Infinity/.test(x)) && (await errs()).length === 0, `$EV ${ev.slice(0, 3).join(' / ')}; errors ${(await errs()).join('; ')}`);
  await page.getByLabel('Stack ghế 1').fill('25');
  await page.getByLabel('Stack ghế 2').fill('25');
  await waitIcm();

  // ---- P-4 BF display "> 100" / "∞" (GG satellite bubble: 101 left, 100 seats)
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Loại giải').selectOption('satellite'); await d.getByLabel('Giai đoạn').selectOption('bubble'); });
  await waitIcm();
  let shownSat = [...new Set((await page.locator('.bf-matrix tbody td').allTextContents()).filter(Boolean))];
  rec('P-4 satellite bubble prefill: equal stacks show "> 100"', shownSat.includes('> 100'), shownSat.join(','));
  while ((await rows.count()) > 3) await page.getByLabel(`Xoá ghế ${await rows.count()}`).click();
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('avg');
  await page.getByLabel('Stack ghế 1').fill('100');
  await page.getByLabel('Stack ghế 2').fill('100');
  const sweep = [];
  for (const s3 of ['10', '0.0001', '1e-8']) {
    await page.getByLabel('Stack ghế 3').fill(s3); await waitIcm();
    const c = (await page.locator('.bf-matrix tbody td').evaluateAll((tds) => tds.map((t) => [t.textContent, t.title]))).find((x) => /Ghế 1 all-in với ghế 2:/.test(x[1]));
    sweep.push(c);
  }
  rec('P-4 near-locked seat: cell "∞", tooltip has exact BF + "chắc vé / chắc thưởng"', sweep.every((c) => c && c[0] === '∞' && /BF ([\d.]+|∞) — thắng gần như không thêm \$EV \(đã gần như chắc vé \/ chắc thưởng\)/.test(c[1])), sweep.map((c) => c && `${c[0]} | ${c[1].slice(0, 60)}`).join(' || '));
  shownSat = [...new Set((await page.locator('.bf-matrix tbody td').allTextContents()).filter(Boolean))];
  rec('P-4 no raw huge numbers in cells', shownSat.every((t) => t === '> 100' || t === '∞' || t === '—' || t.length <= 6), shownSat.join(','));
  await page.screenshot({ path: SHOTS + '/b2-verify-bf.png', fullPage: true });
  await applySettings(async (d) => { await d.getByLabel('Site preset').selectOption('gg'); });
  await waitIcm();
  while ((await rows.count()) > 3) await page.getByLabel(`Xoá ghế ${await rows.count()}`).click();
  await page.getByLabel('Stack ghế 1').fill('1000');

  // ---- unit toggle display-only (no recompute, no $EV change)
  await page.getByLabel('Stack ghế 3').fill('5');
  await waitIcm();
  const evBefore = (await evPct()).join();
  let sawBusy = false;
  const watcher = page.evaluate(() => new Promise((res) => { let b = false; const o = new MutationObserver(() => { if (/Đang tính/.test(document.querySelector('.icm-status')?.textContent || '')) b = true; }); o.observe(document.body, { subtree: true, childList: true, characterData: true }); setTimeout(() => { o.disconnect(); res(b); }, 800); }));
  await page.getByLabel('Đơn vị stack').selectOption('chips');
  sawBusy = await watcher;
  rec('unit bb->chips: no recompute, $EV identical', !sawBusy && (await evPct()).join() === evBefore, `busy ${sawBusy}`);
  rec('unit chips display: 1000bb shown as 1000000 (1bb=1000)', (await page.getByLabel('Stack ghế 1').inputValue()) === '1000000', await page.getByLabel('Stack ghế 1').inputValue());
  await page.getByLabel('Stack ghế 1').fill('12345678');
  await waitIcm();
  const evChip = (await evPct()).join();
  await page.getByLabel('Đơn vị stack').selectOption('bb');
  await page.getByLabel('Đơn vị stack').selectOption('chips');
  rec('unit round trip keeps chip-typed value exactly', (await page.getByLabel('Stack ghế 1').inputValue()) === '12345678' && (await evPct()).join() === evChip, await page.getByLabel('Stack ghế 1').inputValue());
  await page.getByLabel('Số chip của 1bb').fill('2000');
  await waitIcm();
  rec('changing 1bb with a chip-typed stack changes that stack in bb ($EV changes)', (await evPct()).join() !== evChip, '');
  await page.getByLabel('Số chip của 1bb').fill('1000');
  await page.getByLabel('Đơn vị stack').selectOption('bb');
  await page.getByLabel('Stack ghế 1').fill('1000');

  // ---- T-3 focus after delete (mouse click)
  await page.getByRole('button', { name: '+ Ghế' }).click();
  await page.getByRole('button', { name: '+ Ghế' }).click();
  await page.getByLabel('Xoá ghế 2').click();
  let f = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName);
  rec('T-3 click delete seat 2 -> focus on the × of the row that moved up', f === 'Xoá ghế 2', f);
  await page.getByLabel(`Xoá ghế ${await rows.count()}`).click();
  f = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName);
  rec('T-3 delete last seat -> focus on previous row ×', f === `Xoá ghế ${await rows.count()}`, f);
  await page.getByLabel('Xoá ghế 1').click();
  f = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent);
  rec('T-3 delete down to 2 seats (× hidden) -> focus on "+ Ghế"', /\+ Ghế/.test(f), f);

  // ---- edits survive tab switch (all form fields)
  await page.getByLabel('Đơn vị stack').selectOption('chips');
  await page.getByLabel('Số chip của 1bb').fill('400');
  await left.fill('50');
  await page.getByLabel('Phân bố stack ngoài bàn').selectOption('custom');
  await page.getByLabel('Ghế 2 là bạn').check();
  await page.getByLabel('Stack ghế 1').fill('7777');
  await waitIcm();
  const snap = async () => JSON.stringify([await page.getByLabel('Đơn vị stack').inputValue(), await page.getByLabel('Số chip của 1bb').inputValue(), await left.inputValue(),
    await page.getByLabel('Phân bố stack ngoài bàn').inputValue(), await page.getByLabel('Ghế 2 là bạn').isChecked(), await page.getByLabel('Stack ghế 1').inputValue(), await rows.count(), await evPct()]);
  const before = await snap();
  for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold 8–9 người']) { await tab(t); await page.waitForTimeout(150); }
  await tab('ICM');
  await page.waitForSelector('.icm-table');
  await waitIcm();
  const after = await snap();
  rec('edits (unit, 1bb, left, field mode, hero, stack, seats) survive switching through every tab', before === after, `${before} vs ${after}`);
  await page.reload();
  await tab('ICM'); await page.waitForSelector('.icm-table');
  rec('info: after page reload the form (in-memory cache) resets to the prefill', true, `stack1 = ${await page.getByLabel('Stack ghế 1').inputValue()}`);

  rec('desktop: no pageerror / console errors', errors.length === 0, errors.join(' | '));

  // ---- mobile 390px: touch targets & overflow on ICM and other tabs
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mp = await m.newPage();
  const merr = [];
  mp.on('pageerror', (e) => merr.push(e.message));
  mp.on('console', (x) => { if (x.type() === 'error') merr.push(x.text()); });
  await mp.goto(BASE);
  await mp.locator('nav button', { hasText: 'ICM' }).tap();
  await mp.waitForSelector('.bf-matrix', { timeout: 30000 });
  const sizes = await mp.evaluate(() => [...document.querySelectorAll('.icm-table input[type=radio], .seat-del, .icm-table + * button, .panel button, .panel select')]
    .map((n) => { const r = n.getBoundingClientRect(); return [n.getAttribute('aria-label') || n.textContent.trim(), Math.round(r.width), Math.round(r.height)]; }));
  const radio = sizes.find((s) => /là bạn/.test(s[0]));
  const del = sizes.find((s) => /Xoá ghế/.test(s[0]));
  rec('T-4 mobile (pointer coarse): radio ≥ 24px, × ≥ 32px', radio && radio[1] >= 24 && radio[2] >= 24 && del && del[1] >= 32 && del[2] >= 32, JSON.stringify([radio, del]));
  const small = sizes.filter(([, w, h]) => w > 0 && (w < 24 || h < 24));
  rec('T-4 mobile: no ICM panel control < 24px', small.length === 0, JSON.stringify(small.slice(0, 5)));
  const ow = await mp.evaluate(() => document.documentElement.scrollWidth);
  rec('mobile ICM: no page horizontal overflow', ow <= 390, `scrollWidth ${ow}`);
  await mp.getByLabel('Xoá ghế 2').tap();
  const mf = await mp.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName);
  rec('mobile: tap delete keeps focus on a control', mf !== 'BODY', mf);
  await mp.screenshot({ path: SHOTS + '/b2-verify-mobile.png', fullPage: true });
  rec('mobile: no page errors', merr.length === 0, merr.join(' | '));

  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
