// B-58 "Bàn của tôi" + B-60 satellite scenarios + B-61 PKO defaults, in the browser (desktop 1280×800, phone 390×844).
// Usage: node qa/scripts/b58-tester.cjs [baseUrl]   (expects `npx vite preview --port 4173`, or pass the URL)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const T = 120000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 300) : ''}`);
};

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('.dr-start');
  return { ctx, page };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const dialogOf = (page) => page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select, textarea').first();
const closed = (page) => page.waitForFunction(() => !document.querySelector('[role=dialog]'));
const sourceSel = (page) => page.getByRole('combobox', { name: 'Bàn', exact: true });
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: T });
const openCfg = async (page) => { if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click(); };

/** Settings drawer edits: `fn(dialog)` then Lưu. */
async function editSettings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = dialogOf(page);
  await d.getByRole('button', { name: 'Lưu' }).waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await closed(page);
}

const U1 = { stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], hero: 4, button: 2 };
async function setU1(page) {
  await editSettings(page, async (d) => {
    await d.getByRole('button', { name: /^Mặc định/ }).click();
    await field(d, 'Giai đoạn').selectOption('finalTable');
    await field(d, 'Stack từng ghế').fill(U1.stacks.join(', '));
    await field(d, 'Bounty từng ghế').fill(U1.bounties.join(', '));
    await field(d, 'Ghế của bạn').fill(String(U1.hero));
    await field(d, 'Ghế button').fill(String(U1.button));
  });
}

/** The shown table: per position its label, seat number, stack, bounty and status. */
const seatsShown = (page) => page.locator('.dr-table .dr-seat').evaluateAll((els) => els.map((el) => {
  const t = (sel) => el.querySelector(sel)?.textContent ?? null;
  return { pos: t('b'), seat: +(t('.dr-seatno') ?? 'ghế NaN').replace('ghế ', ''), stack: parseFloat([...el.querySelectorAll('span')].find((x) => /bb$/.test(x.textContent))?.textContent ?? ''), bounty: t('.dr-bounty'), status: t('.dr-act') };
}));

async function answerAndNext(page, key = 'f') {
  await page.keyboard.press(key);
  await page.waitForSelector('.dr-feedback');
}
const nextHand = async (page) => { await page.keyboard.press(' '); await spotReady(page); };

