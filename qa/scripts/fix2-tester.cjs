// FIX-2 tester (B-67 cash removal, B-16/17, B-20/23, B-21/69, B-64, B-65, B-74b, perf F-3) in the browser.
// Usage: node qa/scripts/fix2-tester.cjs [baseUrl]   (expects `npx vite preview --port 4173`, or pass another base URL)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold 8–9 người', 'ICM'];
const CASH = [/(?<!min-)cash/i, /100bb/, /6-max 100/, /không có ante/];
const ALL_SEATED = /ICM không áp dụng: mọi người còn lại \(\d+\) đều có ghế \(\d+\) — mọi hành động có cùng \$EV\./;
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();

async function newPage(browser, viewport = { width: 1280, height: 800 }, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  const tag = `${viewport.width}`;
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag} console: ${m.text()}`); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return { ctx, page };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const blur = (page) => page.locator('body').click({ position: { x: 3, y: 3 } });
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')
  && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const cashHits = async (page, where) => {
  const txt = await page.evaluate(() => document.body.innerText);
  return CASH.filter((re) => re.test(txt)).map((re) => `${where}: ${re}`);
};

/** Opens the settings drawer, runs fn(drawer), saves. */
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}

(async () => {
  const browser = await chromium.launch();

  // ---------------- 1. B-67: no cash content (desktop and phone) ----------------
  for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { ctx, page } = await newPage(browser, vp);
    const W = vp.width;
    await page.waitForSelector('.dr-start');
    rec(`B-67 ${W}: Trainer renders the drill directly (h2 "Drill giải đấu", Cấp 1, Bắt đầu drill)`,
      /Drill giải đấu/.test(await page.locator('h2').first().textContent()) && /^Cấp 1/.test(await page.getByLabel('Độ khó').locator('option:checked').textContent())
        && (await page.getByRole('button', { name: 'Bắt đầu drill' }).count()) === 1);
    rec(`B-67 ${W}: no RFI / mode buttons, no "Chế độ luyện tập" group`,
      (await page.getByRole('button', { name: /RFI|Drill giải đấu \(push\/fold\)/ }).count()) === 0 && (await page.locator('[aria-label="Chế độ luyện tập"]').count()) === 0);
    const hits = [];
    for (const t of TABS) {
      await tab(page, t);
      await page.waitForTimeout(400);
      if (t === 'Study') {
        hits.push(...await cashHits(page, 'Study push/fold'));
        await page.getByRole('button', { name: 'Preflop 15–60bb (xấp xỉ)' }).click();
        await page.waitForTimeout(800);
        hits.push(...await cashHits(page, 'Study preflop'));
        await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
      } else if (t === 'Push/Fold 8–9 người') {
        for (const v of ['Nhiều người (theo thiết lập giải)', 'Heads-up (HU)', 'Nash chart']) {
          await page.getByRole('button', { name: v, exact: true }).click();
          await page.waitForTimeout(400);
          hits.push(...await cashHits(page, `Push/Fold ${v}`));
        }
        await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)', exact: true }).click();
      } else hits.push(...await cashHits(page, t));
    }
    rec(`B-67 ${W}: no cash copy on any tab / view`, hits.length === 0, hits.join(' | '));
    await ctx.close();
  }

  {
    const { ctx, page } = await newPage(browser);
    // Ranges: empty editor, paint + export.
    await tab(page, 'Ranges');
    const pct = async () => (await page.locator('p.muted.small', { hasText: '% combos' }).textContent()).match(/([\d.]+)% combos/)[1];
    const foot = await page.locator('p.muted.small', { hasText: '% combos' }).textContent();
    rec('B-67: Ranges starts empty, footnote without the cash text', (await pct()) === '0.0' && foot.trim() === '0.0% combos · kéo chuột để tô với tần suất brush.', foot);
    rec('B-67: Ranges hint points to the tournament ranges', (await page.getByText('Range giải đấu có sẵn: Study → Preflop 15–60bb và Push/Fold → Nash chart.').count()) === 1);
    await page.locator('.cell', { hasText: /^AA$/ }).click();
    await page.getByRole('button', { name: 'Export' }).click();
    rec('B-67: paint AA + Export', (await page.locator('textarea').inputValue()) === 'AA' && +(await pct()) > 0, await page.locator('textarea').inputValue());
    // HU copy.
    await tab(page, 'Push/Fold 8–9 người');
    await page.getByRole('button', { name: 'Heads-up (HU)', exact: true }).click();
    const hu = await page.locator('.panel p.muted.small').first().textContent();
    rec('B-67: HU copy (blind-only end of tournament, points to "Nhiều người")',
      /Heads-up cuối giải, chỉ có blind \(SB all-in hoặc fold, BB call hoặc fold\) — mô hình tham khảo; bàn có ante, ICM hoặc PKO: dùng "Nhiều người \(theo thiết lập giải\)"\./.test(hu)
        && !/không có ante/.test(hu) && /169×169/.test(hu), hu.slice(0, 200));
    // R on Trainer does nothing (with a spot shown).
    await tab(page, 'Trainer');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await spotReady(page);
    await blur(page);
    await page.keyboard.press('KeyR');
    await page.keyboard.press('Shift+KeyR');
    await page.waitForTimeout(300);
    rec('B-67: R does nothing on Trainer (drill uses S / C / F)', (await page.locator('.dr-feedback').count()) === 0);
    await ctx.close();
  }

  // ---------------- 2–3. B-16 / B-17: payout paste box ----------------
  {
    const { ctx, page } = await newPage(browser);
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    const save = d.getByRole('button', { name: 'Lưu' });
    const errs = () => d.locator('.settings-errors li').allTextContents();
    const preview = () => d.locator('.payout-preview').first().textContent();
    await fld(d, 'Trả thưởng').selectOption('custom');
    const paste = d.getByLabel(/Dán bảng trả thưởng/);
    await paste.fill('1. 70%\n2. 30%');
    rec('B-16: a valid paste → no error, Lưu enabled', (await errs()).length === 0 && !(await save.isDisabled()) && /^2 giải/.test(await preview()), await preview());
    await paste.fill('');
    rec('B-16: clearing the box → "Dán bảng trả thưởng hoặc chọn preset", Lưu disabled, preview keeps the last table',
      (await errs()).includes('Dán bảng trả thưởng hoặc chọn preset') && (await save.isDisabled()) && /^2 giải · 1st 70\.0% · 2nd 30\.0%/.test(await preview()), `${(await errs()).join('; ')} | ${await preview()}`);
    await paste.fill('1. 60%\n2. 30%\n3. 10%');
    rec('B-16: re-paste → error gone, Lưu enabled', (await errs()).length === 0 && !(await save.isDisabled()));
    await paste.fill('');
    await fld(d, 'Trả thưởng').selectOption('top15');
    rec('B-16: choosing a preset clears the error', (await errs()).length === 0 && !(await save.isDisabled()), (await errs()).join('; '));
    // B-17: a 0.001% place.
    await fld(d, 'Trả thưởng').selectOption('custom');
    await paste.fill('1. 60%\n2. 39.999%\n3. 0.001%');
    rec('B-17: preview shows "3rd <0.01%"', /3rd <0\.01%/.test(await preview()), await preview());
    // B-16 AC 3: custom started from a > 1,000-row table: empty box, muted hint, no error.
    await fld(d, 'Trả thưởng').selectOption('top15');
    await fld(d, 'Số người chơi').selectOption('10000');
    const n = Number((await preview()).match(/^([\d.,]+) giải/)[1].replace(/[.,]/g, ''));
    await fld(d, 'Trả thưởng').selectOption('custom');
    const hint = await d.locator('span.small.muted', { hasText: 'Đang dùng bảng hiện tại' }).textContent().catch(() => '');
    rec('B-16: custom from a long table → empty box, hint, no error, Lưu enabled',
      n > 1000 && (await paste.inputValue()) === '' && hint === `Đang dùng bảng hiện tại (${n} giải) — dán bảng mới để thay.` && (await errs()).length === 0 && !(await save.isDisabled()), `${n}: ${hint}`);
    // A cleared box's error does not outlive the custom table (an event change switches the payouts to the satellite preset).
    await paste.fill('1. 70%\n2. 30%');
    await paste.fill('');
    await fld(d, 'Loại giải').selectOption('satellite');
    rec('B-16: the paste error goes with the custom table (event → satellite)', !(await errs()).includes('Dán bảng trả thưởng hoặc chọn preset'), (await errs()).join('; '));
    await page.keyboard.press('Escape');
    await ctx.close();
  }

  // ---------------- 4. B-20 / B-23: satellite where everyone left has a seat ----------------
  {
    const { ctx, page } = await newPage(browser);
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.getByLabel('Site preset').selectOption('gg');
    await fld(d, 'Loại giải').selectOption('satellite');
    await fld(d, 'Số người chơi').selectOption('100');
    await d.getByLabel('Số ghế (seat)').fill('10');
    await fld(d, 'Giai đoạn').selectOption('itm');
    const warn = await d.locator('p.warn.small', { hasText: 'ICM không áp dụng' }).textContent().catch(() => '');
    rec('B-20: drawer warns under "Số người còn lại" (warning only, Lưu enabled)', ALL_SEATED.test(warn) && !(await d.getByRole('button', { name: 'Lưu' }).isDisabled()), warn);
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
    // Drill: ITM / final table options disabled with the suffix; the config error disables Bắt đầu drill.
    await page.waitForSelector('.dr-start');
    if (!(await page.locator('.dr-config').evaluate((x) => x.open))) await page.locator('.dr-config summary').click();
    const opts = await page.getByLabel('Giai đoạn').locator('option').evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent, d: o.disabled })));
    const itm = opts.find((o) => o.v === 'itm'), ft = opts.find((o) => o.v === 'finalTable'), bub = opts.find((o) => o.v === 'bubble');
    rec('B-23: drill stage options ITM / Bàn cuối disabled with "(satellite: mọi người đã có ghế)"; bubble enabled',
      itm?.d && ft?.d && /\(satellite: mọi người đã có ghế\)$/.test(itm.t) && /\(satellite: mọi người đã có ghế\)$/.test(ft.t) && bub && !bub.d, JSON.stringify(opts));
    const body = await page.locator('.drill').textContent();
    rec('B-23: drill at the ITM stage → config error, Bắt đầu drill disabled', ALL_SEATED.test(body) && (await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled()), (await page.getByLabel('Giai đoạn').inputValue()));
    await page.locator('label', { hasText: 'PKO (bounty)' }).locator('input').check();
    await page.waitForTimeout(200);
    rec('B-23: PKO on → the drill event is PKO, no error', !(await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled()));
    // Study: ICM disabled + warn.
    await tab(page, 'Study');
    await page.waitForSelector('.study-spot');
    const icmOpt = page.getByLabel('Mô hình EV').locator('option[value=icm]');
    const cmp = page.getByRole('group', { name: 'So sánh' }).getByRole('button', { name: 'So sánh chipEV ↔ ICM' });
    rec('B-20: Study ICM option and chipEV ↔ ICM comparison disabled (title = message), warn shown',
      (await icmOpt.evaluate((o) => o.disabled)) && ALL_SEATED.test(await icmOpt.getAttribute('title')) && (await cmp.isDisabled()) && ALL_SEATED.test(await cmp.getAttribute('title'))
        && ALL_SEATED.test(await page.locator('.study-spot p.warn.small', { hasText: 'ICM không áp dụng' }).textContent()),
      await page.getByLabel('Mô hình EV').inputValue());
    // ICM tab: status + results.
    await tab(page, 'ICM');
    await page.waitForSelector('.bf-matrix', { timeout: 30000 });
    await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 30000 });
    const st = await page.locator('.icm-status').textContent();
    rec('B-20: ICM tab status adds the message, results still shown', ALL_SEATED.test(st) && /Prize pool/.test(st) && (await page.locator('.bf-matrix').count()) === 1, st);
    await page.getByLabel('Số người còn lại').fill('11');
    await page.waitForTimeout(600);
    rec('B-20: ICM tab with 11 left (> 10 seats): no message', !/ICM không áp dụng/.test(await page.locator('.icm-status').textContent()));
    await ctx.close();
  }

  // ---------------- 5. B-21 / B-69: dogfood U-16 ----------------
  {
    const { ctx, page } = await newPage(browser);
    await settings(page, async (d) => {
      await d.getByLabel('Site preset').selectOption('gg');
      await d.getByLabel(/Stack từng ghế/).fill('30, 28, 8, 30, 30, 30, 30, 30');
      await fld(d, 'Ghế button').fill('1');
      await fld(d, 'Ghế của bạn (hero)').fill('3');
    });
    await tab(page, 'Study');
    await page.waitForSelector('.study-spot');
    await page.getByRole('radio', { name: /Stack từng ghế \(thiết lập giải\)/ }).check();
    await page.getByRole('radio', { name: /Open shove/ }).check();
    await page.getByLabel('Vị trí hero').selectOption('settings');
    const opt = await page.getByLabel('Vị trí hero').locator('option[value=settings]').textContent();
    rec('B-69: "Theo thiết lập (ghế 3: BB → SB (BB không open-shove))"', opt === 'Theo thiết lập (ghế 3: BB → SB (BB không open-shove))', opt);
    await page.waitForFunction(() => /hiệu dụng|bb/.test(document.querySelector('h3.st-title')?.textContent || ''), null, { timeout: T });
    const title = await page.locator('h3.st-title').textContent();
    rec('B-21: title "SB shove khi được fold tới — hiệu dụng 8bb (hero 28bb)"', title.startsWith('SB shove khi được fold tới — hiệu dụng 8bb (hero 28bb)'), title);
    await ctx.close();
  }

  // ---------------- 6. B-64: dogfood U-10 (GG 1,000 entries, mid, 8 × 40bb) ----------------
  {
    const { ctx, page } = await newPage(browser);
    await tab(page, 'ICM');
    await page.waitForSelector('.bf-matrix', { timeout: 30000 });
    await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 30000 });
    const field = await page.locator('.icm-table tbody tr.muted').evaluateAll((trs) => trs.map((tr) => ({ t: tr.querySelector('td').textContent, ev: parseFloat(tr.querySelectorAll('td.numc')[2].textContent) })));
    const merged = field.filter((r) => /\(gộp, xấp xỉ\)/.test(r.t));
    rec('B-64: one "(gộp, xấp xỉ)" row: "Ngoài bàn, nhóm vừa + lớn (gộp, xấp xỉ) (×344, TB 50.9 bb)"', merged.length === 1 && /^Ngoài bàn, nhóm vừa \+ lớn \(gộp, xấp xỉ\) \(×344, TB 50\.9 bb\)$/.test(merged[0].t)
      && field.length === 2,
      field.map((r) => r.t).join(' | '));
    const seats = await page.locator('.icm-table tbody tr:not(.muted)').evaluateAll((trs) => trs.map((tr) => ({ s: parseFloat(tr.querySelector('input[type=number]').value), ev: parseFloat(tr.querySelectorAll('td.numc')[2].textContent) })));
    const all = [...seats.map((x) => ({ s: x.s, ev: x.ev })), ...field.map((r) => {
      const m = r.t.match(/, (?:TB )?([\d.]+) bb\)$/);
      return { s: m ? +m[1] : NaN, ev: r.ev };
    })].sort((a, b) => a.s - b.s);
    rec('B-64: rows sorted by stack have non-decreasing $EV (buy-in)', all.every((x, i) => i === 0 || x.ev >= all[i - 1].ev) && all.every((x) => Number.isFinite(x.s)), all.map((x) => `${x.s}:${x.ev}`).join(' '));
    await ctx.close();
  }

  // ---------------- 7–9. B-65 RNG line, B-74(b), F-3 ----------------
  {
    const { ctx, page } = await newPage(browser);
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.reload(); // capture every request of the session from the first load
    await page.waitForSelector('.dr-start');
    // B-74(b) history CTA (no decisions yet).
    await page.waitForSelector('.dr-history');
    const cta = page.getByRole('button', { name: 'Chơi tay đầu tiên' });
    rec('B-74b: empty history → "Chưa có quyết định nào." + "Chơi tay đầu tiên"', /Chưa có quyết định nào\./.test(await page.locator('.dr-history').textContent()) && (await cta.count()) === 1);
    await cta.click();
    await page.waitForTimeout(300);
    rec('B-74b: the CTA focuses Bắt đầu drill without starting a run', (await page.evaluate(() => document.activeElement?.classList.contains('dr-start'))) && (await page.locator('.dr-spot').count()) === 0);
    // Locked modes under Cấp 2.
    if (!(await page.locator('.dr-config').evaluate((x) => x.open))) await page.locator('.dr-config summary').click();
    await page.getByLabel('Độ khó').selectOption('2');
    await page.waitForSelector('.dr-modes');
    const LOCK = 'Cấp 2 tự đặt chế độ — chọn Tự chọn để đổi';
    const titles = await page.locator('.dr-modes input, .dr-modes select').evaluateAll((els) => els.map((e) => e.title));
    rec('B-74b: Cấp 2 → the three mode controls have the lock title, muted line shown',
      titles.length === 3 && titles.every((t) => t === LOCK) && (await page.locator('p.muted.small', { hasText: LOCK }).count()) === 1, titles.join(' | '));
    await page.getByLabel('Độ khó').selectOption('custom');
    await page.waitForTimeout(200);
    const titles2 = await page.locator('.dr-modes input, .dr-modes select').evaluateAll((els) => els.map((e) => e.title));
    rec('B-74b: Tự chọn → no lock line, no title', titles2.every((t) => !t) && (await page.locator('p.muted.small', { hasText: 'tự đặt chế độ' }).count()) === 0);
    // B-65(b): Cấp 3 RNG line.
    await page.getByLabel('Độ khó').selectOption('3');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await spotReady(page);
    const rngLine = await page.locator('.dr-rng').textContent().catch(() => '');
    rec('B-65b: Cấp 3 RNG line "RNG: n (nếu tay hỗn hợp: … ; tay thuần: bỏ qua RNG)"',
      /^RNG: \d+ \(nếu tay hỗn hợp: (shove|call) khi RNG < tần suất \1 của solver \(%\), ngược lại fold; tay thuần: bỏ qua RNG\)$/.test(rngLine), rngLine);
    // F-3: a random-drill session (answer, next) never requests the drillTable chunk.
    await blur(page);
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    await blur(page);
    await page.keyboard.press('Space');
    await spotReady(page);
    const tableReq = requests.filter((u) => /\/assets\/drillTable(Spot)?-[^/]+\.js$/.test(u));
    rec('F-3: random-drill session requests no drillTable-*.js', tableReq.length === 0 && requests.some((u) => /DrillRun-/.test(u)), tableReq.join(' '));
    // B-74(b) placeholders on Push/Fold.
    await tab(page, 'Push/Fold 8–9 người');
    await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)', exact: true }).click();
    const ph = page.locator('.nc-placeholder');
    await ph.first().waitFor();
    const phInfo = await ph.evaluate((g) => ({ n: g.children.length, hidden: g.getAttribute('aria-hidden'), cells: g.querySelectorAll('.cell').length, ncGrid: !!g.closest('.nc-grid') || g.classList.contains('nc-grid') }));
    rec('B-74b: Nhiều người placeholder before the first solve (169 labels, aria-hidden, no .cell / .nc-grid, caption)',
      (await ph.count()) === 1 && phInfo.n === 169 && phInfo.hidden === 'true' && phInfo.cells === 0 && !phInfo.ncGrid
        && (await page.getByText('Kết quả sẽ hiện ở đây sau khi giải.').count()) === 1 && (await page.locator('.nc-grid').count()) === 0, JSON.stringify(phInfo));
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.waitForSelector('.pf-summary', { timeout: T });
    rec('B-74b: Nhiều người placeholder gone after the solve', (await ph.count()) === 0);
    await page.getByRole('button', { name: 'Heads-up (HU)', exact: true }).click();
    const huPh = await page.locator('.two-col .nc-placeholder').count();
    const huTitles = await page.locator('.two-col h3').allTextContents();
    rec('B-74b: HU two placeholders (SB shove, BB call) in the two-col', huPh === 2 && huTitles.join('|') === 'SB shove|BB call', huTitles.join('|'));
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.waitForFunction(() => /SB shove — /.test(document.querySelector('.two-col h3')?.textContent || ''), null, { timeout: 300000 });
    rec('B-74b: HU placeholders gone after the solve', (await page.locator('.nc-placeholder').count()) === 0);
    await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
    await page.waitForSelector('.nc-grid', { timeout: 30000 });
    rec('B-74b: Nash chart (shipped) shows its grid', (await page.locator('.nc-grid .nc-cell').count()) === 169);
    await ctx.close();
  }

  // ---------------- 10. Console: every tab at both sizes ----------------
  for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { ctx, page } = await newPage(browser, vp);
    for (const t of TABS) { await tab(page, t); await page.waitForTimeout(500); }
    await ctx.close();
  }
  rec('no pageerror / console errors (all tabs, 1280 and 390)', errors.length === 0, errors.join(' | '));

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
