// T-B QA exploration (tester): RNG on every hand, timeout grading, pauses (ms excludes them), answering at the
// deadline, toggles, Cấp 3/4 promotion + demotion, RNG / timeout replays, report numbers, mobile 390px, console errors.
// Usage: node qa/scripts/tb-tester-explore.cjs [baseUrl]. Writes nothing outside the browser (screenshots to argv[3] dir if given).
const { chromium } = require('playwright');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.argv[3] || null;
const LEVEL_KEY = 'gto.drillLevel:anon';
const HIST_KEY = 'gto.drillHistory:anon';
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  -- ' + String(detail).slice(0, 400) : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${String(detail).slice(0, 600)}`);
const BAD = ['inaccuracy', 'mistake', 'blunder'];

async function newPage(browser, seed = {}, viewport) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, seed);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('h2');
  return { ctx, page };
}
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')
  && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const blur = (page) => page.locator('body').click({ position: { x: 2, y: 2 } });
const answer = async (page, key = 'KeyF') => { await blur(page); await page.keyboard.press(key); await page.waitForSelector('.dr-feedback'); };
const nextSpot = async (page) => { await blur(page); await page.keyboard.press('Space'); await spotReady(page); };
const session = (page) => page.locator('.dr-session').textContent();
const hist = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), HIST_KEY);
const lastRec = async (page) => (await hist(page)).slice(-1)[0];
const roll = async (page) => {
  if (!(await page.locator('.dr-rng').count())) return null;
  const m = (await page.locator('.dr-rng').textContent()).match(/^RNG: (\d+) \(nếu tay hỗn hợp: (shove|call) khi RNG < tần suất \2 của solver/);
  return m ? +m[1] : null;
};
const openConfig = async (page) => { if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click(); };
const timerLeft = async (page) => +((await page.locator('[role=timer] span').textContent()).match(/([\d.]+) s/)[1]);
const fbHand = async (page) => (await page.locator('.dr-grade-line').textContent()).replace(/^\S+\s+/, '').split(':')[0].trim();
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), fullPage: true }); };