async function u1Table(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  await setU1(page);
  rec('1: the Bàn select defaults to Bàn của tôi with per-seat stacks', (await sourceSel(page).inputValue()) === 'table');
  await page.waitForFunction(() => /bạn ghế 4/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  const sum = await page.locator('.dr-config summary').textContent();
  rec('1: summary "Bàn của tôi · Bàn cuối … · 8 người · bạn ghế 4 (BB)"', /Bàn của tôi · Bàn cuối[^·]* · 8 người · bạn ghế 4 \(BB\) · ICM, PKO · 3 tình huống/.test(sum), sum);
  await openCfg(page);
  const plan = await page.locator('.dr-table-plan').textContent();
  rec('1: plan preview lists 4 "quá sâu" seats', (plan.match(/quá sâu/g) || []).length === 4, plan.slice(0, 300));
  rec('1: plan preview "Sẽ drill: call vs UTG+1 (19bb), …"', /Sẽ drill: call vs UTG\+1 \(19bb\); call vs HJ \(15bb\); call vs BTN \(12bb\)/.test(plan));
  rec('1: honest notes (deep seats approximate, static stacks)', /mô hình push\/fold/.test(plan) && /Stack không đổi giữa các ván/.test(plan));
  rec('1: hidden random-only controls (Giai đoạn, Số ghế, stack range)', (await page.getByLabel('Giai đoạn', { exact: true }).count()) === 0
    && (await page.getByLabel('Số ghế').count()) === 0 && (await page.getByLabel('Stack nhỏ nhất').count()) === 0);
  rec('1: Độ khó disabled with the Tự chọn title', (await page.getByLabel('Độ khó').isDisabled())
    && /luôn chạy như Tự chọn/.test(await page.locator('label.dr-level-pick').getAttribute('title')));
  await page.locator('.dr-start').click();
  const opponents = new Set();
  let ok = true, detail = '';
  for (let i = 0; i < 8; i++) {
    await spotReady(page);
    const seats = await seatsShown(page);
    for (const s of seats) {
      const want = U1.stacks[s.seat - 1];
      const b = U1.bounties[s.seat - 1];
      if (s.stack !== want || s.bounty !== `bounty ${b}×`) { ok = false; detail = JSON.stringify(s); }
    }
    const hero = seats.find((s) => s.status === 'bạn');
    const shover = seats.find((s) => s.status === 'shove');
    if (!hero || hero.pos !== 'BB' || hero.stack !== 8 || hero.seat !== 4) { ok = false; detail = `hero ${JSON.stringify(hero)}`; }
    if (!shover || !['UTG+1', 'HJ', 'BTN'].includes(shover.pos)) { ok = false; detail = `shover ${JSON.stringify(shover)}`; }
    else opponents.add(shover.pos);
    if (!(await page.getByLabel('Độ khó').isDisabled())) { ok = false; detail = 'Độ khó enabled'; }
    await answerAndNext(page);
    if (i < 7) await nextHand(page);
  }
  rec('1: 8 hands: stacks / bounties by seat, hero BB 8bb, call vs UTG+1 / HJ / BTN only, Độ khó disabled', ok, detail || [...opponents].join(','));
  rec('1: summary line "Bàn cuối … · Bàn của tôi" and "ghế N" labels', /Bàn cuối[^·]*· Bàn của tôi/.test(await page.locator('.dr-summary').textContent())
    && (await page.locator('.dr-seatno').count()) === 8);
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('gto.drillHistory:anon') || '[]'));
  const last = local[local.length - 1];
  rec('1: local record has spot.table.seats, stage finalTable, level null', !!last && Array.isArray(last.spot.table?.seats) && last.spot.table.stage === 'finalTable'
    && last.stage === 'finalTable' && last.spot.level === null, last && JSON.stringify(last.spot.table));

  // 4. Replay: answer against the best action until a mistake, then Báo cáo phiên → Drill lại.
  let mistake = null;
  for (let i = 0; i < 12 && !mistake; i++) {
    await nextHand(page);
    await page.keyboard.press('c');
    await page.waitForSelector('.dr-feedback');
    const g = (await page.locator('.dr-feedback').getAttribute('class')).match(/dr-g-(\w+)/)[1];
    if (!['best', 'correct'].includes(g)) mistake = await seatsShown(page);
    else {
      // Folding is the other option; try it on the next hand.
      await nextHand(page);
      await page.keyboard.press('f');
      await page.waitForSelector('.dr-feedback');
      const g2 = (await page.locator('.dr-feedback').getAttribute('class')).match(/dr-g-(\w+)/)[1];
      if (!['best', 'correct'].includes(g2)) mistake = await seatsShown(page);
    }
  }
  rec('4: a mistake was made on the table', !!mistake);
  if (mistake) {
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.waitForSelector('.dr-report');
    const groups = await page.locator('.dr-report').textContent();
    rec('4: report has a "Bàn của tôi" level row', /Bàn của tôi/.test(groups));
    await page.locator('.dr-report button.primary', { hasText: 'Drill lại' }).click();
    await spotReady(page);
    const seats = await seatsShown(page);
    const sameSeats = seats.every((s) => s.stack === U1.stacks[s.seat - 1] && s.bounty === `bounty ${U1.bounties[s.seat - 1]}×`);
    rec('4: replayed seats, stacks, bounties and "ghế N" labels equal the table', sameSeats && seats.length === 8 && seats.find((s) => s.status === 'bạn')?.seat === 4, JSON.stringify(seats.slice(0, 3)));
  }
  await ctx.close();
}

async function rotate(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  await setU1(page);
  await openCfg(page);
  await page.getByLabel(/Xoay button/).check();
  await page.waitForFunction(() => /xoay button/.test(document.querySelector('.dr-config summary')?.textContent ?? ''));
  await page.locator('.dr-start').click();
  const pos = new Set();
  let ok = true;
  for (let i = 0; i < 8; i++) {
    await spotReady(page);
    const seats = await seatsShown(page);
    if (!seats.every((s) => s.stack === U1.stacks[s.seat - 1])) ok = false;
    pos.add(seats.find((s) => s.status === 'bạn')?.pos);
    await answerAndNext(page);
    if (i < 7) await nextHand(page);
  }
  rec('2: Xoay button: ≥ 3 distinct hero positions over 8 hands, stacks by seat unchanged', pos.size >= 3 && ok, [...pos].join(','));
  await ctx.close();
}

async function noStacks(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  rec('3: default select is Bàn ngẫu nhiên without per-seat stacks', (await sourceSel(page).inputValue()) === 'random');
  await sourceSel(page).selectOption('table');
  rec('3: Bàn của tôi without stacks → start disabled, "Nhập stack từng ghế" line', (await page.locator('.dr-start').isDisabled())
    && /Bàn của tôi cần stack từng ghế trong Thiết lập giải/.test(await page.locator('.dr-table-need').textContent()));
  await page.getByRole('button', { name: 'Nhập stack từng ghế' }).click();
  const d = dialogOf(page);
  const input = field(d, 'Stack từng ghế');
  await input.waitFor();
  await page.waitForTimeout(200);
  rec('3: the link focuses the stacks field', await input.evaluate((el) => el === document.activeElement));
  await d.getByRole('button', { name: 'Huỷ' }).click().catch(() => d.getByRole('button', { name: 'Đóng' }).click());
  await closed(page);
  rec('3: Huỷ changes nothing', await page.locator('.dr-start').isDisabled());
  await page.getByRole('button', { name: 'Nhập stack từng ghế' }).click();
  await field(d, 'Stack từng ghế').fill('12, 30, 8, 15, 20, 10, 25, 18');
  await d.getByRole('button', { name: 'Lưu' }).click();
  await closed(page);
  await page.waitForFunction(() => !document.querySelector('.dr-start').disabled, null, { timeout: 15000 }).catch(() => {});
  rec('3: after Lưu the start button is enabled', !(await page.locator('.dr-start').isDisabled()));
  await ctx.close();
}

