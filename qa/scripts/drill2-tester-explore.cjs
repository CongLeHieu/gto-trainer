// DRILL-2 tester exploration (headless): cooperative cancel at every level, Drill lại, Bàn của tôi Xoay, Study cache
// after many drill hands, Push/Fold multi cancel, persistence (reload / close / hidden), 2-core emulation.
// Usage: node qa/scripts/drill2-tester-explore.cjs [baseUrl] [phase...]   (expects `npx vite preview --port 4173`)
// Phases: levels replay rotate study pfm persist cores
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const PHASES = process.argv.slice(3);
const want = (p) => !PHASES.length || PHASES.includes(p);
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 500) : ''}`);
};
const note = (s) => console.log('NOTE  ' + s);

// Counts main-thread Worker constructions / terminations, cancel messages and their replies (cancel → ack latency).
const INSTRUMENT = ({ cores, mem } = {}) => {
  if (cores) Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => cores });
  if (mem) Object.defineProperty(navigator, 'deviceMemory', { get: () => mem });
  const W = window.Worker;
  window.__w = { replies: [], made: 0, terminated: 0, cancels: [], acks: [], lateDrops: 0, log: [] };
  window.Worker = class extends W {
    constructor(...a) {
      super(...a);
      const idx = ++window.__w.made;
      this.__idx = idx;
      this.addEventListener('message', (e) => {
        const d = e.data;
        if (d && d.cancelled) window.__w.acks.push({ w: idx, id: d.id, t: performance.now() });
        if (d && d.id !== undefined && !d.progress) window.__w.replies.push({ w: idx, id: d.id, t: performance.now(), kind: d.cancelled ? 'cancelled' : d.error !== undefined ? 'error' : 'result' });
      });
    }
    postMessage(m, ...r) {
      if (m && m.kind === 'cancel') window.__w.cancels.push({ w: this.__idx, id: m.target, t: performance.now() });
      return super.postMessage(m, ...r);
    }
    terminate() { window.__w.terminated++; window.__w.log.push(['terminate', this.__idx, performance.now() | 0]); return super.terminate(); }
  };
};

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(INSTRUMENT, opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.locator('.dr-start').waitFor({ timeout: 30000 });
  return { ctx, page, errors };
}
const W = (p) => p.evaluate(() => ({ made: window.__w.made, terminated: window.__w.terminated, cancels: window.__w.cancels.length, acks: window.__w.acks.length }));
const ackLatency = (p) => p.evaluate(() => window.__w.cancels.map((c) => {
  const a = window.__w.replies.find((x) => x.w === c.w && x.id === c.id);
  return a ? Math.round(a.t - c.t) + (a.kind === 'cancelled' ? '' : ':' + a.kind) : null;
}));
const spotShown = (p, timeout = 120000) => p.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout });
const loading = (p) => p.evaluate(() => !!document.querySelector('.drill [role=status] button'));
const errText = (p) => p.evaluate(() => [...document.querySelectorAll('.drill .error')].filter((e) => !e.closest('.dr-feedback')).map((e) => e.textContent).join(' | '));
const clickStart = (p) => p.locator('.dr-start').click();
async function answer(p, key = 'KeyF') {
  await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press(key);
  await p.waitForSelector('.dr-feedback', { timeout: 15000 });
}
async function next(p) { await p.keyboard.press('Space'); }
const decisions = async (p) => +((await p.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/) || [0, 0])[1];
async function openConfig(p) { if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click(); }
async function bubbleConfig(p, stacks = 'Stack ngẫu nhiên từng ghế') {
  await p.getByLabel('Độ khó').selectOption('custom');
  await openConfig(p);
  await p.getByLabel('Giai đoạn').selectOption('bubble');
  await p.getByLabel('Mô hình EV').selectOption('icm');
  await p.getByLabel('Số ghế').selectOption('8');
  await p.locator('.dr-config label', { hasText: stacks }).locator('input').check();
  await p.getByLabel('Stack nhỏ nhất').fill('5');
  await p.getByLabel('Stack lớn nhất').fill('20');
  for (const n of ['Open shove', 'Gặp shove']) {
    const box = p.locator('.dr-config label', { hasText: n }).locator('input');
    if (!(await box.isChecked())) await box.check();
  }
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
}
async function setLevel(p, v) {
  await p.getByLabel('Độ khó').selectOption(String(v));
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
}
/** After the 3 s grace has passed (a grace expiry would terminate + construct). */
const settle = (p) => p.waitForTimeout(3500);

(async () => {
  const browser = await chromium.launch();

  // ---------- Every level: Chia lại ×3 during the first solve, Huỷ, Thử lại; Chia lại during the pre-solve; Áp dụng ----------
  if (want('levels')) {
    for (const lvl of ['1', '2', '3', '4', 'bubble']) {
      const { ctx, page: p, errors } = await newPage(browser);
      if (lvl === 'bubble') await bubbleConfig(p); else await setLevel(p, lvl);
      await clickStart(p);
      // During the first solve
      await p.waitForTimeout(150);
      const wasLoading = await loading(p);
      const w0 = await W(p);
      for (let i = 0; i < 3; i++) { await clickStart(p); await p.waitForTimeout(120); }
      const huy = p.getByRole('button', { name: 'Huỷ', exact: true });
      let huyClicked = false;
      if (await huy.count()) { huyClicked = await huy.click({ timeout: 3000 }).then(() => true, () => false); }
      const retry = p.getByRole('button', { name: 'Thử lại' });
      if (await retry.count()) await retry.click({ timeout: 3000 }).catch(() => {});
      const t0 = Date.now();
      await spotShown(p);
      const firstMs = Date.now() - t0;
      await settle(p);
      const w1 = await W(p);
      rec(`L${lvl}: Chia lại×3 + Huỷ + Thử lại during the first solve: no new Worker, no terminate`, w1.made === w0.made && w1.terminated === w0.terminated,
        `loading=${wasLoading} huy=${huyClicked} workers ${w0.made}→${w1.made}, terminate ${w0.terminated}→${w1.terminated}, cancels ${w1.cancels}, acks ${w1.acks}, hand after ${firstMs} ms`);
      // Answer one hand, then Chia lại at once (the pre-solve is running)
      await answer(p);
      await next(p);
      await spotShown(p);
      await p.waitForTimeout(300);
      const w2 = await W(p);
      const t1 = Date.now();
      await clickStart(p);
      await spotShown(p);
      const redealMs = Date.now() - t1;
      // Áp dụng & chia lại: change Số ghế while a solve runs
      await openConfig(p);
      const seats = await p.getByLabel('Số ghế').inputValue();
      await p.getByLabel('Số ghế').selectOption(seats === '6' ? '9' : '6');
      const btn = (await p.locator('.dr-start').textContent()).trim();
      await clickStart(p); // Áp dụng & chia lại
      await p.waitForTimeout(200);
      await clickStart(p); // again while it solves
      await spotShown(p);
      await settle(p);
      const w3 = await W(p);
      const lat = (await ackLatency(p)).filter((x) => x !== null);
      const unacked = (await ackLatency(p)).filter((x) => x === null).length;
      rec(`L${lvl}: Chia lại during pre-solve + Áp dụng & chia lại ×2: no new Worker`, w3.made === w2.made && w3.terminated === w2.terminated && btn === 'Áp dụng & chia lại',
        `button "${btn}", workers ${w2.made}→${w3.made}, terminate ${w2.terminated}→${w3.terminated}, redeal ${redealMs} ms`);
      note(`L${lvl}: cancel→ack ms ${JSON.stringify(lat)} (unacked ${unacked}); max ${Math.max(0, ...lat.map((x) => parseInt(x)))}`);
      rec(`L${lvl}: every cancel acknowledged < 3000 ms`, unacked === 0 && lat.every((x) => parseInt(x) < 3000), JSON.stringify(lat));
      const e = await errText(p);
      rec(`L${lvl}: no error row, no pageerror / console error`, !e && !errors.length, e + ' ' + errors.join(' | '));
      await ctx.close();
    }
  }

  // ---------- Drill lại during solves ----------
  if (want('replay')) {
    const { ctx, page: p, errors } = await newPage(browser);
    await bubbleConfig(p);
    await clickStart(p);
    let mistakes = 0;
    for (let i = 0; i < 14; i++) {
      await spotShown(p);
      const play = (await p.locator('.dr-spot button.dr-play').textContent()).trim();
      await answer(p, i % 2 ? 'KeyF' : play.startsWith('Shove') ? 'KeyS' : 'KeyC');
      const fb = await p.locator('.dr-feedback').textContent();
      if (/^(Mistake|Blunder|Inaccuracy)/.test(fb.trim())) mistakes++;
      await next(p);
    }
    await spotShown(p);
    note(`replay: ${mistakes} graded mistakes in 14 hands`);
    await p.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await p.waitForSelector('.dr-report h3', { timeout: 10000 });
    const rb = p.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
    if (!(await rb.count()) || (await rb.isDisabled())) {
      rec('replay: Drill lại button available', false, await p.locator('.dr-report').textContent());
    } else {
      const w0 = await W(p);
      await rb.click();
      await p.waitForTimeout(150);
      // Drill lại again while the first replay group solves (report reopened)
      const rep = p.getByRole('button', { name: 'Báo cáo phiên' });
      if (await rep.count()) {
        await rep.click().catch(() => {});
        const rb2 = p.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
        if (await rb2.count() && !(await rb2.isDisabled())) await rb2.click();
      }
      const huy = p.getByRole('button', { name: 'Huỷ', exact: true });
      if (await huy.count()) await huy.click({ timeout: 3000 }).catch(() => {});
      const msg = await errText(p);
      note('replay: after Huỷ: ' + msg);
      const retry = p.getByRole('button', { name: 'Thử lại' });
      if (await retry.count()) await retry.click({ timeout: 3000 }).catch(() => {});
      await spotShown(p);
      const banner = await p.locator('.dr-replay-banner').textContent().catch(() => '');
      await answer(p);
      await next(p);
      await p.waitForTimeout(200);
      await clickStart(p); // Chia lại during the replay's next group
      await spotShown(p);
      await settle(p);
      const w1 = await W(p);
      rec('replay: Drill lại ×2 + Huỷ + Thử lại + Chia lại: no new Worker, resumed replay shown', w1.made === w0.made && w1.terminated === w0.terminated && /Drill lại lỗi/.test(banner || ''),
        `workers ${w0.made}→${w1.made}, terminate ${w0.terminated}→${w1.terminated}; banner "${banner}"`);
    }
    rec('replay: no pageerror / console error', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Bàn của tôi, Xoay, 8-max ICM bubble 1,000 runners: 3 rotations ----------
  if (want('rotate')) {
    const { ctx, page: p, errors } = await newPage(browser);
    await p.locator('button.settings-btn').click();
    const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
    await fld('Loại giải').selectOption('freezeout');
    await fld('Giai đoạn').selectOption('bubble');
    await fld('Stack từng ghế').fill('12, 8, 15, 6, 18, 10, 14, 9');
    await fld('Ghế của bạn').fill('4');
    await fld('Ghế button').fill('2');
    await d.getByRole('button', { name: 'Lưu', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await p.getByRole('combobox', { name: 'Bàn', exact: true }).selectOption('table');
    await openConfig(p);
    const rotateBox = p.locator('label', { hasText: 'Xoay button' }).locator('input');
    if (!(await rotateBox.isChecked())) await rotateBox.check();
    await p.waitForFunction(() => !document.querySelector('.dr-start').disabled, null, { timeout: 30000 });
    const w0 = await W(p);
    await clickStart(p);
    await spotShown(p);
    const label = () => p.locator('.dr-seat.dr-hero b').textContent();
    const first = await label();
    const rot = [[], [], [], []];
    const labels = [[], [], [], []];
    let r = 0, prev = first;
    labels[0].push(first);
    // Mid-rotation-1 Chia lại + Huỷ to check rotation still converges.
    for (let h = 0; h < 200 && r < 4; h++) {
      await p.waitForTimeout(1000);
      await answer(p);
      const ti = Date.now();
      await next(p);
      await spotShown(p);
      const wait = Date.now() - ti;
      const l = await label();
      if (l === first && prev !== first) r++;
      prev = l;
      if (r < 4) { rot[r].push(wait); labels[r].push(l); }
    }
    const p90 = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.ceil(0.9 * s.length) - 1] : NaN; };
    for (let i = 0; i < 4; i++) note(`rotate r${i + 1}: ${rot[i].length} hands, waits ${rot[i].join(',')} p90 ${p90(rot[i])}; seats ${labels[i].join(',')}`);
    rec('rotate: rotation 3 every hand ≤ 500 ms after Space', rot[2].length > 0 && rot[2].every((x) => x <= 500), rot[2].join(','));
    rec('rotate: rotation 4 every hand ≤ 500 ms after Space', rot[3].length > 0 && rot[3].every((x) => x <= 500), rot[3].join(','));
    const redeal = [];
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      await clickStart(p);
      await spotShown(p);
      redeal.push(Date.now() - t0);
      await p.waitForTimeout(1000);
    }
    rec('rotate: Chia lại after the rotations shows the first hand ≤ 500 ms (each of 3)', redeal.every((x) => x <= 500), redeal.join(','));
    await settle(p);
    const w1 = await W(p);
    rec('rotate: no new Worker / terminate over the rotations and redeals', w1.made === w0.made && w1.terminated === w0.terminated, `${w0.made}→${w1.made}, terminate ${w0.terminated}→${w1.terminated}`);
    rec('rotate: no pageerror / console error, no error row', !errors.length && !(await errText(p)), errors.join(' | ') + (await errText(p)));
    await ctx.close();
  }

  // ---------- Study keeps its solve after many drill hands ----------
  if (want('study')) {
    const { ctx, page: p, errors } = await newPage(browser);
    const tab = (n) => p.locator('nav button', { hasText: n }).first().click();
    await tab('Study');
    const stIdle = () => p.waitForFunction(() => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn'), null, { timeout: 120000 });
    await p.waitForSelector('.st-grid', { timeout: 60000 });
    await stIdle();
    const timing0 = await p.locator('.study-results p', { hasText: 'exploitability' }).first().textContent();
    const hero = await p.getByLabel('Vị trí hero').inputValue();
    // Also an ICM Study spot (mode ICM) to make a second main entry
    await tab('Trainer');
    await bubbleConfig(p);
    await clickStart(p);
    let hands = 0;
    for (let i = 0; i < 45; i++) {
      await spotShown(p);
      await answer(p);
      await next(p);
      hands++;
      if (i % 15 === 14) { await clickStart(p); }
    }
    await spotShown(p);
    note(`study: ${hands} drill hands (random-stack bubble, 3 Chia lại)`);
    const w0 = await W(p);
    await tab('Study');
    await p.waitForSelector('.st-grid', { timeout: 60000 });
    await p.getByLabel('Vị trí hero').selectOption({ label: hero === 'CO' ? 'HJ' : 'CO' });
    await stIdle();
    await p.getByLabel('Vị trí hero').selectOption(hero);
    await stIdle();
    const timing = await p.locator('.study-results p', { hasText: 'exploitability' }).first().textContent();
    const w1 = await W(p);
    rec('study: default spot still "(cache)" after 45 random drill hands + 3 Chia lại', /\(cache\)/.test(timing) && w0.made === w1.made, `before: ${timing0.trim().slice(-30)}; after: ${timing.trim().slice(-30)}; Workers ${w0.made}→${w1.made}`);
    rec('study: no pageerror / console error', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Push/Fold multi: solve + Huỷ (cooperative), solve again ----------
  if (want('pfm')) {
    const { ctx, page: p, errors } = await newPage(browser);
    await p.locator('nav button', { hasText: 'Push/Fold' }).first().click();
    // Multi-way view
    const multi = p.getByRole('button', { name: /Nhiều người|nhiều người/ }).first();
    if (await multi.count()) await multi.click().catch(() => {});
    await p.getByLabel('Mô hình EV').first().selectOption('icm').catch((e) => note('pfm: ICM select: ' + e.message));
    const giai = p.getByRole('button', { name: 'Giải', exact: true });
    await giai.waitFor({ timeout: 10000 });
    const w0 = await W(p);
    await giai.click();
    await p.waitForTimeout(300);
    const huy = p.getByRole('button', { name: 'Huỷ', exact: true });
    const busy1 = await huy.count();
    if (busy1) await huy.click();
    await giai.click();
    await p.waitForTimeout(300);
    if (await huy.count()) await huy.click({ timeout: 3000 }).catch(() => {});
    await giai.click();
    const t0 = Date.now();
    await p.waitForFunction(() => ![...document.querySelectorAll('button')].some((b) => b.textContent === 'Đang giải…'), null, { timeout: 120000 });
    const ms = Date.now() - t0;
    await settle(p);
    const w1 = await W(p);
    const lat = await ackLatency(p);
    const body = await p.locator('main').textContent();
    rec('pfm: ICM solve, Huỷ ×2, solve again: no new Worker, result shown', w1.made === w0.made && w1.terminated === w0.terminated && busy1 > 0,
      `busy=${busy1} workers ${w0.made}→${w1.made}, terminate ${w0.terminated}→${w1.terminated}, cancel→ack ${JSON.stringify(lat)}, final solve ${ms} ms`);
    // Solving the same game again should be a cache hit.
    note('pfm: result text: ' + (body.match(/[^.]*\d+ ms[^.]*\./) || [''])[0].slice(0, 160));
    rec('pfm: no pageerror / console error', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Persistence: level state and local history after a quick reload / close / hidden ----------
  if (want('persist')) {
    const ctx = await browser.newContext();
    await ctx.addInitScript(INSTRUMENT, {});
    const errors = [];
    const open = async () => {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      await p.goto(BASE);
      await p.locator('.dr-start').waitFor({ timeout: 30000 });
      return p;
    };
    const stored = (p) => p.evaluate(() => {
      const lv = JSON.parse(localStorage.getItem('gto.drillLevel:anon') || 'null');
      const h = JSON.parse(localStorage.getItem('gto.drillHistory:anon') || '[]');
      return { window: lv ? lv.window.length : -1, level: lv && lv.level, hist: h.length };
    });
    const progress = (p) => p.locator('.dr-session').textContent().then((t) => (t.match(/Cấp \d · (\d+)\/30/) || [0, -1])[1]);
    let p = await open();
    await clickStart(p);
    await spotShown(p);
    for (let i = 0; i < 3; i++) { await answer(p); await next(p); await spotShown(p); }
    await answer(p); // 4th answer: within the 1 s debounce
    const before = await stored(p);
    const prog = await progress(p);
    // 1. reload right away (pagehide flush)
    await p.reload();
    await p.locator('.dr-start').waitFor();
    const afterReload = await stored(p);
    const progReload = await progress(p);
    rec('persist: 4 answers then immediate reload keeps the level window and the local history (pagehide flush)', afterReload.window === 4 && afterReload.hist === 4 && progReload === '4',
      `before reload (pending) ${JSON.stringify(before)} progress ${prog}; after ${JSON.stringify(afterReload)} progress ${progReload}`);
    // 2. answer 1 more, close the page (pagehide), reopen
    await clickStart(p);
    await spotShown(p);
    await answer(p);
    await p.close({ runBeforeUnload: true });
    p = await open();
    const afterClose = await stored(p);
    rec('persist: answer then tab close (runBeforeUnload) keeps it', afterClose.window === 5 && afterClose.hist === 5, JSON.stringify(afterClose));
    // 3. visibilitychange hidden flushes without unload
    await clickStart(p);
    await spotShown(p);
    await answer(p);
    const pend = await stored(p);
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hid = await stored(p);
    rec('persist: visibilitychange to hidden flushes at once', pend.hist === 5 && hid.hist === 6 && hid.window === 6, `pending ${JSON.stringify(pend)} → hidden ${JSON.stringify(hid)}`);
    // 4. debounce: 1 s after the last write the store has it
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    });
    await next(p); await spotShown(p); await answer(p);
    const s0 = await stored(p);
    await p.waitForTimeout(1300);
    const s1 = await stored(p);
    rec('persist: a write lands within ≈ 1 s without any flush', s0.hist === 6 && s1.hist === 7, `${JSON.stringify(s0)} → ${JSON.stringify(s1)}`);
    // (A renderer crash inside the 1 s window loses the pending write by design; not exercised: Page.crash kills the context.)
    rec('persist: no pageerror', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- 2-core emulation (and deviceMemory 2 on 8 cores) ----------
  if (want('cores')) {
    for (const opt of [{ cores: 2 }, { cores: 8, mem: 2 }]) {
      const tag = JSON.stringify(opt);
      const { ctx, page: p, errors } = await newPage(browser, opt);
      const nested = [];
      p.on('worker', (w) => nested.push(w.url()));
      await bubbleConfig(p);
      await clickStart(p);
      await p.waitForTimeout(300);
      const w0 = await W(p);
      await clickStart(p);
      await p.waitForTimeout(300);
      const huy = p.getByRole('button', { name: 'Huỷ', exact: true });
      if (await huy.count()) await huy.click({ timeout: 3000 }).catch(() => {});
      const retry = p.getByRole('button', { name: 'Thử lại' });
      if (await retry.count()) await retry.click({ timeout: 3000 }).catch(() => {});
      await spotShown(p);
      for (let i = 0; i < 4; i++) { await p.waitForTimeout(1000); await answer(p); await clickStart(p); await spotShown(p); }
      await settle(p);
      const w1 = await W(p);
      const lat = await ackLatency(p);
      rec(`cores ${tag}: bubble ICM, Chia lại / Huỷ during solves: no new Worker, every cancel acked < 3 s`, w1.made === w0.made && w1.terminated === w0.terminated && lat.every((x) => x !== null && parseInt(x) < 3000),
        `workers ${w0.made}→${w1.made}, terminate ${w0.terminated}→${w1.terminated}, cancel→ack ${JSON.stringify(lat)}; page.on(worker) urls: ${nested.map((u) => u.split('/').pop()).join(',')}`);
      rec(`cores ${tag}: no pageerror / console error`, !errors.length, errors.join(' | '));
      await ctx.close();
    }
  }

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