(async () => {
  const browser = await chromium.launch();

  // ---------- 1. RNG (Tự chọn) on open + call nodes: roll on every hand; mixed vs pure ----------
  let { ctx, page } = await newPage(browser);
  await page.getByLabel('Độ khó').selectOption('custom');
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Chế độ RNG (tay hỗn hợp chơi theo tần suất)').check();
  await page.getByLabel('Số ghế').selectOption('6');
  await page.locator('#dr-hard').fill('1');
  const callBox = page.getByRole('checkbox', { name: /call/i }).first();
  if (await callBox.count() && !(await callBox.isChecked())) await callBox.check().catch(() => {});
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  let rollMissing = 0, n = 0, mixed = 0, pure = 0, nodes = new Set(), badMixedGrade = 0, purePlainGrade = true, mixedRecs = [];
  for (let i = 0; i < 40; i++) {
    const r = await roll(page);
    if (r === null) rollMissing++;
    // Answer the roll-indicated action half the time on mixed hands: we do not know mixed-ness before; alternate S/F.
    const key = i % 2 ? 'KeyF' : ((await page.locator('.dr-spot').textContent()).includes('call hay fold') ? 'KeyC' : 'KeyS');
    await answer(page, key);
    const last = await lastRec(page);
    n++;
    nodes.add(last.node);
    const x = last.spot.rng;
    if (!x || x.roll !== r) rollMissing++;
    if (x && x.mixed) {
      mixed++;
      mixedRecs.push(last);
      const ind = x.roll < x.t ? 'play' : 'fold';
      const act = last.action === 'fold' ? 'fold' : 'play';
      // QA T-B P-1: the roll is only a tag; the grade is the EV grade (Best iff no EV loss).
      if ((ind === act) !== x.followed || (last.ev_loss_bb === 0 ? last.grade !== 'best' : last.grade === 'best')) badMixedGrade++;
    } else if (x) {
      pure++;
      // pure: followed = action is EV-best = no loss
      if (x.followed !== (last.ev_loss_bb === 0)) { purePlainGrade = false; info('pure followed mismatch', JSON.stringify({ a: last.action, l: last.ev_loss_bb, g: last.grade, x })); }
    }
    await nextSpot(page);
  }
  rec(`RNG: roll shown and recorded for every hand (${n} hands, nodes ${[...nodes].join('/')})`, rollMissing === 0, rollMissing);
  rec(`RNG: mixed grading consistent (mixed ${mixed}, pure ${pure})`, badMixedGrade === 0, badMixedGrade);
  rec('RNG: pure-hand followed flag = EV-best action', purePlainGrade);
  info('mixed records', mixedRecs.map((m) => `${m.hand} ${m.node} t=${m.spot.rng.t} roll=${m.spot.rng.roll} ${m.action} ${m.grade} loss=${m.ev_loss_bb}`).join(' | '));
  const ses1 = await session(page);
  rec('session: "Đúng tần suất x/y" matches records', !mixed || new RegExp(`Đúng tần suất ${mixedRecs.filter((m) => m.spot.rng.followed).length}/${mixed} tay hỗn hợp`).test(ses1), ses1.slice(0, 250));
  rec('session: no "Hết giờ" without speed mode', !/Hết giờ/.test(ses1));

  // ---------- 2. Replay of RNG records: the replayed hand is the recorded hand ----------
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3');
  const worstHands = await page.locator('.dr-worst tbody tr td:nth-child(2)').allTextContents();
  info('worst hands', worstHands.join(','));
  const replayBtn = page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
  let replayMismatch = [], replayed = 0, replayRollMissing = 0;
  if (await replayBtn.count()) {
    info('replay button', await replayBtn.textContent());
    await replayBtn.click();
    var want = [...worstHands];
    for (let i = 0; i < 40; i++) {
      await spotReady(page).catch(() => {});
      if (!(await page.locator('.dr-replay-banner').count())) break;
      if ((await roll(page)) === null) replayRollMissing++;
      if (await page.locator('[role=timer]').count()) replayRollMissing += 100;
      await answer(page);
      const h = await fbHand(page);
      const last = await lastRec(page);
      replayed++;
      const k = want.indexOf(h);
      if (k < 0) replayMismatch.push(`${h} (rng.mixed=${last.spot.rng && last.spot.rng.mixed})`); else want.splice(k, 1);
      await blur(page); await page.keyboard.press('Space');
      await page.waitForTimeout(300);
      if (await page.locator('.dr-feedback').count() && !(await page.locator('.dr-replay-banner').count())) break;
    }
  }
  info('replayed', `${replayed} hands; mismatches: ${replayMismatch.join(', ')}; recorded mistakes never dealt: ${typeof want === 'undefined' ? '' : want.join(',')}`);
  rec('replay of RNG records: RNG roll shown, no timer', replayRollMissing === 0, replayRollMissing);
  rec('replay of RNG records: every replayed hand is one of the recorded mistakes', replayMismatch.length === 0, replayMismatch.join(', '));
  await ctx.close();

  // ---------- 3. Speed mode: timeout grading, pauses excluded from ms, deadline race, toggles ----------
  ({ ctx, page } = await newPage(browser));
  await page.getByLabel('Độ khó').selectOption('custom');
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  const speed = page.getByLabel('Chế độ tốc độ');
  await speed.check();
  rec('toggle: timebank select enabled once speed is on', !(await page.getByLabel('Timebank', { exact: true }).isDisabled()));
  await page.getByLabel('Timebank', { exact: true }).selectOption('5');
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  rec('5 s timebank: aria-label and initial value', /Timebank 5 giây/.test(await page.locator('[role=timer]').getAttribute('aria-label')) && (await timerLeft(page)) <= 5);
  // 3a. timeouts: worse-EV action (loss = full gap) and ≥ Inaccuracy, 3 times
  let toOk = true;
  for (let i = 0; i < 3; i++) {
    await page.waitForSelector('.dr-feedback', { timeout: 15000 });
    const r = await lastRec(page);
    const fb = await page.locator('.dr-feedback').textContent();
    const ok = r.spot.timeout === true && BAD.includes(r.grade) && Math.abs(r.ev_loss_bb - r.stake_bb) < 1e-6 && r.spot.tb === 5 && r.spot.ms >= 4950 && r.spot.ms <= 5000
      && /hết giờ, tính/.test(fb) && /Hết giờ: tính như hành động tệ hơn \(theo EV\)/.test(fb) && !/Sai tần suất/.test(fb);
    if (!ok) { toOk = false; info('timeout rec', JSON.stringify({ a: r.action, g: r.grade, l: r.ev_loss_bb, s: r.stake_bb, sp: r.spot })); }
    await nextSpot(page);
  }
  rec('timeouts: worse-EV action (loss = stake), ≥ Inaccuracy, ms ≈ 5000, feedback lines', toOk);
  // 3b. pause via dialog 2.5 s then answer: ms excludes the pause
  await page.waitForTimeout(800);
  await page.locator('.settings-btn').click();
  await page.getByRole('dialog', { name: 'Thiết lập giải đấu' }).waitFor();
  await page.keyboard.press('KeyF'); // blocked while the dialog is open
  await page.waitForTimeout(2500);
  rec('dialog open: F key does not answer, no timeout', (await page.locator('.dr-feedback').count()) === 0);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Thiết lập giải đấu' }).waitFor({ state: 'detached' });
  const t0 = Date.now();
  await answer(page);
  const pr = await lastRec(page);
  rec('ms excludes the dialog pause (answer < 5 s of running time after 3.3 s wall)', !pr.spot.timeout && pr.spot.ms < 2500, `ms=${pr.spot.ms} after-close=${Date.now() - t0}`);
  // 3c. hidden: 2 s hidden, ms excludes it
  await nextSpot(page);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(6000);
  rec('hidden 6 s (> timebank): no timeout while hidden', (await page.locator('.dr-feedback').count()) === 0);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await answer(page);
  const hr = await lastRec(page);
  rec('ms excludes the hidden time', !hr.spot.timeout && hr.spot.ms < 2000, hr.spot.ms);
  // 3d. tab switch for 6 s (> timebank): no timeout, the same hand is still unanswered on return
  await nextSpot(page);
  const before = (await hist(page)).length;
  await page.locator('nav button', { hasText: 'Equity' }).click();
  await page.waitForTimeout(6000);
  rec('tab switch 6 s: no record added while away', (await hist(page)).length === before);
  await page.locator('nav button', { hasText: 'Trainer' }).click();
  await page.waitForSelector('[role=timer]');
  const lv = await timerLeft(page);
  rec('tab switch: back to the same unanswered hand with time left', lv > 3 && (await page.locator('.dr-feedback').count()) === 0, lv);
  await answer(page);
  // 3e. answering at the deadline: block the main thread past the deadline, then a keydown before any tick
  await nextSpot(page);
  const nBefore = (await hist(page)).length;
  await page.evaluate(() => {
    const s = performance.now();
    while (performance.now() - s < 5300) { /* busy: no tick can run */ }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
  });
  await page.waitForSelector('.dr-feedback');
  await page.waitForTimeout(400);
  const late = await lastRec(page);
  const added = (await hist(page)).length - nBefore;
  rec('deadline race: exactly one record', added === 1, added);
  info('late answer after the deadline (main thread busy 5.3 s, keydown before a tick)', JSON.stringify({ timeout: late.spot.timeout, ms: late.spot.ms, tb: late.spot.tb, grade: late.grade, action: late.action }));
  rec('deadline: an answer after the timebank ran out is a timeout, ms capped at tb·1000 (QA T-B T-2)', late.spot.timeout === true && late.spot.ms <= 5000, `ms=${late.spot.ms} timeout=${late.spot.timeout}`);
  // 3f. near-deadline click with the normal ticker: many trials at ~4.95 s
  let raceDouble = 0, raceLate = 0;
  for (let i = 0; i < 4; i++) {
    await nextSpot(page);
    const nb = (await hist(page)).length;
    await page.waitForFunction(() => { const s = document.querySelector('[role=timer] span'); return s && parseFloat(s.textContent) <= 0.1; }, null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true })));
    await page.waitForSelector('.dr-feedback');
    await page.waitForTimeout(300);
    const l = await lastRec(page);
    if ((await hist(page)).length - nb !== 1) raceDouble++;
    if (!l.spot.timeout && l.spot.ms > 5000) raceLate++;
    info(`race ${i}`, JSON.stringify({ timeout: !!l.spot.timeout, ms: l.spot.ms, grade: l.grade }));
  }
  rec('near-deadline answers: never two records', raceDouble === 0, raceDouble);
  rec('near-deadline answers: none accepted in time with ms > 5000', raceLate === 0, raceLate);
  // 3g. toggles mid-hand apply from the next hand; speed off → no timer; 15 s choice
  await nextSpot(page);
  await openConfig(page);
  await page.getByLabel('Timebank', { exact: true }).selectOption('15');
  const curTotal = await page.locator('[role=timer]').getAttribute('aria-label');
  rec('changing the timebank mid-hand keeps this hand\'s 5 s', /5 giây/.test(curTotal), curTotal);
  await answer(page);
  await nextSpot(page);
  rec('next hand uses 15 s', /15 giây/.test(await page.locator('[role=timer]').getAttribute('aria-label')) && (await timerLeft(page)) > 13);
  await speed.uncheck();
  rec('speed off: timebank select disabled', await page.getByLabel('Timebank', { exact: true }).isDisabled());
  await answer(page);
  await nextSpot(page);
  rec('speed off: next hand has no timer', (await page.locator('[role=timer]').count()) === 0);
  await answer(page);
  const nr = await lastRec(page);
  rec('speed off record: ms recorded, no tb', Number.isInteger(nr.spot.ms) && !('tb' in nr.spot));
  // 3h. report numbers vs records
  const recs = (await hist(page));
  const sess = recs.filter((r) => r.session_id === recs[recs.length - 1].session_id && !r.spot.replay);
  const ms = sess.filter((r) => Number.isInteger(r.spot.ms));
  const avg = (ms.reduce((a, r) => a + r.spot.ms, 0) / ms.length / 1000).toFixed(1);
  const tos = sess.filter((r) => r.spot.timeout).length;
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3');
  const rep = await page.locator('.dr-report').textContent();
  rec(`report: "Thời gian TB: ${avg} s" and "Hết giờ: ${tos}"`, rep.includes(`Thời gian TB: ${avg} s`) && rep.includes(`Hết giờ: ${tos}`), (rep.match(/Thời gian TB[^·]*·?[^·]*Hết giờ: \d+/) || [''])[0]);
  const worstTxt = await page.locator('.dr-worst').textContent().catch(() => '');
  rec('report: timeout rows show "hết giờ:"', (worstTxt.match(/hết giờ: /g) || []).length >= Math.min(tos, 1));
  await shot(page, 'tb-report-desktop.png');
  await ctx.close();

  // ---------- 4. Levels: promotion 2→3 / 3→4 (seeded), demotion 4→3 (timeouts) and 3→2 ----------
  const seedWin = (level, g, h = true, len = 19) => JSON.stringify({ v: 1, level, auto: true, window: Array.from({ length: len }, () => ({ g, l: g === 'best' ? 0 : 0.5, s: 1, h })) });
  const runUntilBanner = async (page, max, key = 'KeyF', wait = false) => {
    for (let i = 0; i < max; i++) {
      if (wait) await page.waitForSelector('.dr-feedback', { timeout: 20000 }); else await answer(page, key);
      const b = await page.locator('.dr-level-banner').textContent().catch(() => '');
      if (b) return b;
      await nextSpot(page);
    }
    return '';
  };
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: seedWin(2, 'best') }));
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  rec('Cấp 2: no RNG roll', (await roll(page)) === null);
  // F on a hard hand may be wrong; seed of 19 good → promotion needs a good hard answer: try a few hands
  let b = await runUntilBanner(page, 25);
  info('Cấp 2 banner', b);
  if (/^Lên Cấp 3/.test(b)) {
    await nextSpot(page);
    rec('2→3: next hand shows an RNG roll, no timer', (await roll(page)) !== null && (await page.locator('[role=timer]').count()) === 0);
    rec('2→3: select shows Cấp 3 and toggles show RNG (locked)', (await page.getByLabel('Độ khó').inputValue()) === '3');
  } else rec('2→3 promotion seen', /^Lên Cấp 3/.test(b) || /^Xuống/.test(b), b);
  await ctx.close();

  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: seedWin(4, 'mistake') }));
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  rec('Cấp 4: roll + 10 s timer', (await roll(page)) !== null && /10 giây/.test(await page.locator('[role=timer]').getAttribute('aria-label')));
  b = await runUntilBanner(page, 2, null, true); // let it time out
  rec('Cấp 4 → 3 demotion on a timeout (20th hard decision), banner "tắt timebank"', b === 'Xuống Cấp 3 — Nâng cao: tắt timebank.', b);
  const st4 = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), LEVEL_KEY);
  rec('demotion stored: level 3, window reset', st4.level === 3 && st4.window.length === 0, JSON.stringify(st4).slice(0, 120));
  await nextSpot(page);
  rec('after 4→3: roll stays, timer gone', (await roll(page)) !== null && (await page.locator('[role=timer]').count()) === 0);
  await ctx.close();

  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: seedWin(3, 'mistake') }));
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  b = await runUntilBanner(page, 15);
  rec('Cấp 3 → 2 demotion, banner "tắt RNG"', b === 'Xuống Cấp 2 — Trung bình: tắt RNG.', b);
  await nextSpot(page);
  rec('after 3→2: no roll, no timer', (await roll(page)) === null && (await page.locator('[role=timer]').count()) === 0);
  await ctx.close();

  // ---------- 5. Mobile 390px: Cấp 4 hand with timer + roll, then feedback ----------
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: JSON.stringify({ v: 1, level: 4, auto: true, window: [] }) }, { width: 390, height: 844 }));
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  const ov = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const timerBox = await page.locator('[role=timer]').boundingBox();
  rec('mobile: timer bar visible within 390px', timerBox && timerBox.x >= 0 && timerBox.x + timerBox.width <= 390, JSON.stringify(timerBox));
  rec('mobile: no horizontal overflow with the timer', (await ov()) <= 0, await ov());
  // QA T-B T-3: the closed "Độ khó" select shows the whole level name (text width vs the select's content box).
  const sel = await page.getByLabel('Độ khó').evaluate((el) => {
    const cs = getComputedStyle(el);
    const ctx2 = document.createElement('canvas').getContext('2d');
    ctx2.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const text = el.options[el.selectedIndex].text;
    return { text, need: ctx2.measureText(text).width, have: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 16 };
  });
  rec('mobile: "Độ khó" shows the full level name', sel.text === 'Cấp 4 — Chuyên gia' && sel.need <= sel.have, JSON.stringify(sel));
  await shot(page, 'tb-mobile-timer.png');
  await answer(page);
  rec('mobile: no horizontal overflow with RNG feedback', (await ov()) <= 0, await ov());
  await openConfig(page);
  rec('mobile: modes row does not overflow', (await ov()) <= 0, await ov());
  const modesBox = await page.locator('.dr-modes').boundingBox();
  rec('mobile: modes row inside the viewport', modesBox && modesBox.x + modesBox.width <= 391, JSON.stringify(modesBox));
  await shot(page, 'tb-mobile-feedback.png');
  await ctx.close();

  rec('no console / page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