async function satellite(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  await editSettings(page, async (d) => {
    await field(d, 'Loại giải').selectOption('satellite');
    await field(d, 'Số người chơi').selectOption('100');
    await field(d, 'Giai đoạn').selectOption('bubble');
  });
  rec('5: satellite settings → Bàn ngẫu nhiên', (await sourceSel(page).inputValue()) === 'random');
  await page.getByLabel('Độ khó').selectOption('custom');
  await openCfg(page);
  await page.getByLabel('Mô hình EV').selectOption('icm');
  rec('5: Cấu hình explains the scenario stacks', /Satellite bubble: stack theo kịch bản/.test(await page.locator('.dr-config').textContent())
    && /\(satellite: theo kịch bản\)/.test(await page.locator('.dr-config summary').textContent()));
  await page.locator('.dr-start').click();
  const left = new Set();
  let maxHero = 0, lossOk = true, seatOk = true, n = 0, detail = '';
  for (let i = 0; i < 15; i++) {
    await spotReady(page);
    const sum = await page.locator('.dr-summary').textContent();
    left.add(+sum.match(/còn ([\d.]+)\//)[1]);
    const hero = (await seatsShown(page)).find((x) => x.status === 'bạn');
    maxHero = Math.max(maxHero, hero.stack);
    await answerAndNext(page, i % 2 ? 'f' : (await page.locator('.dr-play').textContent()).startsWith('Shove') ? 's' : 'c');
    const fb = await page.locator('.dr-grade-line').textContent();
    if (/mất/.test(fb)) {
      n++;
      if (!/% một ghế/.test(fb)) { seatOk = false; detail = fb; }
      const bb = fb.match(/≈ ([\d.]+)bb/);
      if (!bb || +bb[1] > hero.stack + 1e-9) { lossOk = false; detail = `${fb} (stack ${hero.stack})`; }
    }
    if (i < 14) await nextHand(page);
  }
  rec('5: players left in 11..13', [...left].every((x) => x >= 11 && x <= 13), [...left].join(','));
  rec('5: at least one hero stack > 28bb', maxHero > 28, String(maxHero));
  rec('5: every feedback with a loss shows "% một ghế"', seatOk, `${n} losses; ${detail}`);
  rec('5: no shown bb loss exceeds the hero stack', lossOk, detail);
  await ctx.close();
}

async function pko(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  await tab(page, 'Push/Fold');
  const box = page.getByLabel('Tính bounty PKO');
  await box.waitFor();
  rec('6: Push/Fold uniform: Tính bounty disabled with its title', (await box.isDisabled()) && !(await box.isChecked())
    && /PKO cần stack từng ghế \(ai cover ai\)/.test(await page.locator('label', { has: box }).getAttribute('title')));
  await editSettings(page, async (d) => { await field(d, 'Stack từng ghế').fill('10, 10, 10, 10, 10, 10, 10, 10'); });
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  const line = (await page.locator('.pf-bounty').textContent()) ?? '';
  rec('6: per-seat: enabled, ratio line', !(await box.isDisabled()) && (await box.isChecked()) && /Bounty TB ≈ [\d.]+ ?bb \([\d.]+× bounty khởi điểm\) ≈ [\d.]+× stack TB ở bàn/.test(line), line);
  rec('6: per-seat all-10bb: the > 1× warning', (await page.locator('.warn', { hasText: 'Bounty lớn hơn stack' }).count()) === 1);
  await page.getByRole('radio', { name: /Mọi người cùng stack/ }).check();
  await tab(page, 'Study');
  await page.waitForSelector('.study-spot');
  await page.getByRole('radio', { name: /Mọi người cùng stack/ }).check();
  const sbox = page.locator('.study-spot').getByLabel('Tính bounty PKO');
  rec('6: Study uniform: Tính bounty disabled and unchecked with its title', (await sbox.isDisabled()) && !(await sbox.isChecked())
    && /PKO cần stack từng ghế/.test(await page.locator('.study-spot label', { hasText: 'Tính bounty' }).getAttribute('title')));
  await ctx.close();
}

async function phone(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await setU1(page);
  await openCfg(page);
  await page.locator('.dr-table-plan').waitFor();
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  rec('7: phone 390×844: scrollWidth ≤ 390 with the plan preview open', w <= 390, String(w));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const only = process.argv[3];
  const parts = { u1Table, rotate, noStacks, satellite, pko, phone };
  for (const [k, f] of Object.entries(parts)) {
    if (only && !only.split(',').includes(k)) continue;
    try { await f(browser); } catch (e) { rec(`${k}: no exception`, false, e.message); }
  }
  await browser.close();
  rec('no console / page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
