// T-B tester (T-5 RNG mode + T-3 speed / timebank, levels 3–4) in the browser. Usage: node qa/scripts/tb-tester.cjs [baseUrl]
// Timeouts use the shortest timebank (5 s) in real time; the pause checks override document.hidden and open the settings
// dialog. Exits 1 on any failure.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const LEVEL_KEY = 'gto.drillLevel:anon';
const HIST_KEY = 'gto.drillHistory:anon';
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  -- ' + String(detail).slice(0, 300) : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${String(detail).slice(0, 400)}`);

async function newPage(browser, seed = {}) {
  const ctx = await browser.newContext();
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
const answer = async (page, key = 'KeyF') => {
  await blur(page);
  await page.keyboard.press(key);
  await page.waitForSelector('.dr-feedback');
};
const nextSpot = async (page) => { await blur(page); await page.keyboard.press('Space'); await spotReady(page); };
const session = (page) => page.locator('.dr-session').textContent();
const hist = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), HIST_KEY);
const lastRec = async (page) => (await hist(page)).slice(-1)[0];
const roll = async (page) => {
  if (!(await page.locator('.dr-rng').count())) return null;
  const t = await page.locator('.dr-rng').textContent();
  // QA T-B P-3: the roll rule is shown with the roll, before the answer.
  const m = t && t.match(/^RNG: (\d+) \(nếu tay hỗn hợp: (shove|call) khi RNG < tần suất \2 của solver \(%\), ngược lại fold; tay thuần: bỏ qua RNG\)$/);
  return m ? +m[1] : null;
};
const openConfig = async (page) => {
  if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click();
};
const timerLeft = async (page) => +((await page.locator('[role=timer] span').textContent()).match(/([\d.]+) s/)[1]);
const BAD = ['inaccuracy', 'mistake', 'blunder'];

