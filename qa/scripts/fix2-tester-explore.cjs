// FIX-2 tester: headless exploration beyond fix2-tester.cjs (cash / RFI text, Ranges signed out, satellite all-seated
// matrix across stages and table sizes, paste box edges, Study title / hero reason, ICM monotonic rows on other
// fixtures, RNG wording, timeouts in the worst list, placeholders, 390px overflow, console errors).
// Usage: node qa/scripts/fix2-tester-explore.cjs [baseUrl]   (default http://localhost:4173/)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const info = (...a) => console.log('INFO ', ...a);
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM'];
const ALL_SEATED = /ICM không áp dụng: mọi người còn lại \((\d+)\) đều có ghế \((\d+)\) — mọi hành động có cùng \$EV\./;
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();

async function newPage(browser, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${viewport.width} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${viewport.width} console: ${m.text()}`); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return { ctx, page };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const blur = (page) => page.locator('body').click({ position: { x: 3, y: 3 } });
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')
  && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const openDrawer = async (page) => {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.waitFor();
  return d;
};
const saveDrawer = async (d) => { await d.getByRole('button', { name: 'Lưu' }).click(); await d.waitFor({ state: 'detached' }); };

/** Lines of visible text matching re, with a bit of context. */
const hits = async (page, re) => page.evaluate((src) => {
  const r = new RegExp(src[0], src[1]);
  return document.body.innerText.split('\n').filter((l) => r.test(l)).map((l) => l.trim().slice(0, 120));
}, [re.source, re.flags]);

(async () => {
  const browser = await chromium.launch();

  // ---------------- A. "cash" / "RFI" / "100bb" in visible text, every tab and sub-view ----------------
  {
    const { ctx, page } = await newPage(browser);
    const found = { cash: [], rfi: [], bb100: [] };
    const scan = async (where) => {
      // "min-cash" (the smallest tournament payout, drawer payout preview) is a tournament term, not cash-game content.
      for (const [k, re] of [['cash', /(?<!min-)cash/i], ['rfi', /RFI/], ['bb100', /100\s?bb/i]]) for (const l of await hits(page, re)) found[k].push(`${where}: ${l}`);
    };
    for (const t of TABS) {
      await tab(page, t);
      await page.waitForTimeout(500);
      if (t === 'Study') {
        await scan('Study push/fold');
        await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
        await page.waitForTimeout(1500);
        await scan('Study preflop');
        await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
      } else if (t === 'Push/Fold') {
        for (const v of ['Nhiều người (theo thiết lập giải)', 'Heads-up (HU)', 'Nash chart']) {
          await page.getByRole('button', { name: v, exact: true }).click();
          await page.waitForTimeout(500);
          await scan(`PF ${v}`);
        }
      } else if (t === 'Trainer') {
        await scan('Trainer');
        await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
        await spotReady(page);
        await scan('Trainer spot');
        await blur(page);
        await page.keyboard.press('KeyF');
        await page.waitForSelector('.dr-feedback');
        await scan('Trainer feedback');
      } else await scan(t);
    }
    const d = await openDrawer(page);
    await scan('drawer open');
    await page.keyboard.press('Escape');
    rec('A: no "cash" in visible text (all tabs, views, drawer)', found.cash.length === 0, found.cash.join(' | '));
    rec('A: no "100bb" in visible text', found.bb100.length === 0, found.bb100.join(' | '));
    const rfiOutsideStudy = found.rfi.filter((l) => !l.startsWith('Study preflop'));
    rec('A: "RFI" only inside Study preflop', rfiOutsideStudy.length === 0, found.rfi.join(' | '));
    info('RFI in Study preflop:', found.rfi.length, found.rfi.slice(0, 4).join(' | '));
    await ctx.close();
  }

  // ---------------- B. Ranges starts empty, paint / import / export / clear / invalid / signed out ----------------
  {
    const { ctx, page } = await newPage(browser);
    await tab(page, 'Ranges');
    const pct = async () => +(await page.locator('p.muted.small', { hasText: '% combos' }).textContent()).match(/([\d.]+)% combos/)[1];
    rec('B: Ranges 0.0% at start, 169 cells, no preset buttons', (await pct()) === 0 && (await page.locator('.cell').count()) === 169
      && (await page.getByRole('button', { name: /RFI|UTG|BTN|CO|HJ|SB/ }).count()) === 0);
    const c72 = page.locator('.cell', { hasText: /^72o$/ });
    await c72.click();
    const after72 = await pct();
    await page.getByRole('button', { name: '50%', exact: true }).click();
    await page.locator('.cell', { hasText: /^AKs$/ }).click();
    await page.getByRole('button', { name: 'Lưới → text', exact: true }).click();
    const exp = await page.locator('textarea').inputValue();
    rec('B: paint 72o 100% + AKs 50% → Export', after72 > 0 && /72o/.test(exp) && /AKs:0\.5/.test(exp), `${after72}% "${exp}"`);
    const before = await pct();
    await page.getByRole('button', { name: 'Xoá lưới', exact: true }).click();
    const cleared = await pct();
    await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
    rec('B: Clear → 0%, Import of the export restores it', cleared === 0 && (await pct()) === before, `${cleared} → ${await pct()} (want ${before})`);
    await page.locator('textarea').fill('ZZ+, A1s');
    await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
    const err = await page.locator('p.error').textContent().catch(() => '');
    rec('B: invalid import shows an error, range unchanged', err.length > 0 && (await pct()) === before, err);
    await page.locator('textarea').fill('');
    await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
    info('empty import →', await pct(), (await page.locator('p.error').textContent().catch(() => '')) || '(no error)');
    rec('B: signed out → "Đăng nhập để lưu range vào database.", no Lưu button / name input',
      (await page.getByText('Đăng nhập để lưu range vào database.').count()) === 1 && (await page.getByPlaceholder('Tên range').count()) === 0);
    // Range survives a tab switch? (informational)
    await tab(page, 'Equity'); await tab(page, 'Ranges');
    info('range after tab round trip:', await pct());
    await ctx.close();
  }

  // ---------------- C. Satellite all-seated matrix: stage × table size ----------------
  {
    const { ctx, page } = await newPage(browser);
    const STAGES = ['early', 'mid', 'nearBubble', 'bubble', 'itm', 'ftBubble', 'finalTable'];
    const bad = [];
    let checked = 0, seatedCases = 0;
    for (const table of ['8', '9', '6']) {
      for (const stage of STAGES) {
        const d = await openDrawer(page);
        await d.getByLabel('Site preset').selectOption('gg');
        await fld(d, 'Số ghế mỗi bàn').selectOption(table).catch(() => {});
        await fld(d, 'Loại giải').selectOption('satellite');
        await fld(d, 'Số người chơi').selectOption('100');
        await d.getByLabel('Số ghế (seat)').fill('10');
        await fld(d, 'Giai đoạn').selectOption(stage);
        const left = +(await fld(d, 'Số người còn lại').inputValue());
        const seated = left <= 10;
        const warn = await d.locator('p.warn.small', { hasText: 'ICM không áp dụng' }).allTextContents();
        const saveOff = await d.getByRole('button', { name: 'Lưu' }).isDisabled();
        const tag = `${table}-max ${stage} (${left} left)`;
        if (seated !== (warn.length === 1)) bad.push(`${tag}: drawer warn ${warn.length}`);
        if (warn.length && !(ALL_SEATED.test(warn[0]) && +warn[0].match(ALL_SEATED)[1] === left)) bad.push(`${tag}: drawer text ${warn[0]}`);
        if (saveOff) { bad.push(`${tag}: Lưu disabled`); await page.keyboard.press('Escape'); continue; }
        await saveDrawer(d);
        checked++;
        if (seated) seatedCases++;
        // Study
        await tab(page, 'Study');
        await page.waitForSelector('.study-spot', { timeout: T });
        await page.waitForTimeout(300);
        const sw = await page.locator('.study-spot p.warn.small', { hasText: 'ICM không áp dụng' }).count();
        const icmOff = await page.getByLabel('Mô hình EV').locator('option[value=icm]').evaluate((o) => o.disabled).catch(() => null);
        if (seated !== (sw === 1) || seated !== !!icmOff) bad.push(`${tag}: Study warn ${sw}, icm disabled ${icmOff}`);
        // ICM tab
        await tab(page, 'ICM');
        await page.waitForSelector('.icm-status', { timeout: 30000 });
        await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 30000 });
        const st = await page.locator('.icm-status').textContent();
        const icmLeft = +(await page.getByLabel('Số người còn lại').inputValue());
        if ((icmLeft <= 10) !== ALL_SEATED.test(st)) bad.push(`${tag}: ICM tab (${icmLeft} left) status "${st.slice(0, 120)}"`);
        // Drill stage option
        await tab(page, 'Trainer');
        await page.waitForSelector('.dr-start');
        if (!(await page.locator('.dr-config').evaluate((x) => x.open))) await page.locator('.dr-config summary').click();
        const opts = await page.getByLabel('Giai đoạn').locator('option').evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent, d: o.disabled })));
        const o = opts.find((x) => x.v === stage);
        if (o) {
          // The drill table size is its own control; compare with what the drill computes, report disagreement with the drawer only for the same table size.
          const drillTable = await page.getByLabel('Số ghế').inputValue().catch(() => '?');
          if (drillTable === table && seated !== o.d) bad.push(`${tag}: drill option disabled=${o.d} "${o.t}"`);
          if (o.d && !/\(satellite: mọi người đã có ghế\)$/.test(o.t)) bad.push(`${tag}: option suffix "${o.t}"`);
        }
      }
    }
    rec(`C: all-seated message consistent in drawer / Study / ICM tab / drill (${checked} settings, ${seatedCases} all-seated)`, bad.length === 0 && seatedCases > 0, bad.join(' | '));
    // Study preflop view under all-seated settings: informational.
    await tab(page, 'Study');
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.waitForTimeout(1500);
    info('Study preflop under all-seated:', (await hits(page, /ICM không áp dụng|ICM/)).slice(0, 3).join(' | '));
    await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
    // ICM tab: editing players left down to seats, then 2.
    await tab(page, 'ICM');
    for (const n of ['10', '3', '2']) {
      await page.getByLabel('Số người còn lại').fill(n);
      await page.waitForTimeout(700);
      const st = await page.locator('.icm-status').textContent();
      info(`ICM tab ${n} left:`, st.slice(0, 160));
      // QA FIX-2 T-2 (fixer): the message only for a valid players left (3 / 2 left < the seats at the table is an input error).
      const invalid = (await page.locator('ul.settings-errors').count()) > 0;
      if (ALL_SEATED.test(st) === invalid) rec(`C: ICM tab ${n} left (≤ 10 seats) shows the message iff the input is valid (invalid: ${invalid})`, false, st.slice(0, 160));
    }
    await ctx.close();
  }

  // ---------------- D. Paste box edges, <0.01% display ----------------
  {
    const { ctx, page } = await newPage(browser);
    const d = await openDrawer(page);
    const save = d.getByRole('button', { name: 'Lưu' });
    const errs = () => d.locator('.settings-errors li').allTextContents();
    const preview = () => d.locator('.payout-preview').first().textContent();
    await fld(d, 'Trả thưởng').selectOption('custom');
    const paste = d.getByLabel(/Dán bảng trả thưởng/);
    await paste.fill('1. 70%\n2. 30%');
    await paste.fill('   \n  ');
    const e1 = await errs();
    rec('D: whitespace-only box after a table counts as cleared (error, Lưu disabled)', e1.includes('Dán bảng trả thưởng hoặc chọn preset') && (await save.isDisabled()), e1.join('; '));
    await paste.fill('garbage');
    const e2 = await errs();
    info('invalid paste errors:', e2.join('; '), '| save disabled', await save.isDisabled());
    await paste.fill('');
    const e3 = await errs();
    rec('D: clearing after an invalid paste → single "Dán bảng…" error (no duplicate / stale parse error)',
      e3.filter((x) => x === 'Dán bảng trả thưởng hoặc chọn preset').length === 1 && e3.length === 1, e3.join('; '));
    // The pasted table is normalized to 100%: 2nd = 40% − 3rd keeps the total at 100% so 3rd is shown as pasted
    // (with 1. 60% / 2. 30%, 0.0049% became 0.0049 / 90.0049 = 0.0054% → "0.01%").
    for (const [p3, want] of [['0.004%', '<0.01%'], ['0.0049%', '<0.01%'], ['0.005%', '0.01%'], ['0.01%', '0.01%']]) {
      await paste.fill(`1. 60%\n2. ${+(40 - parseFloat(p3)).toFixed(6)}%\n3. ${p3}`);
      const pv = await preview();
      const m = pv.match(/3rd ([<\d.]+%)/);
      rec(`D: 3rd = ${p3} → "${want}"`, m && m[1] === want, pv.slice(0, 120));
    }
    // Esc then reopen: does the error persist across a cancel?
    await paste.fill('1. 70%\n2. 30%');
    await paste.fill('');
    await page.keyboard.press('Escape');
    await d.waitFor({ state: 'detached' });
    const d2 = await openDrawer(page);
    const e4 = await d2.locator('.settings-errors li').allTextContents();
    rec('D: cancel (Esc) and reopen → no stale paste error', !e4.includes('Dán bảng trả thưởng hoặc chọn preset'), e4.join('; '));
    await page.keyboard.press('Escape');
    await ctx.close();
  }

  // ---------------- E. Study title stack + hero reason ----------------
  {
    const { ctx, page } = await newPage(browser);
    const d = await openDrawer(page);
    await d.getByLabel('Site preset').selectOption('gg');
    await d.getByLabel(/Stack từng ghế/).fill('20, 20, 20, 20, 20, 20, 20, 20');
    await fld(d, 'Ghế button').fill('1');
    await fld(d, 'Ghế của bạn (hero)').fill('4');
    await saveDrawer(d);
    await tab(page, 'Study');
    await page.waitForSelector('.study-spot');
    await page.getByRole('radio', { name: /Stack từng ghế \(thiết lập giải\)/ }).check();
    await page.getByRole('radio', { name: /Gặp shove/ }).check();
    await page.getByLabel('Vị trí hero').selectOption('settings');
    await page.waitForTimeout(800);
    const opt = await page.getByLabel('Vị trí hero').locator('option[value=settings]').textContent();
    rec('E: call node, hero seat = UTG → "(UTG không gặp shove)"', /ghế 4: UTG → UTG\+1 \(UTG không gặp shove\)/.test(opt), opt);
    await page.waitForFunction(() => /bb/.test(document.querySelector('h3.st-title')?.textContent || ''), null, { timeout: T });
    const t1 = await page.locator('h3.st-title').textContent();
    rec('E: per-seat equal stacks → title "— 20bb" (no "hiệu dụng")', / — 20bb/.test(t1) && !/hiệu dụng/.test(t1), t1);
    // Uniform stacks
    await page.getByRole('radio', { name: /Mọi người cùng stack/ }).first().check().catch(() => {});
    await page.waitForTimeout(800);
    const t2 = await page.locator('h3.st-title').textContent();
    info('uniform title:', t2);
    rec('E: uniform title has no "hiệu dụng"', !/hiệu dụng/.test(t2), t2);
    // Manual hero position: no arrow / reason.
    const values = await page.getByLabel('Vị trí hero').locator('option').evaluateAll((os) => os.map((o) => o.value));
    const manual = values.find((v) => v !== 'settings');
    if (manual) {
      await page.getByLabel('Vị trí hero').selectOption(manual);
      await page.waitForTimeout(500);
      const o2 = await page.getByLabel('Vị trí hero').locator('option[value=settings]').textContent();
      info('settings option when manual hero chosen:', o2);
    }
    // Call node with a short opener vs deep hero: title shows effective.
    const d2 = await openDrawer(page);
    await d2.getByLabel(/Stack từng ghế/).fill('6, 30, 30, 30, 30, 30, 30, 30');
    await saveDrawer(d2);
    await page.getByRole('radio', { name: /Stack từng ghế \(thiết lập giải\)/ }).check();
    await page.getByLabel('Vị trí hero').selectOption('settings');
    await page.waitForTimeout(1000);
    const t3 = await page.locator('h3.st-title').textContent();
    info('call node title with a 6bb seat:', t3, '| option', await page.getByLabel('Vị trí hero').locator('option[value=settings]').textContent());
    await ctx.close();
  }

  // ---------------- F. ICM merged rows monotonic on other fixtures ----------------
  {
    const { ctx, page } = await newPage(browser);
    const bad = [];
    for (const [field, stage] of [['1000', 'mid'], ['3000', 'mid'], ['1000', 'nearBubble'], ['10000', 'mid'], ['500', 'early']]) {
      const d = await openDrawer(page);
      await d.getByLabel('Site preset').selectOption('gg');
      await fld(d, 'Số người chơi').selectOption(field).catch(() => {});
      await fld(d, 'Giai đoạn').selectOption(stage);
      await saveDrawer(d);
      await tab(page, 'ICM');
      await page.waitForSelector('.icm-status', { timeout: 30000 });
      await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 60000 });
      await page.waitForTimeout(300);
      const fieldRows = await page.locator('.icm-table tbody tr.muted').evaluateAll((trs) => trs.map((tr) => ({ t: tr.querySelector('td').textContent, ev: parseFloat(tr.querySelectorAll('td.numc')[2].textContent) })));
      const seats = await page.locator('.icm-table tbody tr:not(.muted)').evaluateAll((trs) => trs.map((tr) => ({ s: parseFloat(tr.querySelector('input[type=number]')?.value), ev: parseFloat(tr.querySelectorAll('td.numc')[2]?.textContent) })));
      const all = [...seats, ...fieldRows.map((r) => ({ s: +((r.t.match(/([\d.]+) bb\)$/) || [])[1]), ev: r.ev, t: r.t }))].filter((x) => Number.isFinite(x.s)).sort((a, b) => a.s - b.s);
      const mono = all.every((x, i) => i === 0 || x.ev >= all[i - 1].ev);
      const tag = `${field} ${stage}`;
      info(tag, (await page.locator('.icm-status').textContent()).slice(0, 80), '|', fieldRows.map((r) => `${r.t} = ${r.ev}`).join(' ; '));
      if (!mono) bad.push(`${tag}: ${all.map((x) => `${x.s}:${x.ev}`).join(' ')}`);
      // Two rows sharing a value without being merged would contradict B-64.
      const unmergedSame = fieldRows.filter((r) => !/gộp/.test(r.t)).map((r) => r.ev);
      if (new Set(unmergedSame).size !== unmergedSame.length && unmergedSame.length > 1) info(`${tag}: unmerged rows share a displayed value`, unmergedSame.join(','));
      // Group-number mode
      const mode = page.getByLabel('Phân bố stack ngoài bàn');
      if (await mode.count()) {
        const vals = await mode.locator('option').evaluateAll((os) => os.map((o) => o.value));
        info(`${tag}: field modes`, vals.join(','));
      }
    }
    rec('F: ICM rows (seats + field) sorted by stack have non-decreasing $EV on 5 fixtures', bad.length === 0, bad.join(' | '));
    // Manual groups mode with three groups (group numbers in the merged label)
    const mode = page.getByLabel('Phân bố stack ngoài bàn');
    const vals = await mode.locator('option').evaluateAll((os) => os.map((o) => o.value)).catch(() => []);
    const manual = vals.find((v) => /group|nhom|manual|custom/i.test(v));
    if (manual) {
      await mode.selectOption(manual);
      await page.waitForTimeout(1500);
      const rows = await page.locator('.icm-table tbody tr.muted td:first-child').allTextContents();
      info('manual field groups rows:', rows.join(' | '));
      const merged = rows.filter((r) => /gộp/.test(r));
      if (merged.length) rec('F: manual-groups merged label uses group numbers', merged.every((r) => /nhóm \d+( \+ \d+)+/.test(r)), merged.join(' | '));
    }
    await ctx.close();
  }

  // ---------------- G. RNG wording (Cấp 3 and Cấp 4) ----------------
  {
    const { ctx, page } = await newPage(browser);
    await page.waitForSelector('.dr-start');
    if (!(await page.locator('.dr-config').evaluate((x) => x.open))) await page.locator('.dr-config summary').click();
    const lines = [];
    for (const lvl of ['3', '4']) {
      await page.getByLabel('Độ khó').selectOption(lvl);
      await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
      for (let i = 0; i < 4; i++) {
        await spotReady(page);
        const l = await page.locator('.dr-rng').textContent().catch(() => '');
        lines.push(`${lvl}: ${l}`);
        await blur(page);
        await page.keyboard.press('KeyF');
        await page.waitForSelector('.dr-feedback');
        const fb = await page.locator('.dr-feedback').textContent();
        if (i === 0) info(`Cấp ${lvl} feedback:`, fb.slice(0, 200));
        await blur(page);
        await page.keyboard.press('Space');
      }
      await page.reload();
      await page.waitForSelector('.dr-start');
      if (!(await page.locator('.dr-config').evaluate((x) => x.open))) await page.locator('.dr-config summary').click();
    }
    const re = /^RNG: \d+ \(nếu tay hỗn hợp: (shove|call) khi RNG < tần suất \1 của solver \(%\), ngược lại fold; tay thuần: bỏ qua RNG\)$/;
    rec('G: every RNG line is worded conditionally', lines.length > 0 && lines.every((l) => re.test(l.slice(3))), lines.join(' | '));
    rec('G: no "tay hỗn hợp" claim without "nếu"', lines.every((l) => !/(?<!nếu )tay hỗn hợp/.test(l)), '');
    await ctx.close();
  }

  // ---------------- H. Timeouts in the worst list (speed mode 5 s, let two hands time out) ----------------
  {
    const { ctx, page } = await newPage(browser);
    await page.waitForSelector('.dr-start');
    if (!(await page.locator('.dr-config').evaluate((x) => x.open))) await page.locator('.dr-config summary').click();
    await page.getByLabel('Độ khó').selectOption('custom');
    await page.getByLabel('Chế độ tốc độ').check();
    await page.getByLabel('Timebank').selectOption('5');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    for (let i = 0; i < 2; i++) {
      await spotReady(page);
      await page.waitForSelector('.dr-feedback', { timeout: 15000 });
      await blur(page);
      await page.keyboard.press('Space');
    }
    await spotReady(page);
    const recs = await page.evaluate(() => {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        try { const v = JSON.parse(localStorage.getItem(k)); if (Array.isArray(v) && v[0] && 'ev_loss_bb' in v[0]) out.push(...v); } catch { /* skip */ }
      }
      return out.filter((r) => r.spot && r.spot.timeout).map((r) => ({ loss: r.ev_loss_bb, grade: r.grade, hand: r.hand }));
    });
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.waitForSelector('.dr-report h3');
    info('timeout records:', JSON.stringify(recs));
    const rep = await page.locator('.dr-report').textContent();
    const worst = await page.locator('.dr-worst').textContent().catch(() => '');
    const listedTimeouts = (worst.match(/hết giờ: /g) || []).length;
    const expected = recs.filter((r) => r.loss > 0.05).length;
    if (recs.length) {
      rec('H: worst list shows exactly the timeouts losing > 0.05bb', listedTimeouts === expected, `listed ${listedTimeouts}, expected ${expected}; worst="${worst.slice(0, 200)}"`);
      rec('H: report "Hết giờ: n" counts every timeout', new RegExp(`Hết giờ: ${recs.length}`).test(rep), rep.match(/Hết giờ: \d+/)?.[0] || '(none)');
      if (!worst) info('empty-worst line:', (rep.match(/Không có lỗi nào[^.]*\./) || [''])[0]);
    } else info('H: could not read timeout records from localStorage; report text:', rep.slice(0, 300));
    await ctx.close();
  }

  // ---------------- I. Placeholders + mobile 390 overflow ----------------
  {
    const { ctx, page } = await newPage(browser, { width: 390, height: 844 });
    const over = [];
    for (const t of TABS) {
      await tab(page, t);
      await page.waitForTimeout(600);
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      if (w > 392) over.push(`${t}: ${w}px`);
      if (t === 'Push/Fold') {
        for (const v of ['Nhiều người (theo thiết lập giải)', 'Heads-up (HU)']) {
          await page.getByRole('button', { name: v, exact: true }).click();
          await page.waitForTimeout(400);
          const n = await page.locator('.nc-placeholder').count();
          const pw = await page.evaluate(() => document.documentElement.scrollWidth);
          const box = await page.locator('.nc-placeholder').first().boundingBox();
          rec(`I: 390 ${v}: placeholder(s) shown, no horizontal overflow`, n === (v.startsWith('Heads') ? 2 : 1) && pw <= 392 && box && box.x >= 0 && box.x + box.width <= 391, `n=${n} scrollW=${pw} box=${JSON.stringify(box)}`);
        }
      }
      if (t === 'Trainer') {
        const cta = page.getByRole('button', { name: 'Chơi tay đầu tiên' });
        if (await cta.count()) {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          await cta.click();
          await page.waitForTimeout(500);
          const vis = await page.locator('.dr-start').evaluate((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
          rec('I: 390 history CTA scrolls Bắt đầu drill into view and focuses it', vis && (await page.evaluate(() => document.activeElement?.classList.contains('dr-start'))));
        }
      }
    }
    rec('I: 390 no horizontal overflow on any tab', over.length === 0, over.join(' | '));
    await page.screenshot({ path: '/tmp/claude-0/-home-user-gto-trainer/c2b3d0f1-c354-5592-9dbc-cb98e0a7008b/scratchpad/fix2x-390-pf.png', fullPage: true }).catch(() => {});
    await ctx.close();
  }

  rec('no pageerror / console errors in the exploration', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
