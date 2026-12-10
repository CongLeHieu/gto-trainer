// B-58 QA tester exploration (round B-58): real tables in "Bàn của tôi" (9-seat FT, short table, hero SB, all deep),
// rotation edge (a turn with no drillable node), settings edited mid-run, satellite drills + replay + report, PKO
// Study ratio line, phone 390px, other tabs. Usage: node qa/scripts/b58-tester-explore.cjs [baseUrl] [parts]
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const T = 120000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 400) : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${String(detail).slice(0, 600)}`);

async function newPage(browser, opts = { viewport: { width: 1280, height: 800 } }) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('.dr-start');
  return { ctx, page };
}
const dialogOf = (page) => page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select, textarea').first();
const closed = (page) => page.waitForFunction(() => !document.querySelector('[role=dialog]'));
const sourceSel = (page) => page.getByRole('combobox', { name: 'Bàn', exact: true });
// Run / config errors of the drill (not the red EV cells of the feedback table).
const ERR_JS = () => [...document.querySelectorAll('.drill .error.small')].filter((e) => !e.closest('.dr-spot, .dr-feedback, .dr-report'));
const spotReady = (page) => page.waitForFunction((src) => (document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')) || eval(src)().length, `(${ERR_JS})`, { timeout: T });
const openCfg = async (page) => { if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click(); };
const summary = (page) => page.locator('.dr-config summary').textContent();
const drillError = (page) => page.evaluate((src) => eval(src)().map((e) => e.textContent).join(' | '), `(${ERR_JS})`);

async function editSettings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = dialogOf(page);
  await d.getByRole('button', { name: 'Lưu' }).waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await closed(page);
}
/** A table from defaults: { size, stage, left, stacks, bounties, hero, button, event }. */
async function setTable(page, t) {
  await editSettings(page, async (d) => {
    await d.getByRole('button', { name: /^Mặc định/ }).click();
    if (t.event) await field(d, 'Loại giải').selectOption(t.event);
    if (t.size) await field(d, 'Số ghế mỗi bàn').selectOption(String(t.size));
    await field(d, 'Giai đoạn').selectOption(t.stage || 'finalTable');
    if (t.left) await field(d, 'Số người còn lại').fill(String(t.left));
    await field(d, 'Stack từng ghế').fill(t.stacks.join(', '));
    if (t.bounties) await field(d, 'Bounty từng ghế').fill(t.bounties.join(', '));
    await field(d, 'Ghế của bạn').fill(String(t.hero));
    await field(d, 'Ghế button').fill(String(t.button));
  });
}
const seatsShown = (page) => page.locator('.dr-table .dr-seat').evaluateAll((els) => els.map((el) => {
  const t = (sel) => el.querySelector(sel)?.textContent ?? null;
  return { pos: t('b'), seat: +(t('.dr-seatno') ?? 'ghế NaN').replace('ghế ', ''), stack: parseFloat([...el.querySelectorAll('span')].find((x) => /bb$/.test(x.textContent))?.textContent ?? ''), bounty: t('.dr-bounty'), status: t('.dr-act') };
}));
const answer = async (page, key = 'f') => { await page.keyboard.press(key); await page.waitForSelector('.dr-feedback'); };
const next = async (page) => { await page.keyboard.press(' '); await spotReady(page); };
const playKey = async (page) => ((await page.locator('.dr-play').textContent()).startsWith('Shove') ? 's' : 'c');

/** Runs `hands` hands on the table and checks stacks by seat; returns the observed hero positions / node kinds / errors. */
async function runTable(page, t, hands, check = () => '') {
  await page.locator('.dr-start').click();
  const heroPos = new Set(), kinds = new Set();
  let bad = '', err = '';
  for (let i = 0; i < hands; i++) {
    await spotReady(page);
    err = await drillError(page);
    if (err) break;
    const seats = await seatsShown(page);
    for (const s of seats) if (s.stack !== t.stacks[s.seat - 1]) bad = `seat ${s.seat} shows ${s.stack}`;
    if (t.bounties) for (const s of seats) if (s.bounty !== `bounty ${t.bounties[s.seat - 1]}×`) bad = `seat ${s.seat} bounty ${s.bounty}`;
    const hero = seats.find((s) => s.status === 'bạn');
    if (!hero || hero.seat !== t.hero) bad = `hero ${JSON.stringify(hero)}`;
    heroPos.add(hero?.pos);
    const shover = seats.find((s) => s.status === 'shove');
    kinds.add(shover ? `call vs ${shover.pos}` : `open ${hero?.pos}`);
    if (shover && shover.stack > 20) bad = `shover > 20bb: ${JSON.stringify(shover)}`;
    const c = check(seats);
    if (c) bad = c;
    await answer(page, i % 2 ? 'f' : await playKey(page));
    if (i < hands - 1) await next(page);
  }
  return { heroPos, kinds, bad, err };
}

async function ft9(browser) {
  const { ctx, page } = await newPage(browser);
  const t = { size: 9, left: 9, stacks: [14, 9, 25, 18, 7, 40, 11, 16, 30], bounties: [2.5, 1, 4, 1.5, 1, 6, 2, 1, 3], hero: 7, button: 3 };
  await setTable(page, t);
  await page.waitForFunction(() => /bạn ghế 7/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  const s = await summary(page);
  rec('FT9: summary 9 người, hero seat 7 position, ICM, PKO', /Bàn của tôi · Bàn cuối[^·]* · 9 người · bạn ghế 7 \([A-Z+0-9]+\) · ICM, PKO · \d+ tình huống/.test(s), s);
  await openCfg(page);
  const lines = await page.locator('.dr-table-plan li').allTextContents();
  rec('FT9: plan preview has 9 seat lines, one "(bạn)"', lines.length === 9 && lines.filter((l) => /\(bạn\)/.test(l)).length === 1, lines.join(' / '));
  const deepLines = lines.filter((l) => /quá sâu/.test(l)).map((l) => l.split(' · ')[1]);
  info('FT9 plan', lines.join(' / '));
  rec('FT9: "quá sâu" only on seats > 20bb (3, 6, 9) that act before the hero', deepLines.every((x) => [3, 6, 9].includes(+x.replace('ghế ', ''))), deepLines.join(','));
  const r = await runTable(page, t, 8);
  rec('FT9: 8 hands, stacks/bounties by seat, hero seat 7, shovers ≤ 20bb', !r.bad && !r.err, r.bad || r.err || [...r.kinds].join(', '));
  rec('FT9: 9 "ghế N" labels', (await page.locator('.dr-seatno').count()) === 9);
  await ctx.close();
}

async function shortTable(browser) {
  const { ctx, page } = await newPage(browser);
  const t = { size: 6, left: 3, stacks: [9, 14, 6], bounties: [3, 2, 1], hero: 3, button: 1 };
  await setTable(page, t);
  await page.waitForFunction(() => /bạn ghế 3/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  const s = await summary(page);
  rec('3-handed: summary "3 người · bạn ghế 3 (BB)"', /3 người · bạn ghế 3 \(BB\)/.test(s), s);
  const r = await runTable(page, t, 6);
  rec('3-handed BB: 6 hands, calls vs BTN / SB only', !r.bad && !r.err && [...r.kinds].every((k) => /^call vs (BTN|SB)$/.test(k)), r.bad || r.err || [...r.kinds].join(', '));
  await ctx.close();
}

async function heroSB(browser) {
  const { ctx, page } = await newPage(browser);
  // 6-max, button seat 4 → SB seat 5 (hero 7bb... deep BTN 25)
  const t = { size: 6, left: 6, stacks: [14, 9, 18, 25, 12, 8], bounties: [2, 1, 1.5, 3, 1, 1], hero: 5, button: 4 };
  await setTable(page, t);
  await page.waitForFunction(() => /bạn ghế 5/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  rec('hero SB: summary "(SB)"', /bạn ghế 5 \(SB\)/.test(await summary(page)), await summary(page));
  await openCfg(page);
  const plan = await page.locator('.dr-table-plan').textContent();
  rec('hero SB: plan drills open SB and calls, BTN 25bb is "quá sâu"', /Sẽ drill: open shove ở SB/.test(plan) && /BTN · ghế 4 · 25bb[^\n]*quá sâu/.test(plan), plan.slice(0, 500));
  const r = await runTable(page, t, 10);
  rec('hero SB: 10 hands mix open and call nodes, no BTN shove', !r.bad && !r.err && [...r.kinds].some((k) => k.startsWith('open')) && [...r.kinds].some((k) => k.startsWith('call')) && ![...r.kinds].includes('call vs BTN'),
    r.bad || r.err || [...r.kinds].join(', '));
  await ctx.close();
}

async function allDeep(browser) {
  const { ctx, page } = await newPage(browser);
  await setTable(page, { size: 8, stacks: [45, 22, 28, 30, 60, 21, 33, 25], hero: 4, button: 2 });
  await page.waitForFunction(() => /Bàn của tôi/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  await page.waitForTimeout(300);
  const errs = [await drillError(page)];
  // T-3 (fixed by the fixer): rotation cannot help when every seat is over 20bb, so the error has no rotate hint.
  rec('all > 20bb: start disabled, plan error shown, no rotate hint (T-3)', (await page.locator('.dr-start').isDisabled()) && errs.some((e) => /không có tình huống push\/fold/.test(e)) && !errs.some((e) => /Xoay/.test(e)), errs.join(' | '));
  await openCfg(page);
  const preview = await page.locator('.dr-table-plan').textContent().catch(() => '');
  info('all deep preview', preview);
  await page.getByLabel(/Xoay button/).check();
  await page.waitForTimeout(300);
  const errs2 = [await drillError(page)].filter(Boolean);
  rec('all > 20bb + rotate: still disabled, no rotate hint', (await page.locator('.dr-start').isDisabled()) && errs2.length > 0 && !errs2.some((e) => /Xoay/.test(e)), errs2.join(' | '));
  info('all deep rotate summary', await summary(page));
  await ctx.close();
}

/** Rotation where one button position has no drillable node (hero 30bb at UTG). */
async function rotateTrap(browser) {
  const { ctx, page } = await newPage(browser);
  const t = { size: 6, left: 6, stacks: [30, 10, 12, 9, 15, 11], hero: 1, button: 4, event: 'freezeout' };
  await setTable(page, t); // turn 0: hero UTG 30bb → no node
  await page.waitForFunction(() => /bạn ghế 1/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  await openCfg(page);
  await page.getByLabel(/Xoay button/).check();
  await page.waitForFunction(() => /xoay button/.test(document.querySelector('.dr-config summary')?.textContent ?? ''));
  const sum = await summary(page);
  const errs = [await drillError(page)];
  rec('rotate, hero 30bb UTG at the current button: start enabled (other buttons have nodes)', !(await page.locator('.dr-start').isDisabled()),
    `summary: ${sum}; errors: ${errs.join(' | ')}`);
  await ctx.close();

  // Same table, button 5: turn 0 hero BB; the rotation reaches hero UTG at turn 5.
  const { ctx: c2, page: p2 } = await newPage(browser);
  const t2 = { ...t, button: 5 };
  await setTable(p2, t2);
  await p2.waitForFunction(() => /bạn ghế 1/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  await openCfg(p2);
  await p2.getByLabel(/Xoay button/).check();
  await p2.waitForFunction(() => /xoay button/.test(document.querySelector('.dr-config summary')?.textContent ?? ''));
  const r = await runTable(p2, t2, 30);
  rec('rotate through the hero-UTG button (30 hands): no drill error', !r.err, `${r.err} | positions seen: ${[...r.heroPos].join(',')}`);
  if (r.err) info('rotate trap: Thử lại button present', await p2.getByRole('button', { name: 'Thử lại' }).count());
  await c2.close();
}

async function midRunEdit(browser) {
  const { ctx, page } = await newPage(browser);
  const t = { size: 8, stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], hero: 4, button: 2 };
  await setTable(page, t);
  await page.waitForFunction(() => /bạn ghế 4/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: T });
  await page.locator('.dr-start').click();
  await spotReady(page);
  await answer(page, 'f');
  // Edit seat 6 (UTG+1) 19 → 17 in the drawer while the drill runs.
  await editSettings(page, async (d) => { await field(d, 'Stack từng ghế').fill('45, 12, 28, 8, 60, 17, 33, 15'); });
  const btn = await page.locator('.dr-start').textContent();
  rec('mid-run settings edit: "Áp dụng & chia lại" + warning', btn === 'Áp dụng & chia lại' && (await page.locator('.warn', { hasText: 'Cấu hình hoặc thiết lập giải đã đổi' }).count()) === 1, btn);
  await openCfg(page);
  const plan = await page.locator('.dr-table-plan').textContent();
  rec('mid-run settings edit: plan preview shows the new 17bb', /call vs UTG\+1 \(17bb\)/.test(plan), plan.slice(0, 300));
  await page.locator('.dr-start').click();
  await spotReady(page);
  const seats = await seatsShown(page);
  rec('mid-run settings edit: next spot uses seat 6 = 17bb', seats.find((s) => s.seat === 6)?.stack === 17, JSON.stringify(seats.find((s) => s.seat === 6)));
  // Config change mid-run (Xoay button) → Áp dụng
  await answer(page, 'f');
  await openCfg(page);
  await page.getByLabel(/Xoay button/).check();
  rec('mid-run config edit (Xoay button): "Áp dụng & chia lại"', (await page.locator('.dr-start').textContent()) === 'Áp dụng & chia lại');
  // Switch source mid-run to random and back
  await sourceSel(page).selectOption('random');
  rec('mid-run source switch to Bàn ngẫu nhiên: level controls re-enabled', !(await page.getByLabel('Độ khó').isDisabled()));
  await sourceSel(page).selectOption('table');
  await page.locator('.dr-start').click();
  await spotReady(page);
  rec('mid-run source back to table: spot shows "ghế N"', (await page.locator('.dr-seatno').count()) === 8, await drillError(page));
  // Removing the per-seat stacks mid-run
  await editSettings(page, async (d) => { await field(d, 'Bounty từng ghế').fill(''); await field(d, 'Stack từng ghế').fill(''); });
  await page.waitForTimeout(300);
  rec('mid-run stacks removed: start disabled + "Nhập stack từng ghế" line', (await page.locator('.dr-start').isDisabled()) && (await page.locator('.dr-table-need').count()) === 1,
    await page.locator('.dr-start').textContent());
  rec('mid-run stacks removed: current spot still shown, no crash', (await page.locator('.dr-spot').count()) === 1);
  await ctx.close();
}

async function satellite(browser) {
  const { ctx, page } = await newPage(browser);
  await editSettings(page, async (d) => {
    await d.getByRole('button', { name: /^Mặc định/ }).click();
    await field(d, 'Loại giải').selectOption('satellite');
    await field(d, 'Số người chơi').selectOption('100');
    await field(d, 'Giai đoạn').selectOption('bubble');
  });
  await page.getByLabel('Độ khó').selectOption('custom');
  await openCfg(page);
  await page.getByLabel('Mô hình EV').selectOption('icm');
  await page.locator('.dr-start').click();
  let safe = 0, seatLine = 0, chipLine = 0, losses = 0, lossNoSeat = 0, worstBb = 0, foldBig = 0, n = 0;
  const left = new Set();
  for (let i = 0; i < 24; i++) {
    await spotReady(page);
    const err = await drillError(page);
    if (err) { rec('satellite: no drill error', false, err); break; }
    n++;
    const sum = await page.locator('.dr-summary').textContent();
    left.add(+sum.match(/còn ([\d.]+)\//)[1]);
    const seats = await seatsShown(page);
    const hero = seats.find((x) => x.status === 'bạn');
    if (hero.stack > 28) safe++;
    // Answer the worse-looking action half of the time to see losses.
    await answer(page, i % 3 === 0 ? 'f' : await playKey(page));
    const fb = await page.locator('.dr-feedback').textContent();
    if (/Bạn có ≈ [\d.]+% một ghế nếu fold; (shove|call) ≈ [\d.]+%/.test(fb)) seatLine++;
    if (/chip thừa gần như không có giá trị/.test(fb)) chipLine++;
    const gl = await page.locator('.dr-grade-line').textContent();
    if (/mất/.test(gl)) {
      losses++;
      if (!/% một ghế/.test(gl)) lossNoSeat++;
      const bb = gl.match(/≈ ([\d.]+)bb/);
      if (bb) worstBb = Math.max(worstBb, +bb[1] / hero.stack);
    }
    if (/tốt nhất là fold/.test(gl) && hero.stack > 28) foldBig++;
    if (i < 23) await next(page);
  }
  rec('satellite: players left in 11..13', [...left].every((x) => x >= 11 && x <= 13), [...left].join(','));
  rec('satellite: a safe hero (> 28bb) occurs', safe > 0, `${safe}/${n}`);
  rec('satellite: every feedback has the "% một ghế" seat-equity line', seatLine === n, `${seatLine}/${n}`);
  rec('satellite: every loss shows "% một ghế"', lossNoSeat === 0, `${losses} losses`);
  rec('satellite: no bb loss exceeds the hero stack', worstBb <= 1 + 1e-9, `max loss/stack ${worstBb.toFixed(3)}`);
  info('satellite: "chip thừa" line count / fold-best with big stack', `${chipLine} / ${foldBig}`);
  // Session report: "% ghế" in the worst list, then replay a satellite record.
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report');
  const rep = await page.locator('.dr-report').textContent();
  rec('satellite report: worst list in "% ghế", not "% pool"', /% ghế\)/.test(rep) && !/% pool\)/.test(rep), (rep.match(/\([\d.]+% [a-zà-ỹ ]+\)/g) || []).slice(0, 4).join(' '));
  const replayBtn = page.locator('.dr-report button.primary', { hasText: 'Drill lại' });
  if (await replayBtn.count()) {
    await replayBtn.click();
    await spotReady(page);
    const err = await drillError(page);
    const banner = await page.locator('.dr-replay-banner').textContent().catch(() => '');
    await answer(page, 'f');
    const fb = await page.locator('.dr-feedback').textContent();
    rec('satellite replay: spot shown, feedback keeps the "% một ghế" seat line', !err && /Drill lại lỗi/.test(banner) && /% một ghế nếu fold/.test(fb), err || banner);
  } else info('satellite: no mistakes to replay', '');
  await ctx.close();
}

async function studyPko(browser) {
  const { ctx, page } = await newPage(browser);
  await editSettings(page, async (d) => {
    await d.getByRole('button', { name: /^Mặc định/ }).click();
    await field(d, 'Loại giải').selectOption('pko');
    await field(d, 'Stack từng ghế').fill('10, 25, 12, 30, 15, 20, 18, 9');
  });
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.waitForSelector('.study-spot');
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  const box = page.locator('.study-spot').getByLabel('Tính bounty PKO');
  if (!(await box.isChecked())) await box.check();
  await page.waitForTimeout(500);
  const txt = await page.locator('.study-spot').textContent();
  const m = txt.match(/Bounty TB ≈ [\d.]+ ?bb \([\d.]+× bounty khởi điểm\) ≈ [\d.]+× stack hiệu dụng/);
  rec('Study per-seat PKO: ratio line with "stack hiệu dụng"', !!m, m ? m[0] : txt.slice(0, 300));
  info('Study per-seat PKO warn', (await page.locator('.study-spot .warn').allTextContents()).join(' | '));
  // Push/Fold mixed stacks: ratio line + warning per ratio
  await page.locator('nav button', { hasText: 'Push/Fold 8–9 người' }).first().click();
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  const pf = await page.locator('.pf-bounty').textContent();
  const ratio = +((pf.match(/≈ ([\d.]+)× stack TB/) || [])[1]);
  const warn = await page.locator('.warn', { hasText: 'Bounty lớn hơn stack' }).count();
  rec('Push/Fold mixed stacks: warning shown iff ratio > 1', (ratio > 1) === (warn === 1), `${pf} | warn ${warn}`);
  await ctx.close();
}

async function phone(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const t = { size: 9, left: 9, stacks: [14, 9, 25, 18, 7, 40, 11, 16, 30], bounties: [2.5, 1, 4, 1.5, 1, 6, 2, 1, 3], hero: 7, button: 3 };
  await setTable(page, t);
  await openCfg(page);
  await page.locator('.dr-table-plan').waitFor();
  const sw = () => page.evaluate(() => document.documentElement.scrollWidth);
  rec('phone: plan preview (9 seats) no horizontal scroll', (await sw()) <= 390, String(await sw()));
  const row = await page.locator('.drill .row').first().boundingBox();
  rec('phone: start row fits the viewport', row.x + row.width <= 390, JSON.stringify(row));
  await page.locator('.dr-start').click();
  await spotReady(page);
  rec('phone: table spot (9 seats + ghế N) no horizontal scroll', (await sw()) <= 390, String(await sw()));
  await page.locator('.dr-actions button').last().click();
  await page.waitForSelector('.dr-feedback');
  rec('phone: table feedback no horizontal scroll', (await sw()) <= 390, String(await sw()));
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report');
  rec('phone: session report no horizontal scroll', (await sw()) <= 390, String(await sw()));
  await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/b58-explore-phone.png` : '/dev/null', fullPage: true }).catch(() => {});
  await ctx.close();
}

async function otherTabs(browser) {
  const { ctx, page } = await newPage(browser);
  const names = await page.locator('nav button').allTextContents();
  const bad = [];
  for (const n of names) {
    await page.locator('nav button', { hasText: n }).first().click();
    await page.waitForTimeout(700);
    if (await page.locator('.error').count()) bad.push(`${n}: ${(await page.locator('.error').allTextContents()).join(';')}`);
  }
  rec('other tabs: every tab opens without an error line', bad.length === 0, `${names.join(', ')} ${bad.join(' | ')}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const only = process.argv[3];
  const parts = { ft9, shortTable, heroSB, allDeep, rotateTrap, midRunEdit, satellite, studyPko, phone, otherTabs };
  for (const [k, f] of Object.entries(parts)) {
    if (only && !only.split(',').includes(k)) continue;
    try { await f(browser); } catch (e) { rec(`${k}: no exception`, false, e.message.split('\n')[0]); }
  }
  await browser.close();
  rec('no console / page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
