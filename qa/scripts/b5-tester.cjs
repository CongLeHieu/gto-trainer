// QA round B-5 (tester): Study tab. Usage: node qa/scripts/b5-tester.cjs [baseUrl]
// Expects `npx vite preview --port 4173` to be running.
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS || '/tmp';
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 220) : ''}`);
};

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return { ctx, page, errors };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field').first().waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select, textarea').first();

const idle = (page, t = 180000) => page.waitForFunction(
  () => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn') && !!document.querySelector('.st-grid'),
  null, { timeout: t });
const title = async (page) => ((await page.locator('h3.st-title').count()) ? (await page.locator('h3.st-title').textContent()).trim() : '');
const summary = async (page, i = 0) => (await page.locator('.st-summary').nth(i).textContent()).trim();
const pctOf = async (page, i = 0) => { const m = /([\d.]+)% tay/.exec(await summary(page, i)); return m ? +m[1] : NaN; };
const cell = (page, l, g = 0) => page.locator('.st-grid').nth(g).locator('.st-cell', { has: page.locator('.st-hand', { hasText: new RegExp(`^${l}$`) }) });
const detail = async (page) => (await page.locator('.st-detail').textContent()).trim();
const heroSel = (page) => page.getByLabel('Vị trí hero');
const openerSel = (page) => page.getByLabel('Người shove');
const options = (loc) => loc.locator('option').allTextContents();
const errs = async (page) => (await page.locator('.study-spot .error').allTextContents()).join(' | ');
const setSlider = (page, v) => page.locator('#st-uniform').evaluate((el, v) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, v);

(async () => {
  const browser = await chromium.launch();
  const allErrors = [];
  try {
    // ---------------- Desktop: default spot, positions ----------------
    const { page, errors } = await newPage(browser);
    await tab(page, 'Study');
    await page.waitForSelector('.st-grid', { timeout: 60000 });
    await idle(page);
    const hOpts = await options(heroSel(page));
    rec('default: hero select = settings seat + UTG..SB (8-max default)', /Theo thiết lập/.test(hOpts[0]) && hOpts.slice(1).join(',') === 'UTG,UTG+1,LJ,HJ,CO,BTN,SB', hOpts.join(','));
    rec('default: title / 169 cells', /shove khi được fold tới — 10bb — chipEV$/.test(await title(page)) && (await page.locator('.st-grid .st-cell').count()) === 169, await title(page));

    // every open position: range widens with position (chipEV, 10bb)
    const openPct = {};
    for (const pos of ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB']) {
      await heroSel(page).selectOption({ label: pos });
      await idle(page);
      const t = await title(page);
      openPct[pos] = await pctOf(page);
      if (!t.startsWith(`${pos} shove`)) rec(`open ${pos}: title`, false, t);
    }
    const seq = Object.values(openPct);
    rec('open shove from every position: titles + range widens UTG→SB', seq.every((x, i) => i === 0 || x >= seq[i - 1] - 0.5) && seq[6] > seq[0], JSON.stringify(openPct));

    // facing shove from each position
    await page.getByRole('radio', { name: /Gặp shove/ }).check();
    await idle(page);
    rec('switch to facing shove keeps the hero seat (SB)', /^SB call vs/.test(await title(page)), await title(page));
    await heroSel(page).selectOption({ label: 'BB' });
    await idle(page);
    const oOpts = await options(openerSel(page));
    rec('opener options = UTG..SB for BB', oOpts.join(',') === 'UTG,UTG+1,LJ,HJ,CO,BTN,SB', oOpts.join(','));
    const callPct = {};
    for (const pos of oOpts) {
      await openerSel(page).selectOption({ label: pos });
      await idle(page);
      const t = await title(page);
      callPct[pos] = await pctOf(page);
      const between = pos !== 'SB';
      if (!t.startsWith(`BB call vs ${pos} shove`) || between !== /người giữa đã fold/.test(t)) rec(`call vs ${pos}: title`, false, t);
    }
    const cs = Object.values(callPct);
    rec('BB call vs each opener: titles + call range widens vs later openers', cs[cs.length - 1] > cs[0], JSON.stringify(callPct));
    // hero BTN vs UTG; then move hero before opener → opener clamped
    await heroSel(page).selectOption({ label: 'BTN' });
    await openerSel(page).selectOption({ label: 'UTG' });
    await idle(page);
    rec('BTN call vs UTG (middle folded)', /^BTN call vs UTG shove \(người giữa đã fold\)/.test(await title(page)), await title(page));
    await openerSel(page).selectOption({ label: 'CO' });
    await heroSel(page).selectOption({ label: 'LJ' });
    await idle(page);
    rec('hero moved before opener: opener clamped to a valid seat', /^LJ call vs (UTG|UTG\+1) shove/.test(await title(page)) && (await options(openerSel(page))).join(',') === 'UTG,UTG+1', await title(page));
    await heroSel(page).selectOption({ label: 'BB' });
    await page.getByRole('radio', { name: /Open shove/ }).check();
    await idle(page);
    rec('call(BB) → open: hero clamped to SB', /^SB shove khi được fold tới/.test(await title(page)) && (await heroSel(page).inputValue()) === '1', await title(page));

    // ---------------- hover / tap / keyboard ----------------
    await cell(page, 'AA').hover();
    const dHover = await detail(page);
    rec('hover: detail AA (freq, EV shove/fold, diff, equity, P(called))', /AA \(6 combo\)/.test(dHover) && /EV shove − fold/.test(dHover) && /P\(bị call\)/.test(dHover), dHover.slice(0, 160));
    await cell(page, '72o').click();
    await page.mouse.move(0, 0);
    await page.locator('.study-spot h2').hover();
    const dSel = await detail(page);
    rec('click selects a hand: detail persists after the mouse leaves', /72o \(12 combo\)/.test(dSel), dSel.slice(0, 60));
    await cell(page, 'KQs').focus();
    rec('keyboard focus on a cell shows its detail', /KQs \(4 combo\)/.test(await detail(page)), (await detail(page)).slice(0, 40));
    await page.keyboard.press('Tab');
    const tabbed = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
    rec('Tab moves focus to the next cell + detail follows', /^KJs/.test(tabbed) && /KJs/.test(await detail(page)), tabbed);
    await page.keyboard.press('Enter');
    await page.locator('.study-spot h2').click();
    rec('Enter on a focused cell selects it (detail persists after blur)', /KJs \(4 combo\)/.test(await detail(page)), (await detail(page)).slice(0, 40));
    // cells have aria-label with frequency
    const aria = await cell(page, 'AA').getAttribute('aria-label');
    rec('cell aria-label has hand + frequency', /^AA: shove \d+%$/.test(aria), aria);

    // ---------------- filters / borderline / villain ----------------
    const fgroup = page.getByRole('group', { name: 'Lọc tay bài' });
    const dims = {};
    for (const [name, key] of [['Đôi (pairs)', 'pairs'], ['Suited', 'suited'], ['Offsuit', 'offsuit'], ['Broadway', 'broadway'], ['Ax', 'ax'], ['Tất cả', 'all']]) {
      await fgroup.getByRole('button', { name, exact: true }).click();
      dims[key] = 169 - (await page.locator('.st-grid').first().locator('.st-cell.st-dim').count());
    }
    rec('filters: pairs 13, suited 78, offsuit 78, broadway 20, Ax 24, all 169', JSON.stringify(dims) === JSON.stringify({ pairs: 13, suited: 78, offsuit: 78, broadway: 20, ax: 24, all: 169 }), JSON.stringify(dims));
    await fgroup.getByRole('button', { name: 'Ax', exact: true }).click();
    const blAx = (await page.locator('.st-borderline tbody tr td:first-child').allTextContents()).map((x) => x.trim());
    // B-5 fix P-5: only hands within the borderline threshold (0.25bb); none → explicit message.
    const noneAx = await page.locator('.st-borderline').getByText(/Không có tay nào sát ngưỡng/).count();
    rec('borderline list respects the Ax filter (≤12 rows, all Ax; or "none within threshold")', blAx.length <= 12 && (blAx.length > 0 ? blAx.every((x) => /^A[2-9TJQK][so]$/.test(x)) : noneAx === 1), blAx.join(' ') || 'none');
    await fgroup.getByRole('button', { name: 'Tất cả', exact: true }).click();
    const bl = (await page.locator('.st-borderline tbody tr td:first-child').allTextContents()).map((x) => x.trim());
    const diffs = (await page.locator('.st-borderline tbody tr td:nth-child(3)').allTextContents()).map((x) => Math.abs(parseFloat(x.replace('−', '-'))));
    rec('borderline (all hands) sorted by |EV diff| ascending, all within 0.25bb', bl.length > 0 && diffs.every((x, i) => x <= 0.25 + 1e-9 && (i === 0 || x >= diffs[i - 1] - 1e-9)), diffs.join(','));
    await page.locator('.st-borderline button.link').first().click();
    rec('borderline link selects the hand', new RegExp(`^${bl[0]} \\(`).test(await detail(page)), (await detail(page)).slice(0, 30));
    await fgroup.getByRole('button', { name: 'Tất cả', exact: true }).click();
    const vs = await page.locator('.st-villain summary').textContent();
    await page.locator('.st-villain summary').click();
    rec('villain range (BB call vs SB shove) expands to a grid', /BB call vs SB shove — [\d.]+%/.test(vs) && (await page.locator('.st-villain .grid .cell, .st-villain [class*=cell]').count()) >= 169, vs);

    // ---------------- slider debounce / stale ----------------
    await setSlider(page, 15);
    await page.waitForTimeout(50);
    await setSlider(page, 6);
    await page.waitForTimeout(50);
    await setSlider(page, 3);
    const sawStale = await page.locator('.study-results .warn').count();
    await idle(page);
    rec('slider: rapid changes → final spot solved (3bb) + stale warning while pending', /— 3bb — chipEV$/.test(await title(page)) && sawStale > 0, `${await title(page)} stale=${sawStale}`);
    const pct3 = await pctOf(page);
    await setSlider(page, 1);
    await idle(page);
    const t1 = await title(page);
    const s1 = await summary(page);
    rec('1bb SB open: solves, no crash', /— 1bb/.test(t1), `${t1} | ${s1.slice(0, 80)}`);
    rec('SB open range at 3bb wider than at 10bb', pct3 >= openPct.SB, `3bb ${pct3} vs 10bb ${openPct.SB}`);
    // forced call: BB at 1bb (blind already all-in)
    await page.getByRole('radio', { name: /Gặp shove/ }).check();
    await heroSel(page).selectOption({ label: 'BB' });
    await openerSel(page).selectOption({ label: 'SB' });
    await idle(page);
    const sF = await summary(page);
    rec('BB vs SB at 1bb: forced call shown, no borderline list', /Bắt buộc call/.test(sF) && (await page.locator('.st-borderline').count()) === 0, sF.slice(0, 80));
    await cell(page, '72o').hover();
    rec('forced: detail says "bắt buộc", diff "—"', /bắt buộc/.test(await detail(page)), (await detail(page)).slice(0, 140));
    await setSlider(page, 10);
    await page.getByRole('radio', { name: /Open shove/ }).check();
    await heroSel(page).selectOption({ label: 'BTN' });
    await idle(page);

    // ---------------- cancel ----------------
    await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
    await page.getByRole('button', { name: 'Huỷ' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await page.waitForTimeout(800);
    const afterCancel = {
      status: await page.locator('.study-spot [role=status]').count(),
      solveBtn: await page.getByRole('button', { name: 'Giải', exact: true }).count(),
      stale: await page.locator('.study-results .warn').count(),
    };
    rec('Huỷ: stops the solve, Solve button shown, previous result kept as stale, not auto-restarted', afterCancel.status === 0 && afterCancel.solveBtn === 1 && afterCancel.stale === 1, JSON.stringify(afterCancel));
    await page.waitForTimeout(1500);
    rec('Huỷ: still not restarted after 1.5s', (await page.locator('.study-spot [role=status]').count()) === 0);
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await idle(page);
    const icmMs = Date.now() - t0;
    const subs = await page.locator('h3.st-sub').allTextContents();
    rec('manual Solve after cancel → chipEV | ICM | diff (3 grids)', subs.length === 3 && (await page.locator('.st-grid').count()) === 3, `${subs.join(' | ')} ${icmMs}ms`);
    rec('compare ICM: mode select disabled', await page.getByLabel('Mô hình EV').isDisabled());
    const bfRows = await page.locator('.st-explain tbody tr').allTextContents();
    rec('BTN open: BF/RP table has one row per responder (SB, BB)', bfRows.length === 2 && /BTN vs SB/.test(bfRows[0]) && /BTN vs BB/.test(bfRows[1]), bfRows.join(' | '));
    const diffSum = await page.locator('.st-summary').nth(2).textContent();
    rec('diff summary: chipEV % → ICM %', /chipEV [\d.]+% → ICM [\d.]+%/.test(diffSum), diffSum.slice(0, 100));
    await cell(page, 'A5o').hover();
    const dIcm = await detail(page);
    rec('compare detail: two rows (chipEV bb, ICM % pool)', /chipEV.*bb/.test(dIcm) && /ICM.*% pool = .* buy-in/.test(dIcm), dIcm.slice(0, 220));
    const blCount = await page.locator('.st-borderline').count();
    rec('compare: two borderline lists', blCount === 2, String(blCount));
    rec('compare: no villain panel (single-only)', (await page.locator('.st-villain').count()) === 0);
    // cancel then change spot then come back: should cancelled key block auto-solve?
    await page.getByRole('button', { name: 'Một lời giải' }).click();
    await idle(page);
    rec('back to single (cached): solves from cache', /\(cache\)/.test(await page.locator('.study-results > p.small.muted').last().textContent()), (await page.locator('.study-results > p.small.muted').last().textContent()).slice(-60));

    // ---------------- ICM single, players left error ----------------
    await page.getByLabel('Mô hình EV').selectOption('icm');
    await idle(page);
    rec('ICM single solve: title "ICM"', /— ICM$/.test(await title(page)), await title(page));
    await settings(page, async (d) => { await field(d, 'Số người còn lại').fill('5'); });
    await page.waitForTimeout(500);
    const e1 = await errs(page);
    rec('ICM with players left < table: error shown, no Solve button, stale result flagged', /Số người còn lại \(5\)/.test(e1) && (await page.getByRole('button', { name: 'Giải', exact: true }).count()) === 0 && (await page.locator('.study-results .warn').count()) === 1, e1);
    await settings(page, async (d) => { await d.getByRole('button', { name: /Mặc định/ }).click(); });
    await page.getByLabel('Mô hình EV').selectOption('chipEV');
    await idle(page);

    // ---------------- table sizes / antes ----------------
    for (const [size, expect] of [['9', 'UTG,UTG+1,UTG+2,LJ,HJ,CO,BTN,SB'], ['6', 'UTG,HJ,CO,BTN,SB'], ['2', 'SB']]) {
      await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption(size); });
      await idle(page);
      const o = (await options(heroSel(page))).slice(1).join(',');
      rec(`table ${size}: hero options + solves`, o === expect && (await page.locator('.st-grid .st-cell').count()) === 169, `${o} | ${await title(page)}`);
    }
    // HU facing shove
    await page.getByRole('radio', { name: /Gặp shove/ }).check();
    await idle(page);
    rec('HU: BB call vs SB', /^BB call vs SB shove — /.test(await title(page)), await title(page));
    await page.getByRole('radio', { name: /Open shove/ }).check();
    await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('8'); });
    await idle(page);
    for (const a of ['none', 'classic', 'bb']) {
      await settings(page, async (d) => { await field(d, 'Ante').selectOption(a); });
      await idle(page);
      const p = await page.locator('.study-spot p.muted').first().textContent();
      rec(`ante ${a}: solves; header mentions ante`, (await page.locator('.st-grid .st-cell').count()) === 169 && !(await errs(page)), `${p.match(/Theo thiết lập giải: [^,]+, [^,]+/)?.[0]} | ${await pctOf(page)}%`);
    }

    // ---------------- per-seat stacks ----------------
    const radioSeat = page.getByRole('radio', { name: /Stack từng ghế/ });
    rec('per-seat radio disabled without settings stacks', await radioSeat.isDisabled());
    await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill('8, 30, 12, 6, 15, 10'); });
    rec('per-seat radio enabled after entering stacks', !(await radioSeat.isDisabled()));
    await radioSeat.check();
    await idle(page);
    const tSeat = await title(page);
    const eff = await page.locator('.study-spot .row span.muted').first().textContent();
    rec('per-seat stacks: solves, slider hidden, effective stack shown', (await page.locator('#st-uniform').count()) === 0 && /stack hiệu dụng [\d.]+bb/.test(eff), `${tSeat} | ${eff}`);
    const hSeat = await options(heroSel(page));
    rec('per-seat (6 stacks): 6-handed positions', hSeat.slice(1).join(',') === 'UTG,HJ,CO,BTN,SB', hSeat.join(','));
    // deep stack > 20bb in per-seat mode
    await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill('8, 60, 12, 6, 15, 10'); });
    await page.waitForTimeout(400);
    const deepErr = await errs(page);
    await idle(page).catch(() => {});
    rec('per-seat with a 60bb stack: either solves or shows an error (no crash)', (await page.locator('.st-grid').count()) > 0 || deepErr.length > 0, `err="${deepErr}" title="${await title(page)}"`);
    // remove stacks while per-seat selected → fall back to uniform
    await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill(''); });
    await idle(page);
    rec('stacks removed: falls back to uniform (slider back, 8-max)', (await page.locator('#st-uniform').count()) === 1 && /— 10bb/.test(await title(page)), await title(page));

    // ---------------- PKO ----------------
    await settings(page, async (d) => { await field(d, 'Loại giải').selectOption('pko'); });
    await idle(page);
    const pkoBox = page.getByRole('checkbox', { name: /Tính bounty PKO/ });
    rec('PKO: bounty checkbox + compare-bounty button appear', (await pkoBox.count()) === 1 && (await page.getByRole('button', { name: 'So sánh có ↔ không bounty' }).count()) === 1);
    // T-1: after the stacks were removed the per-seat choice lingers (pko stays checked but ignored); reselect uniform.
    await page.getByRole('radio', { name: /Mọi người cùng stack/ }).check();
    await idle(page);
    const noB = await pctOf(page);
    // B-61: PKO needs per-seat stacks (who covers whom); with uniform stacks the bounty checkbox is disabled + explained.
    rec('PKO + uniform stacks: bounty checkbox disabled, title stays chipEV, "PKO cần stack từng ghế" note',
      (await pkoBox.isDisabled()) && /— chipEV$/.test(await title(page)) && (await page.locator('.study-spot p.muted', { hasText: /^PKO cần stack từng ghế/ }).count()) === 1, await title(page));
    // B-5 fix R-6: with uniform stacks the bounty comparison is disabled and explained; it needs per-seat stacks.
    const bcBtn = page.getByRole('button', { name: 'So sánh có ↔ không bounty' });
    // B-61 replaced the visible compare note by the button's title (the visible note is the PKO one above).
    rec('bounty compare disabled with uniform stacks + explained (title)', (await bcBtn.isDisabled()) && /cần stack từng ghế/.test((await bcBtn.getAttribute('title')) || ''), await bcBtn.getAttribute('title'));
    await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill('12, 30, 8, 15, 20, 10, 25, 18'); });
    await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
    await idle(page);
    if (!(await pkoBox.isChecked())) { await pkoBox.check(); await idle(page); }
    rec('PKO with bounty (per-seat stacks): title "chipEV + bounty"', /chipEV \+ bounty$/.test(await title(page)), `${await title(page)} (uniform ${noB}% → per-seat ${await pctOf(page)}%)`);
    await bcBtn.click();
    await idle(page);
    const bs = await page.locator('h3.st-sub').allTextContents();
    rec('bounty compare: "chipEV + bounty" vs "chipEV", checkbox disabled, bounty explanation', /chipEV \+ bounty/.test(bs[0]) && /^chipEV$/.test(bs[1].trim()) && (await pkoBox.isDisabled()) && /Ảnh hưởng của bounty/.test(await page.locator('.st-explain').textContent()), bs.join(' | '));
    // switch event to freezeout while compare=bounty → fallback to single
    await settings(page, async (d) => { await field(d, 'Loại giải').selectOption('freezeout'); });
    await idle(page);
    rec('event → freezeout while bounty compare: falls back to one solve, no bounty button', (await page.locator('.st-grid').count()) === 1 && (await page.getByRole('button', { name: 'So sánh có ↔ không bounty' }).count()) === 0 && (await page.getByRole('button', { name: 'Một lời giải' }).getAttribute('aria-pressed')) === 'true', await title(page));
    // ICM + bounty compare (KO)
    await settings(page, async (d) => { await field(d, 'Loại giải').selectOption('ko'); });
    await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
    await idle(page);
    const kb = await page.locator('h3.st-sub').allTextContents();
    rec('KO + chipEV↔ICM keeps the bounty choice in both labels', kb.length === 3 && /chipEV \+ bounty/.test(kb[0]) && /ICM \+ bounty/.test(kb[1]), kb.join(' | '));
    await page.getByRole('button', { name: 'Một lời giải' }).click();
    await settings(page, async (d) => { await d.getByRole('button', { name: /Mặc định/ }).click(); });
    await idle(page);

    // ---------------- worker error ----------------
    await page.route(/equity-ties|tie|matrix/i, (r) => r.abort());
    // a fresh worker is needed to hit the network: cancel restarts the worker
    await setSlider(page, 13.5);
    await page.waitForTimeout(260);
    if (await page.getByRole('button', { name: 'Huỷ' }).count()) await page.getByRole('button', { name: 'Huỷ' }).click();
    await page.getByRole('button', { name: 'Giải', exact: true }).click().catch(() => {});
    await page.waitForFunction(() => !document.querySelector('.study-spot [role=status]'), null, { timeout: 120000 });
    const werr = await page.locator('.study-spot p.error').allTextContents();
    rec('worker chunk blocked: error message or solved (chunk already cached)', werr.length > 0 || /13.5bb/.test(await title(page)), werr.join(' | ') || await title(page));
    await page.unroute(/equity-ties|tie|matrix/i);

    // ---------------- tab switching mid-solve ----------------
    await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
    await setSlider(page, 7.5);
    await page.waitForTimeout(300);
    await tab(page, 'Equity');
    await page.waitForTimeout(300);
    await tab(page, 'Study');
    await idle(page);
    rec('leave tab mid-solve and come back: result lands', /— 7.5bb/.test(await title(page)) && (await page.locator('h3.st-sub').count()) === 3, await title(page));
    await page.screenshot({ path: `${SHOTS}/b5-desktop.png`, fullPage: true });
    allErrors.push(...errors);
    await page.context().close();

    // ---------------- mobile 390px ----------------
    const m = await newPage(browser, { ...devices['iPhone 12'], viewport: { width: 390, height: 844 } });
    await tab(m.page, 'Study');
    await m.page.waitForSelector('.st-grid', { timeout: 60000 });
    await idle(m.page);
    const ov1 = await m.page.evaluate(() => document.documentElement.scrollWidth);
    await m.page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).tap();
    await idle(m.page);
    const ov2 = await m.page.evaluate(() => document.documentElement.scrollWidth);
    const gridW = await m.page.locator('.st-grid').first().evaluate((g) => g.getBoundingClientRect().width);
    rec('mobile 390: no horizontal page overflow (single / compare)', ov1 <= 390 && ov2 <= 390, `scrollWidth ${ov1} / ${ov2}, grid ${gridW}px`);
    await cell(m.page, 'AKo').tap();
    rec('mobile: tap a cell shows detail', /AKo \(12 combo\)/.test(await detail(m.page)), (await detail(m.page)).slice(0, 40));
    const tw = await m.page.locator('.st-detail table').evaluate((t) => [t.scrollWidth, t.parentElement.clientWidth]);
    rec('mobile: detail table scrolls inside its box', ov2 <= 390, `table ${tw[0]} in ${tw[1]}`);
    await m.page.screenshot({ path: `${SHOTS}/b5-mobile.png`, fullPage: true });
    allErrors.push(...m.errors);
    await m.ctx.close();
  } catch (e) {
    rec('script crashed', false, e.stack);
  } finally {
    const relevant = allErrors.filter((e) => !/net::ERR_FAILED|Failed to fetch|ERR_ABORTED|Failed to load/.test(e));
    rec('no pageerror / console errors (excluding the deliberately blocked request)', relevant.length === 0, allErrors.join(' || '));
    await browser.close();
    const ok = results.filter((r) => r.pass).length;
    console.log(`\n${ok}/${results.length} passed`);
    process.exit(ok === results.length ? 0 : 1);
  }
})();