(async () => {
  const browser = await chromium.launch();
  let { ctx, page } = await newPage(browser);

  // ---------------- Levels 3–4 in the select; toggles locked under a level ----------------
  const opts = await page.getByLabel('Độ khó').locator('option').allTextContents();
  // QA T-B T-3: short option labels; the details are in the option title and the description line.
  const titles = await page.getByLabel('Độ khó').locator('option').evaluateAll((os) => os.map((o) => o.title));
  rec('Độ khó lists Cấp 1–4 and Tự chọn (short labels)', opts.length === 5 && opts[2] === 'Cấp 3 — Nâng cao' && opts[3] === 'Cấp 4 — Chuyên gia'
    && /RNG$/.test(titles[2]) && /RNG, timebank 10 s$/.test(titles[3]), `${opts.join(' | ')} / ${titles.join(' | ')}`);
  const rngBox = page.getByLabel('Chế độ RNG (tay hỗn hợp chơi theo tần suất)');
  const speedBox = page.getByLabel('Chế độ tốc độ');
  rec('Cấp 1: RNG / speed toggles off and locked', !(await rngBox.isChecked()) && await rngBox.isDisabled() && !(await speedBox.isChecked()) && await speedBox.isDisabled());
  const cfgText = await page.locator('.dr-config').textContent();
  rec('honest RNG note shown with the toggle (accurate: half the nodes have no mixed hand, < 0.3bb; the roll rule)', /Push\/fold Nash gần như thuần/.test(cfgText)
    && /không phải để kiếm thêm EV/.test(cfgText) && /một nửa số node không có tay hỗn hợp/.test(cfgText) && /chênh < 0\.3bb/.test(cfgText)
    && /shove\/call nếu RNG < tần suất solver/.test(cfgText) && /hành động tệ hơn \(theo EV\)/.test(cfgText) && !/tệ nhất/.test(cfgText));
  await page.getByLabel('Độ khó').selectOption('4');
  rec('Cấp 4: toggles show RNG + speed (locked), timebank 10 s (QA T-B P-8)', await rngBox.isChecked() && await speedBox.isChecked() && await rngBox.isDisabled()
    && (await page.getByLabel('Timebank').inputValue()) === '10' && await page.getByLabel('Timebank').isDisabled());
  await page.getByLabel('Độ khó').selectOption('custom');
  rec('Tự chọn: toggles editable, timebank select disabled until speed mode is on', !(await rngBox.isDisabled()) && !(await speedBox.isDisabled()) && await page.getByLabel('Timebank').isDisabled());
  const tbOpts = await page.getByLabel('Timebank').locator('option').allTextContents();
  rec('Timebank choices 5 / 8 / 10 / 15 s, default 8', tbOpts.join(',') === '5 giây,8 giây,10 giây,15 giây' && (await page.getByLabel('Timebank').inputValue()) === '8', tbOpts.join(','));

  // ---------------- RNG mode (Tự chọn): a roll on every hand; grading ----------------
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await rngBox.check();
  await page.getByLabel('Số ghế').selectOption('6');
  await page.locator('#dr-hard').fill('1');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  let rolls = [], mixedSeen = 0, pureSeen = 0, okLines = true, okRecords = true, okGrades = true;
  for (let i = 0; i < 24 && (mixedSeen < 2 || i < 8); i++) {
    const r = await roll(page);
    rolls.push(r);
    rec(`hand ${i + 1}: RNG roll shown before answering, 0–99`, r !== null && r >= 0 && r <= 99, r);
    rec(`hand ${i + 1}: no timer without speed mode`, (await page.locator('[role=timer]').count()) === 0);
    await answer(page);
    const fb = await page.locator('.dr-feedback').textContent();
    const last = await lastRec(page);
    const x = last.spot.rng;
    if (!x || x.roll !== r || !Number.isInteger(last.spot.ms) || last.spot.ms < 0 || 'timeout' in last.spot || 'tb' in last.spot) { okRecords = false; info('bad record', JSON.stringify(last.spot)); }
    if (x && x.mixed) {
      mixedSeen++;
      const indicated = x.roll < x.t ? 'play' : 'fold';
      const followed = indicated === 'fold'; // we always answer fold
      if (x.followed !== followed) okRecords = false;
      // QA T-B P-1: the EV grade whatever the roll (no Best bonus, no Inaccuracy floor).
      if (last.ev_loss_bb === 0 ? last.grade !== 'best' : last.grade === 'best') { okGrades = false; info('mixed grade', `${last.grade} ${last.ev_loss_bb} ${JSON.stringify(x)}`); }
      const word = last.node === 'open' ? 'shove' : 'call';
      const line = followed ? `Đúng tần suất: RNG ${x.roll} → fold (solver ${word} ${x.t}%)` : `Sai tần suất: RNG ${x.roll} → nên ${word} (solver ${word} ${x.t}%)`;
      if (!fb.includes(line)) { okLines = false; info('mixed line', fb.slice(0, 300)); }
      if (x.t < 10 || x.t > 90) okRecords = false;
    } else if (x) {
      pureSeen++;
      if (!fb.includes('Tay thuần (RNG không áp dụng)')) okLines = false;
    }
    await nextSpot(page);
  }
  info('rolls', rolls.join(','));
  rec('RNG records: spot.rng.roll = the shown roll, ms integer, no timeout / tb', okRecords);
  rec(`feedback lines: mixed "Đúng/Sai tần suất …", pure "Tay thuần …" (mixed ${mixedSeen}, pure ${pureSeen})`, okLines && pureSeen > 0);
  rec('mixed hands seen (25% of deals come from mixed classes)', mixedSeen > 0, mixedSeen);
  rec('mixed grading: the EV grade, the roll is only the "Đúng/Sai tần suất" tag', okGrades);
  const ses = await session(page);
  rec('session panel: "Đúng tần suất x/y tay hỗn hợp" and "Thời gian TB"', (mixedSeen === 0 || /Đúng tần suất \d+\/\d+ tay hỗn hợp/.test(ses)) && /Thời gian TB: \d+\.\d s/.test(ses), ses.slice(0, 300));
  rec('no "Hết giờ" stat without speed mode', !/Hết giờ/.test(ses));

  // ---------------- Speed mode (Tự chọn, 5 s): bar, re-renders, pauses, timeout ----------------
  await openConfig(page);
  await rngBox.uncheck();
  await speedBox.check();
  await page.getByLabel('Timebank').selectOption('5');
  rec('mode toggles do not need "Áp dụng" (no re-solve)', (await page.getByRole('button', { name: 'Chia lại' }).count()) === 1);
  await answer(page);
  await nextSpot(page);
  const timer = page.locator('[role=timer]');
  rec('speed mode: timer bar role=timer, no aria-live, no RNG roll', (await timer.count()) === 1 && (await timer.getAttribute('aria-live')) === null
    && (await page.locator('[aria-live]', { has: timer }).count()) === 0 && (await roll(page)) === null);
  // Only the timer bar re-renders while the clock runs.
  const outside = await page.evaluate(() => new Promise((res) => {
    let n = 0, inside = 0;
    const timerEl = document.querySelector('[role=timer]');
    const mo = new MutationObserver((ms) => { for (const m of ms) { if (timerEl.contains(m.target)) inside++; else n++; } });
    mo.observe(document.querySelector('.drill'), { subtree: true, childList: true, characterData: true, attributes: true });
    setTimeout(() => { mo.disconnect(); res({ n, inside }); }, 1200);
  }));
  rec('ticks re-render only the timer bar (no DOM change outside it for 1.2 s)', outside.n === 0 && outside.inside > 0, JSON.stringify(outside));
  // Pause: page hidden.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const h1 = await timerLeft(page);
  await page.waitForTimeout(1200);
  const h2 = await timerLeft(page);
  rec('countdown pauses while document.hidden', h1 === h2 && /tạm dừng/.test(await timer.textContent()), `${h1} → ${h2}`);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  // Pause: settings dialog.
  await page.locator('.settings-btn').click();
  await page.getByRole('dialog', { name: 'Thiết lập giải đấu' }).waitFor();
  const d1 = await timerLeft(page);
  await page.waitForTimeout(1200);
  const d2 = await timerLeft(page);
  rec('countdown pauses while the settings dialog is open', d1 === d2 && d1 > 0, `${d1} → ${d2}`);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Thiết lập giải đấu' }).waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  rec('countdown resumes after closing the dialog', (await timerLeft(page)) < d2, `${d2} → ${await timerLeft(page)}`);
  // Timeout.
  await page.waitForSelector('.dr-feedback', { timeout: 15000 });
  const fbT = await page.locator('.dr-feedback').textContent();
  const tRec = await lastRec(page);
  rec('timeout: feedback "Hết giờ: tính như hành động tệ hơn (theo EV): …."', /Hết giờ: tính như hành động tệ hơn \(theo EV\): (shove|call|fold)\./.test(fbT) && !/Sai tần suất/.test(fbT), fbT.slice(0, 200));
  rec('timeout: grade at least Inaccuracy', BAD.includes(tRec.grade), tRec.grade);
  rec('timeout record: spot.timeout, tb 5, ms ≈ 5000 (pauses excluded, capped at the timebank), action column = the recorded action',
    tRec.spot.timeout === true && tRec.spot.tb === 5 && tRec.spot.ms >= 4900 && tRec.spot.ms <= 5000 && ['shove', 'call', 'fold'].includes(tRec.action)
      && fbT.includes(`(theo EV): ${tRec.action}.`), JSON.stringify({ a: tRec.action, ms: tRec.spot.ms }));
  rec('timer bar hidden after the answer', (await timer.count()) === 0);
  rec('session panel: "Hết giờ: 1"', /Hết giờ: 1/.test(await session(page)), (await session(page)).slice(0, 300));
  // Answer in time: no timeout.
  await nextSpot(page);
  await page.waitForTimeout(500);
  await answer(page);
  const aRec = await lastRec(page);
  rec('answered in time: no timeout flag, tb 5, ms < 5000', !('timeout' in aRec.spot) && aRec.spot.tb === 5 && aRec.spot.ms > 300 && aRec.spot.ms < 5000, JSON.stringify(aRec.spot.ms));
  // Leaving the view pauses the clock.
  await nextSpot(page);
  const v1 = await timerLeft(page);
  await page.locator('nav button', { hasText: 'Equity' }).click();
  await page.waitForTimeout(1500);
  await page.locator('nav button', { hasText: 'Trainer' }).click();
  await page.waitForSelector('[role=timer]');
  const v2 = await timerLeft(page);
  rec('countdown pauses while the drill view is not shown', v2 >= v1 - 0.5, `${v1} → ${v2}`);
  await answer(page);

  // ---------------- Report: Thời gian TB, Hết giờ, timeout row ----------------
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3');
  const rep = await page.locator('.dr-report').textContent();
  rec('report: "Thời gian TB" and "Hết giờ: 1"', /Thời gian TB: \d+\.\d s/.test(rep) && /Hết giờ: 1/.test(rep));
  const worst = await page.locator('.dr-worst').textContent().catch(() => '');
  // T-5 (B-65c): asserts on the recorded loss, not on luck: a timeout losing ≤ EV_TIE_BB (0.05bb) is no listed mistake.
  if (tRec.ev_loss_bb > 0.05) rec('report: the timeout (loss > 0.05bb) shows as "hết giờ: …" in the worst list', /hết giờ: /.test(worst), `loss ${tRec.ev_loss_bb}`);
  else rec('report: the timeout (loss ≤ 0.05bb) has no worst row', !/hết giờ: /.test(worst), `loss ${tRec.ev_loss_bb}`);
  // Replay: no timebank (needs a listed mistake; the session's answers are not controlled).
  const replayBtn = page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
  if (await replayBtn.count()) {
    await replayBtn.click();
    await spotReady(page);
    rec('replay: drilled without the timebank', (await page.locator('.dr-replay-banner').count()) === 1 && (await page.locator('[role=timer]').count()) === 0);
    await answer(page);
    const rRec = await lastRec(page);
    rec('replay record: no tb / timeout, ms recorded', rRec.spot.replay === true && !('tb' in rRec.spot) && !('timeout' in rRec.spot) && Number.isInteger(rRec.spot.ms));
  } else console.log('INFO  replay checks skipped: no mistake losing more than 0.05bb in this session');
  await ctx.close();

  // ---------------- Cấp 3 / Cấp 4 ----------------
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: JSON.stringify({ v: 1, level: 3, auto: true, window: [] }) }));
  rec('stored Cấp 3 is restored', (await page.getByLabel('Độ khó').inputValue()) === '3');
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  rec('Cấp 3: RNG roll, no timer', (await roll(page)) !== null && (await page.locator('[role=timer]').count()) === 0);
  await answer(page);
  let r3 = await lastRec(page);
  rec('Cấp 3 record: level 3, spot.rng', r3.spot.level === 3 && typeof r3.spot.rng?.roll === 'number');
  rec('Cấp 3 progress line shows the promotion rule (hard hands + frequency + speed, QA T-B P-4)',
    /Cấp 3 · 1\/30 .*Đúng tần suất \d+\/\d+ tay hỗn hợp · thời gian trung vị [\d.]+ s\. Lên cấp nếu ≥ 75% sau 20 tay khó, Đúng tần suất ≥ 70% trên ≥ 5 tay hỗn hợp và thời gian trung vị ≤ 6\.0 s\./
      .test(await session(page)), (await session(page)).slice(0, 400));
  await page.getByLabel('Độ khó').selectOption('4');
  await nextSpot(page);
  rec('Cấp 4: RNG roll and a 10 s timer', (await roll(page)) !== null && /Timebank 10 giây/.test(await page.locator('[role=timer]').getAttribute('aria-label')));
  await answer(page);
  const r4 = await lastRec(page);
  rec('Cấp 4 record: level 4, tb 10, rng', r4.spot.level === 4 && r4.spot.tb === 10 && !!r4.spot.rng);
  const s4 = await session(page);
  rec('Cấp 4 is the top level; no promotion rule; timeout demotion rule (QA T-B P-5)', /Cấp 4 là cấp cao nhất\./.test(s4) && !/Lên cấp nếu/.test(s4)
    && /hoặc hết giờ ≥ 20% sau 20 quyết định\./.test(s4), s4.slice(0, 300));
  await page.reload();
  await page.waitForSelector('h2');
  rec('reload keeps Cấp 4', (await page.getByLabel('Độ khó').inputValue()) === '4');
  // Seeded window: 19 hard Best at Cấp 3 → the 20th good hard answer promotes to Cấp 4 only when the window also has
  // ≥ 5 mixed hands with ≥ 70% "Đúng tần suất" and a median decision time ≤ 6 s (QA T-B P-4). First without them: no
  // promotion; then with them.
  await ctx.close();
  const hard19 = (extra) => Array.from({ length: 19 }, (_, i) => ({ g: 'best', l: 0, s: 1, h: true, ...extra(i) }));
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: JSON.stringify({ v: 1, level: 3, auto: true, window: hard19(() => ({ ms: 2000 })) }) }));
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  let early = false;
  for (let i = 0; i < 4; i++) {
    await answer(page);
    if (await page.locator('.dr-level-banner').count()) { early = true; break; }
    await nextSpot(page);
  }
  rec('Cấp 3 → 4: no promotion on the hard-hand gate alone (no mixed hands followed)', !early);
  await ctx.close();
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: JSON.stringify({ v: 1, level: 3, auto: true, window: hard19((i) => ({ ms: 2000, ...(i < 8 ? { f: true } : {}) })) }) }));
  await openConfig(page); // UX-1 B-52: Cấu hình closed by default
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  let promoted = false;
  for (let i = 0; i < 12 && !promoted; i++) {
    await answer(page);
    const b = await page.locator('.dr-level-banner').textContent().catch(() => '');
    if (b) { promoted = b === 'Lên Cấp 4 — Chuyên gia: thêm timebank 10 giây mỗi tay.'; info('banner', b); break; }
    await nextSpot(page);
  }
  rec('Cấp 3 → 4 promotion on a good hard answer with ≥ 75% over 20 hard, frequency and speed met', promoted);
  await ctx.close();

  rec('no console / page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
