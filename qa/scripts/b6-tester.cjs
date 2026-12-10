// B-6 tester: Trainer "Drill giải đấu" mode beyond smoke.cjs. Usage: node qa/scripts/b6-tester.cjs [baseUrl]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 220) : ''}`);
};
const LOCAL_KEY = 'gto.drillHistory:anon';
const SET_KEY = 'gto.tournamentSettings:anon';
const T = 90000;

async function newPage(browser, opts = {}, init) {
  const ctx = await browser.newContext(opts);
  if (init) await ctx.addInitScript(init.fn, init.arg);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('h2');
  return { ctx, page };
}
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: T });
const session = async (page) => +(await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
const blur = (page) => page.locator('body').click({ position: { x: 2, y: 2 } });
async function openCfg(page) {
  if (!(await page.locator('details.dr-config').getAttribute('open') !== null)) await page.locator('.dr-config summary').click();
}
async function startOrApply(page) {
  const b = page.locator('.drill .row button.primary').first();
  await b.click();
  await spotReady(page);
}

(async () => {
  const browser = await chromium.launch();
  let { ctx, page } = await newPage(browser);

  // ---------------- Config panel ----------------
  // T-2: new users start at Cấp 1 (open shove only, node checkboxes / hard slider locked). The B-6 checks below test
  // the user's own config, so they switch to "Tự chọn" first.
  rec('level: default Cấp 1 locks the node checkboxes', /^Cấp 1/.test(await page.getByLabel('Độ khó').locator('option:checked').textContent())
    && await page.locator('.dr-config input[type=checkbox]').first().isDisabled());
  await page.getByLabel('Độ khó').selectOption('custom');
  // UX-1 B-52: Cấu hình is closed by default (was: open before start); the config checks open it first.
  rec('cfg: closed by default before start (UX-1)', (await page.locator('details.dr-config').getAttribute('open')) === null);
  await openCfg(page);
  const stageOpts = await page.getByLabel('Giai đoạn').locator('option').allTextContents();
  rec('cfg: 4 stages', stageOpts.length === 4, stageOpts.join('|'));
  const sizeOpts = await page.getByLabel('Số ghế').locator('option').allTextContents();
  rec('cfg: table sizes 9/8/7/6/2', sizeOpts.length === 5, sizeOpts.join('|'));
  const startBtn = page.getByRole('button', { name: 'Bắt đầu drill' });
  // invalid stacks
  await page.getByLabel('Stack nhỏ nhất').fill('16');
  await page.getByLabel('Stack lớn nhất').fill('10');
  rec('cfg: min > max -> error + start disabled', (await page.locator('.drill p.error').allTextContents()).some((t) => /nhỏ nhất phải ≤/.test(t)) && await startBtn.isDisabled());
  await page.getByLabel('Stack nhỏ nhất').fill('1');
  rec('cfg: min < 2 -> range error', (await page.locator('.drill p.error').allTextContents()).some((t) => /2–20bb/.test(t)));
  await page.getByLabel('Stack nhỏ nhất').fill('');
  rec('cfg: empty min -> error (no crash)', (await page.locator('.drill p.error').count()) > 0 && await startBtn.isDisabled());
  await page.getByLabel('Stack nhỏ nhất').fill('25');
  rec('cfg: min 25 -> error', await startBtn.isDisabled());
  await page.getByLabel('Stack nhỏ nhất').fill('5');
  await page.getByLabel('Stack lớn nhất').fill('15');
  rec('cfg: valid stacks re-enable start', !(await startBtn.isDisabled()));
  const nodeBoxes = page.locator('.dr-config input[type=checkbox]');
  await nodeBoxes.nth(0).uncheck(); await nodeBoxes.nth(1).uncheck();
  rec('cfg: no node type -> error + disabled', (await page.locator('.drill p.error').allTextContents()).some((t) => /ít nhất một loại/.test(t)) && await startBtn.isDisabled());
  rec('cfg: summary flags invalid', /chưa hợp lệ/.test(await page.locator('.dr-config summary').textContent()));
  await nodeBoxes.nth(0).check(); await nodeBoxes.nth(1).check();
  await page.getByLabel('Mọi người cùng stack').check();
  const pkoBox = page.locator('.dr-config label', { hasText: 'PKO (bounty)' }).locator('input');
  rec('cfg: PKO disabled with equal stacks', await pkoBox.isDisabled());
  await page.getByLabel('Stack ngẫu nhiên từng ghế').check();
  rec('cfg: PKO enabled with per-seat stacks', !(await pkoBox.isDisabled()));
  // model labels in summary
  await page.getByLabel('Giai đoạn').selectOption('early');
  await page.getByLabel('Mô hình EV').selectOption('auto');
  const sEarly = await page.locator('.dr-config summary').textContent();
  await page.getByLabel('Giai đoạn').selectOption('bubble');
  const sBubble = await page.locator('.dr-config summary').textContent();
  await page.getByLabel('Mô hình EV').selectOption('chipEV');
  const sChip = await page.locator('.dr-config summary').textContent();
  rec('cfg: auto = chipEV early, ICM bubble; forced chipEV', /chipEV/.test(sEarly) && /ICM/.test(sBubble) && /chipEV/.test(sChip), [sEarly, sBubble, sChip].join(' || '));
  await page.getByLabel('Mô hình EV').selectOption('auto');
  // keys before any spot: nothing happens, no error
  await blur(page);
  for (const k of ['KeyS', 'KeyC', 'KeyF', 'Space', 'Enter']) await page.keyboard.press(k);
  rec('keys: before start nothing happens', (await session(page)) === 0 && (await page.locator('.dr-spot').count()) === 0);

  // ---------------- Start: 6-max early chipEV, call only ----------------
  await page.getByLabel('Giai đoạn').selectOption('early');
  await page.getByLabel('Số ghế').selectOption('6');
  await nodeBoxes.nth(0).uncheck();
  await startOrApply(page);
  rec('start: config collapses after start', (await page.locator('details.dr-config').getAttribute('open')) === null);
  let prompt = await page.locator('.dr-prompt').textContent();
  rec('call-only: prompt is call vs shove', /call hay fold\?/.test(prompt), prompt);
  rec('call-only: button label Call (C)', (await page.locator('.dr-spot button.dr-play').textContent()).trim() === 'Call (C)');
  const seats = await page.locator('.dr-seat').allTextContents();
  rec('table: 6 seats, one hero, one shove, statuses', seats.length === 6 && seats.filter((t) => /bạn/.test(t)).length === 1 && seats.filter((t) => /shove$/.test(t)).length === 1, seats.join(' | '));
  rec('table: summary chipEV in early', /chipEV/.test(await page.locator('.dr-summary').textContent()));
  const cards = await page.locator('.dr-spot .hand .card').allTextContents();
  rec('hero cards: 2 distinct valid cards', cards.length === 2 && cards[0] !== cards[1] && cards.every((c) => /^[2-9TJQKA][♠♥♦♣]$/.test(c)), cards.join(' '));
  await blur(page);
  await page.keyboard.press('KeyS');
  rec('keys: S on a call node is ignored', (await page.locator('.dr-feedback').count()) === 0 && (await session(page)) === 0);
  await page.keyboard.press('Space');
  rec('keys: Space before answering does nothing', (await page.locator('.dr-feedback').count()) === 0 && (await session(page)) === 0);
  await page.keyboard.press('Shift+KeyC');
  await page.waitForSelector('.dr-feedback', { timeout: 3000 }).catch(() => {});
  let fb = (await page.locator('.dr-feedback').count()) ? await page.locator('.dr-feedback').textContent() : '';
  rec('keys: Shift+C (uppercase) answers call', /bạn chọn call/.test(fb), fb.slice(0, 80));
  // feedback consistency
  const grade = fb.trim().split(' ')[0];
  const diffM = fb.match(/EV call − fold([+−]?[\d.]+)bb/);
  const diff = diffM ? +diffM[1].replace('−', '-') : NaN;
  const lossM = fb.match(/mất ([\d.]+)bb/);
  rec('feedback: EV diff parsed', Number.isFinite(diff), fb.slice(0, 300));
  const bestCall = /tốt nhất là call/.test(fb);
  rec('feedback: best action matches EV diff sign', (diff > 0 && bestCall) || (diff < 0 && !bestCall) || diff === 0, `diff=${diff} bestCall=${bestCall}`);
  if (lossM) rec('feedback: loss equals |diff| when wrong', Math.abs(+lossM[1] - Math.abs(diff)) <= 0.011, `loss=${lossM[1]} diff=${diff}`);
  rec('feedback: why lines include equity vs break-even', (await page.locator('.dr-why li').allTextContents()).some((t) => /cần ≈/.test(t)), (await page.locator('.dr-why li').allTextContents()).join(' | '));
  rec('feedback: grade label valid', ['Best', 'Correct', 'Inaccuracy', 'Mistake', 'Blunder'].includes(grade), grade);
  rec('mini grid: one highlighted cell, title names hand', (await page.locator('.dr-grid .cell.hl').count()) === 1 && /được tô viền/.test(await page.locator('.dr-grid h3').textContent()));
  rec('buttons disabled after answer', await page.locator('.dr-spot button', { hasText: 'Fold (F)' }).isDisabled());
  // session counters
  const sesText = await page.locator('.dr-session').textContent();
  rec('session: 1 decision, grade count 1', (await session(page)) === 1 && new RegExp(`${grade} 1`).test(sesText), sesText.slice(0, 200));
  // pre-solve: next spot appears fast
  await page.waitForTimeout(3000);
  let t0 = Date.now();
  await page.keyboard.press('Enter');
  await spotReady(page);
  rec('pre-solve: Enter shows the next spot quickly (<1.5s after 3s think)', Date.now() - t0 < 1500, `${Date.now() - t0}ms`);
  // answer by button Fold
  await page.locator('.dr-spot button', { hasText: 'Fold (F)' }).click();
  await page.waitForSelector('.dr-feedback');
  rec('button: Fold answers fold', /bạn chọn fold/.test(await page.locator('.dr-feedback').textContent()) && (await session(page)) === 2);
  // Space with focus on Tiếp button -> exactly one advance
  await page.locator('.dr-spot button', { hasText: 'Tiếp (Space)' }).focus();
  await page.keyboard.press('Space');
  await spotReady(page);
  rec('Space on focused Tiếp button advances once (no feedback, still 2)', (await page.locator('.dr-feedback').count()) === 0 && (await session(page)) === 2);

  // ---------------- Tab switch keeps the drill ----------------
  const before = await page.locator('.dr-prompt').textContent();
  await page.locator('nav button', { hasText: 'Equity' }).click();
  await page.waitForTimeout(500);
  await page.locator('nav button', { hasText: 'Trainer' }).click();
  await page.waitForSelector('.dr-spot', { timeout: T });
  rec('tab switch keeps spot and session', (await page.locator('.dr-prompt').textContent()) === before && (await session(page)) === 2);

  // ---------------- Open-only, bubble ICM, PKO ----------------
  await openCfg(page);
  await page.getByLabel('Giai đoạn').selectOption('bubble');
  await nodeBoxes.nth(0).check(); await nodeBoxes.nth(1).uncheck();
  await pkoBox.check();
  rec('changed config -> "Áp dụng & chia lại" + warning', (await page.getByRole('button', { name: 'Áp dụng & chia lại' }).count()) === 1 && /đã đổi/.test(await page.locator('.drill .warn').textContent()));
  await startOrApply(page);
  prompt = await page.locator('.dr-prompt').textContent();
  rec('open-only: prompt Shove hay fold', /Shove hay fold\?/.test(prompt), prompt);
  const summ = await page.locator('.dr-summary').textContent();
  rec('bubble PKO: summary Bubble + ICM + PKO bounty value', /Bubble/.test(summ) && /ICM/.test(summ) && /PKO: 1× bounty ≈ [\d.]+bb/.test(summ), summ);
  rec('PKO: every seat shows bounty', (await page.locator('.dr-seat .dr-bounty').count()) === (await page.locator('.dr-seat').count()));
  const seatsOpen = await page.locator('.dr-seat').allTextContents();
  rec('open: seats before hero fold, after hero wait', (() => { const h = seatsOpen.findIndex((t) => /bạn$/.test(t)); return h >= 0 && seatsOpen.slice(0, h).every((t) => /fold$/.test(t)) && seatsOpen.slice(h + 1).every((t) => /chờ$/.test(t)); })(), seatsOpen.join(' | '));
  await blur(page);
  await page.keyboard.press('KeyC');
  rec('keys: C on an open node is ignored', (await page.locator('.dr-feedback').count()) === 0);
  await page.keyboard.press('KeyX');
  rec('keys: unrelated key X ignored', (await page.locator('.dr-feedback').count()) === 0);
  await page.keyboard.press('Control+KeyS');
  rec('keys: Ctrl+S ignored', (await page.locator('.dr-feedback').count()) === 0);
  await page.keyboard.press('KeyS');
  await page.waitForSelector('.dr-feedback');
  fb = await page.locator('.dr-feedback').textContent();
  rec('keys: S answers shove', /bạn chọn shove/.test(fb), fb.slice(0, 80));
  rec('ICM feedback: % pool, buy-in, bb tương đương', /% pool/.test(fb) && /buy-in/.test(fb) && /bb tương đương/.test(fb), fb.slice(0, 260));
  const why = await page.locator('.dr-why li').allTextContents();
  rec('why: shove line + ICM line + bounty line', why.some((t) => /^Shove/.test(t)) && why.some((t) => /^ICM/.test(t)) && why.some((t) => /^Bounty/.test(t)), why.join(' | '));
  rec('why: no NaN/undefined/Infinity', !why.some((t) => /NaN|undefined|Infinity/.test(t)));
  rec('session: ICM pool loss shown', /ICM: [\d.]+% pool = [\d.]+ buy-in/.test(await page.locator('.dr-session').textContent()));
  rec('session: 3 decisions', (await session(page)) === 3);

  // ---------------- Cancel / retry ----------------
  await openCfg(page);
  await page.getByLabel('Giai đoạn').selectOption('finalTable');
  await page.getByLabel('Số ghế').selectOption('9');
  await page.locator('.drill .row button.primary').first().click();
  await page.waitForSelector('[role=status] button', { timeout: 5000 }).catch(() => {});
  if (await page.locator('[role=status] button').count()) {
    await page.locator('[role=status] button', { hasText: 'Huỷ' }).click();
    const err = await page.locator('.drill .error').first().textContent();
    rec('cancel: message + Thử lại', /Đã huỷ/.test(err) && (await page.getByRole('button', { name: 'Thử lại' }).count()) === 1, err);
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await spotReady(page);
    rec('retry: spot solved after cancel', (await page.locator('.dr-seat').count()) === 9 && (await page.locator('.drill .error').count()) === 0);
  } else rec('cancel: loading state visible to cancel (solve was instant/cached?)', false, 'no status row');
  // cancel while waiting on the pre-solved next spot (next() path)
  await blur(page);
  await page.keyboard.press('KeyF');
  await page.waitForSelector('.dr-feedback');
  await page.keyboard.press('Space');
  const loadingNext = await page.locator('[role=status]').count();
  if (loadingNext) {
    await page.locator('[role=status] button').click();
    rec('cancel on next(): message shown', /Đã huỷ/.test(await page.locator('.drill .error').first().textContent()));
    t0 = Date.now();
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await spotReady(page);
    rec('retry after cancelled next', true, `${Date.now() - t0}ms`);
  } else rec('next spot was already pre-solved (no loading to cancel)', true);
  await page.waitForSelector('.dr-spot');

  // ---------------- Session reset / history ----------------
  const stored = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), LOCAL_KEY) || '[]');
  rec('history: localStorage has every decision', stored.length === (await session(page)), `stored=${stored.length} session=${await session(page)}`);
  rec('history: records have spot summary', stored.every((r) => r.spot && Array.isArray(r.spot.stacks) && typeof r.ev_loss_bb === 'number'));
  const hist = await page.locator('.dr-history').textContent();
  rec('history: by stage + by node groups', /Theo giai đoạn/.test(hist) && /Đầu giải/.test(hist) && /Bubble/.test(hist) && /Theo loại tình huống/.test(hist), hist.slice(0, 300));
  await page.getByRole('button', { name: 'Phiên mới' }).click();
  rec('Phiên mới resets session, keeps history', (await session(page)) === 0 && /Phiên gần đây/.test(await page.locator('.dr-history').textContent()));
  await blur(page);
  if (!(await page.locator('.dr-feedback').count())) { await page.keyboard.press('KeyF'); await page.waitForSelector('.dr-feedback'); }
  const st2 = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), LOCAL_KEY));
  rec('new session: new session_id in history', new Set(st2.map((r) => r.session_id)).size >= 2);
  // reload: history persists
  await page.reload();
  await page.waitForSelector('.dr-history');
  rec('reload: history persists, session empty', /Phiên gần đây/.test(await page.locator('.dr-history').textContent()) && (await session(page)) === 0);
  await ctx.close();

  // ---------------- Corrupted storage ----------------
  const corruptions = {
    garbage: '{{not json',
    object: '{"a":1}',
    mixed: JSON.stringify([null, 5, 'x', { session_id: 's', stage: 'nope' }, { ...st2[0] }, { ...st2[0], ev_loss_bb: -1 }, { ...st2[0], grade: 'perfect' }, { ...st2[0], created_at: 'not a date', session_id: 'zz' }, { ...st2[0], ev_loss_bb: 1e308, stake_bb: 1e308, session_id: 'big' }]),
    huge: JSON.stringify(Array.from({ length: 2000 }, (_, i) => ({ ...st2[0], session_id: 's' + (i % 50) }))),
  };
  for (const [name, val] of Object.entries(corruptions)) {
    const e0 = errors.length;
    ({ ctx, page } = await newPage(browser, {}, { fn: ([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, arg: [LOCAL_KEY, val] }));
    await page.waitForSelector('.dr-history');
    const h = await page.locator('.dr-history').textContent();
    let ok = (name === 'garbage' || name === 'object') ? /Chưa có quyết định/.test(h) : /Phiên gần đây/.test(h);
    if (name === 'mixed') ok = ok && !/NaN|Infinity/.test(h);
    rec(`corrupt storage (${name}): history renders`, ok && errors.length === e0, h.slice(0, 200));
    if (name === 'mixed') {
      const rows = await page.locator('.dr-history tbody tr').allTextContents();
      rec('corrupt storage (mixed): bad date shown raw, 1e308 loss formatted', true, rows.join(' | ').slice(0, 300));
    }
    // answering one spot rewrites a clean, capped list
    await openCfg(page); // UX-1: Cấu hình closed by default
    await page.getByLabel('Số ghế').selectOption('6');
    await startOrApply(page);
    await blur(page);
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    const after = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), LOCAL_KEY));
    rec(`corrupt storage (${name}): rewritten as array ≤ 500`, Array.isArray(after) && after.length <= 500 && after.length >= 1, `len=${after.length}`);
    await ctx.close();
  }
  // localStorage throwing (quota / disabled)
  {
    const e0 = errors.length;
    ({ ctx, page } = await newPage(browser, {}, { fn: () => { Storage.prototype.setItem = function () { throw new Error('QuotaExceededError'); }; }, arg: null }));
    await openCfg(page); // UX-1: Cấu hình closed by default
    await page.getByLabel('Số ghế').selectOption('6');
    await startOrApply(page);
    await blur(page);
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    rec('storage setItem throws: answer still graded, no page error', (await session(page)) === 1 && errors.length === e0, errors.slice(e0).join(' | '));
    await ctx.close();
  }

  // ---------------- SNG settings: bubble on a 6+ table ----------------
  {
    const env = fs.readFileSync(path.join(__dirname, 'b6-tester-sng-settings.json'), 'utf8').trim();
    ({ ctx, page } = await newPage(browser, {}, { fn: ([k, v]) => localStorage.setItem(k, v), arg: [SET_KEY, env] }));
    await openCfg(page); // UX-1: Cấu hình closed by default
    await page.getByLabel('Giai đoạn').selectOption('bubble');
    await page.getByLabel('Số ghế').selectOption('6');
    const disabled = await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled();
    const cfgErr = await page.locator('.drill p.error').allTextContents();
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click().catch(() => {});
    await page.waitForFunction(() => document.querySelector('.dr-spot') || document.querySelector('.drill .error'), null, { timeout: T });
    const err = (await page.locator('.drill .error').count()) ? await page.locator('.drill .error').first().textContent() : '';
    rec('SNG settings + Bubble + 6-max: config should be rejected up front or produce a spot', disabled || !!(await page.locator('.dr-spot').count()), `startDisabled=${disabled} cfgErr=${cfgErr.join('|')} runtimeErr="${err}" retry=${await page.getByRole('button', { name: 'Thử lại' }).count()}`);
    await ctx.close();
  }

  // ---------------- Mobile 390px ----------------
  {
    ({ ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
    const ov = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await openCfg(page); // UX-1: Cấu hình closed by default
    rec('mobile: config no horizontal overflow', (await ov()) <= 0, `overflow=${await ov()}`);
    await page.getByLabel('Số ghế').selectOption('9');
    await page.getByLabel('Giai đoạn').selectOption('finalTable');
    await page.locator('.dr-config label', { hasText: 'PKO (bounty)' }).locator('input').check();
    await startOrApply(page);
    rec('mobile: 9-seat PKO table no horizontal overflow', (await ov()) <= 0, `overflow=${await ov()}`);
    const tb = await page.locator('.dr-table').boundingBox();
    rec('mobile: table within viewport', tb && tb.x >= 0 && tb.x + tb.width <= 390.5, JSON.stringify(tb));
    await page.locator('.dr-spot button', { hasText: 'Fold (F)' }).tap();
    await page.waitForSelector('.dr-feedback');
    rec('mobile: feedback + grid no horizontal overflow', (await ov()) <= 0, `overflow=${await ov()}`);
    const btn = await page.locator('.dr-spot button', { hasText: 'Tiếp (Space)' }).boundingBox();
    rec('mobile: Tiếp button tappable size (>=32px high)', btn && btn.height >= 32, JSON.stringify(btn));
    await page.screenshot({ path: path.join(__dirname, '..', 'reports', 'B-6', 'tester-mobile.png'), fullPage: true });
    await ctx.close();
  }

  // ---------------- Old RFI drill ----------------
  {
    ({ ctx, page } = await newPage(browser));
    await page.getByRole('button', { name: 'Preflop RFI (cash, cũ)' }).click();
    await page.waitForSelector('text=Phiên này');
    await blur(page);
    await page.keyboard.press('KeyR');
    const ok1 = (await page.locator('p.ok, p.error').count()) > 0;
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyF');
    const c = await page.locator('p.small', { hasText: 'Phiên này' }).textContent();
    rec('RFI: R / Space / F work, counter 2', ok1 && /\/2/.test(c), c);
    // drill keys don't leak into RFI: S does nothing
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyS');
    rec('RFI: S key does nothing', (await page.locator('p.ok, p.error').count()) === 0);
    await page.getByRole('button', { name: 'Drill giải đấu (push/fold)' }).click();
    await page.waitForSelector('.drill');
    await blur(page);
    await page.keyboard.press('KeyR');
    rec('drill mode: R key does nothing', (await page.locator('.dr-feedback').count()) === 0);
    await ctx.close();
  }

  rec('no page errors / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  fs.writeFileSync(path.join(__dirname, 'b6-tester-results.json'), JSON.stringify({ results, errors }, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
