// DRILL-1 tester exploration of the Trainer drill (headless). Usage: node qa/scripts/drill1-tester-explore.cjs [baseUrl] [phase...]
// Expects `npx vite preview --port 4173`. Settings envelopes: /tmp/drill1-settings.json (qa/scripts/drill1-tester-settings.mts).
const { chromium } = require('playwright');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:4173/';
const PHASES = process.argv.slice(3);
const SETTINGS = JSON.parse(fs.readFileSync('/tmp/drill1-settings.json', 'utf8'));
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 400) : ''}`);
};
const note = (s) => console.log('NOTE  ' + s);
const want = (p) => !PHASES.length || PHASES.includes(p);

async function newPage(browser, { width = 1280, height = 900, settings, cores, mobile } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  const errors = [];
  await ctx.addInitScript(({ settings, cores }) => {
    if (settings && !sessionStorage.getItem('seeded')) {
      localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify(settings));
      sessionStorage.setItem('seeded', '1');
    }
    if (cores) Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => cores });
    // Count Worker constructions in this realm (the nested ICM helpers are created inside the worker, not here).
    const W = window.Worker;
    window.__workers = 0;
    window.Worker = function (...a) { window.__workers++; return new W(...a); };
    window.Worker.prototype = W.prototype;
    // Log every DOM state where a hand is shown, the feedback is missing and an answered marker (aria-pressed) or the
    // feedback fallback text is present (QA probe for a feedback flicker).
    window.__flicker = [];
    window.__keys = [];
    window.addEventListener('keydown', (e) => { window.__keys.push(['down', e.key, performance.now() | 0, e.target.tagName + '.' + e.target.className]); if (window.__keys.length > 12) window.__keys.shift(); }, true);
    window.addEventListener('keyup', (e) => { window.__keys.push(['up', e.key, performance.now() | 0, e.target.tagName + '.' + e.target.className]); if (window.__keys.length > 12) window.__keys.shift(); }, true);
    window.addEventListener('click', (e) => { window.__keys.push(['click', e.target.textContent.slice(0, 10), performance.now() | 0]); }, true);
    let prevFb = false, prevCards = '', prevPressed = false, prevPrompt = '';
    new MutationObserver(() => {
      const fb = !!document.querySelector('.dr-feedback');
      const cards = [...document.querySelectorAll('.dr-spot .hand .card')].map((c) => c.textContent).join('');
      const fallback = /Đang tải phần giải thích/.test(document.querySelector('.dr-spot')?.textContent || '');
      const pressed = !!document.querySelector('.dr-spot button[aria-pressed=true]');
      if (prevFb && !fb && cards === prevCards) window.__flicker.push({ t: performance.now() | 0, cards, fallback, pressed, html: (document.querySelector('.dr-spot')?.innerHTML || '').slice(-400) });
      if (fb !== prevFb || cards !== prevCards) { window.__trace = window.__trace || []; window.__trace.push([performance.now() | 0, cards, fb, pressed]); if (window.__trace.length > 30) window.__trace.shift(); }
      if (prevCards && cards && cards !== prevCards && !prevFb && !prevPressed) window.__flicker.push({ kind: 'replaced-unanswered', t: performance.now() | 0, from: prevCards, to: cards, prevPrompt });
      prevFb = fb; prevCards = cards; prevPressed = pressed; prevPrompt = (document.querySelector('.dr-prompt')?.textContent || '').slice(0, 60);
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  }, { settings, cores });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('worker', (w) => { page.__wk = (page.__wk || 0) + 1; w.on('worker', () => {}); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  await page.waitForSelector('.dr-start', { timeout: 30000 });
  return { ctx, page, errors };
}

const spotReady = (page, timeout = 90000) => page.waitForFunction(
  // An error row / config error (not the red numbers inside the feedback, which also use .error).
  () => (document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')) || [...document.querySelectorAll('.drill .error')].some((e) => !e.closest('.dr-feedback')), null, { timeout });

async function readSpot(page) {
  return page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const seats = [...document.querySelectorAll('.dr-seat')].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
    const err = [...document.querySelectorAll('.drill .error')].filter((e) => !e.closest('.dr-feedback')).map((e) => e.textContent).join(' | ');
    return { fb: !!document.querySelector('.dr-feedback'), anyErr: [...document.querySelectorAll('.drill .error')].map((e) => e.className + ':' + e.textContent).join('|'), loading: !!document.querySelector('.drill [role=status] button'), level: document.querySelector('select[aria-label="Độ khó"]')?.value, summary: t('.dr-summary'), prompt: t('.dr-prompt'), seats, timer: !!document.querySelector('.dr-timer, [role=timer], .timer-bar, .dr-timebar'), cards: [...document.querySelectorAll('.dr-spot .hand .card')].map((c) => c.textContent).join(''), rng: t('.dr-rng'), banner: t('.dr-level-banner'), err };
  });
}

/** Answers `n` hands: each one `delay` ms after it is visible (S / C or F alternately), then Space when the feedback shows. */
async function playHands(page, n, { delay = 1000, onSpot } = {}) {
  const waits = [];
  const spots = [];
  for (let i = 0; i < n; i++) {
    const t0 = Date.now();
    await spotReady(page);
    waits.push(Date.now() - t0);
    const sp = await readSpot(page);
    if (sp.err) { spots.push(sp); note('error shown: ' + sp.err); break; }
    spots.push(sp);
    if (onSpot) await onSpot(sp, i);
    await page.waitForTimeout(delay);
    const isCall = /call hay fold\?/.test(sp.prompt);
    const key = i % 2 ? 'f' : isCall ? 'c' : 's';
    await page.keyboard.press(key);
    try { await page.waitForSelector('.dr-feedback', { timeout: 15000 }); } catch (e) {
      const dbg = await page.evaluate(() => ({ trace: window.__trace, keys: window.__keys, flicker: window.__flicker, prompt: document.querySelector('.dr-prompt')?.textContent, cards: [...document.querySelectorAll('.dr-spot .hand .card')].map((c) => c.textContent).join(''), loading: !!document.querySelector('.drill [role=status] button'), pressed: [...document.querySelectorAll('.dr-spot button')].map((b) => b.textContent + ':' + b.getAttribute('aria-pressed') + ':' + b.disabled).join(',') })); dbg.read = { prompt: sp.prompt, cards: sp.cards };
      await page.screenshot({ path: '/tmp/drill1-nofeedback.png', fullPage: true });
      console.log('NOTE  no feedback after key ' + key + ': ' + JSON.stringify(dbg));
      throw e;
    }
    await page.keyboard.press(' ');
  }
  return { waits, spots };
}

const p90 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)]; };
const heroBb = (prompt) => {
  const m = prompt.match(/ở (\w+) \(([\d.,]+)bb/) || prompt.match(/Bạn ở (\w+) với ([\d.,]+)bb/);
  return m ? { pos: m[1], bb: +m[2].replace(',', '.') } : null;
};
const seatBbs = (seats) => seats.map((s) => +(((s.match(/^(?:UTG\+\d|UTG|LJ|HJ|CO|BTN|SB|BB|MP\d?)([\d.,]+)bb/) || [])[1]) || 'NaN').replace(',', '.'));

async function setLevel(page, v) {
  await page.getByLabel('Độ khó').selectOption(String(v));
  // Move focus off the select (S / C / F would go to its type-ahead).
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
}

(async () => {
  const browser = await chromium.launch();

  // ---------- Levels 1..4 at 1 s cadence, level changes mid-run ----------
  if (want('levels')) {
    const { ctx, page, errors } = await newPage(browser);
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    const t0 = Date.now();
    await spotReady(page);
    note(`first spot (Cấp 1) after ${Date.now() - t0} ms`);
    // Cấp 1: 12 hands
    let r = await playHands(page, 12);
    const l1 = r.spots;
    const badL1 = l1.filter((s) => {
      const h = heroBb(s.prompt);
      return !/^Giữa giải \(mid\) · .* · ICM \(gần chipEV\)/.test(s.summary) || !/Shove hay fold\?/.test(s.prompt) || !h || !['BTN', 'SB'].includes(h.pos) || h.bb < 10 || h.bb > 15;
    });
    rec('Cấp 1: every hand mid, ICM (gần chipEV), open from BTN/SB, hero 10–15bb', !badL1.length, JSON.stringify(badL1.slice(0, 2)));
    const deep = l1.filter((s) => seatBbs(s.seats).filter((x) => x > 20).length >= 1).length;
    rec('Cấp 1: ≥ 50% of hands have another seat > 20bb', deep >= l1.length / 2, `${deep}/${l1.length}`);
    note(`Cấp 1 waits ms: ${r.waits.join(',')} p90 ${p90(r.waits.slice(1))}`);
    rec('Cấp 1: no RNG roll / timebank', l1.every((s) => !s.rng && !s.timer));

    // Mid-run change to Cấp 2 while a spot is shown (unanswered)
    await spotReady(page);
    await setLevel(page, 2);
    await page.keyboard.press('f').catch(() => {});
    await page.waitForSelector('.dr-feedback', { timeout: 15000 }).catch(() => {});
    await page.keyboard.press(' ');
    r = await playHands(page, 10);
    const l2 = r.spots;
    const badL2 = l2.filter((s) => !/^Bubble · /.test(s.summary) || !/· ICM( ·|$)/.test(s.summary) || /gần chipEV/.test(s.summary));
    rec('Cấp 2 (changed mid-run): every next hand is Bubble, ICM', !badL2.length, JSON.stringify(badL2.slice(0, 3).map((s) => s.summary)));
    const l2bb = l2.map((s) => heroBb(s.prompt)).filter(Boolean);
    rec('Cấp 2: hero 5–20bb', l2bb.every((h) => h.bb >= 5 && h.bb <= 20), JSON.stringify(l2bb));
    rec('Cấp 2: some call spots (config has open+call)', l2.some((s) => /call hay fold\?/.test(s.prompt)), l2.map((s) => /call/.test(s.prompt) ? 'C' : 'O').join(''));
    note(`Cấp 2 waits ms: ${r.waits.join(',')} p90 ${p90(r.waits.slice(1))}`);

    await setLevel(page, 3);
    r = await playHands(page, 12);
    const l3 = r.spots;
    note('Cấp 3 per hand: ' + JSON.stringify(l3.slice(0, 4).map((s) => [s.level, s.banner, s.rng, s.summary.slice(0, 30), s.prompt.slice(0, 40)])));
    note('Cấp 2 last: ' + JSON.stringify(l2.slice(-3).map((s) => [s.level, s.summary.slice(0, 40), s.prompt.slice(0, 40)])));
    const badL3 = l3.slice(1).filter((s) => !/^(ITM \(vừa vào tiền\)|Bubble bàn cuối) · /.test(s.summary));
    rec('Cấp 3: every hand ITM or Bubble bàn cuối', !badL3.length, JSON.stringify(badL3.slice(0, 3).map((s) => s.summary)));
    rec('Cấp 3: RNG roll shown on each hand (after the one shown at the change)', l3.slice(1).every((s) => /RNG/.test(s.rng)), l3.map((s) => s.rng ? 'r' : '-').join(''));
    const ftb = l3.filter((s) => /^Bubble bàn cuối/.test(s.summary));
    note(`Cấp 3: ${ftb.length}/${l3.length} final-table bubble; e.g. ${ftb[0]?.summary}`);
    for (const s of ftb) {
      const m = s.summary.match(/còn (\d+)\/[\d.]+ người/);
      if (m && +m[1] !== s.seats.length + 1) rec('Cấp 3 FT bubble: players left = seats + 1', false, s.summary);
    }
    note(`Cấp 3 waits ms: ${r.waits.join(',')} p90 ${p90(r.waits.slice(1))}`);

    await setLevel(page, 4);
    r = await playHands(page, 10, { delay: 1000 });
    const l4 = r.spots;
    const badL4 = l4.slice(1).filter((s) => !/^Bàn cuối \(final table\) · /.test(s.summary));
    rec('Cấp 4: every hand Bàn cuối (final table)', !badL4.length, JSON.stringify(badL4.slice(0, 3).map((s) => s.summary)));
    rec('Cấp 4: PKO shown (GG default is a bounty event)', l4.every((s) => /PKO/.test(s.summary)), l4[0]?.summary);
    const l4bb = l4.map((s) => heroBb(s.prompt)).filter(Boolean);
    rec('Cấp 4: hero 3–20bb', l4bb.every((h) => h.bb >= 3 && h.bb <= 20), JSON.stringify(l4bb));
    note(`Cấp 4 waits ms: ${r.waits.join(',')} p90 ${p90(r.waits.slice(1))}; timer seen: ${l4.map((s) => (s.timer ? 't' : '-')).join('')}`);

    // Demotion back to Cấp 1 with queued Cấp 4 hands (call spots likely): next hand must be a Cấp 1 open
    await spotReady(page);
    const X = await readSpot(page);
    note('X before demotion: ' + JSON.stringify([X.level, X.summary.slice(0, 40), X.prompt.slice(0, 50), X.cards]));
    await setLevel(page, 1);
    const snap = () => page.evaluate(() => ({ t: Date.now() % 100000, fb: !!document.querySelector('.dr-feedback'), load: !!document.querySelector('.drill [role=status] .progress, .drill [role=status] button'),
      cards: [...document.querySelectorAll('.dr-spot .hand .card')].map((c) => c.textContent).join(''), active: document.activeElement?.tagName + '.' + document.activeElement?.className,
      lvl: document.querySelector('select[aria-label="Độ khó"]').value, timer: document.querySelector('.dr-spot')?.innerHTML.match(/timer|timebank|dr-tb/i)?.[0] }));
    note('snap after setLevel: ' + JSON.stringify(await snap()));
    await page.keyboard.press('f');
    for (let i = 0; i < 3; i++) { await page.waitForTimeout(150); note('snap after f: ' + JSON.stringify(await snap())); }
    await page.waitForSelector('.dr-feedback', { timeout: 15000 });
    await page.keyboard.press(' ');
    {
      let last = '';
      for (let i = 0; i < 300; i++) {
        const x = await page.evaluate(() => {
          const sp = document.querySelector('.dr-spot');
          return { fb: !!document.querySelector('.dr-feedback'), load: !!document.querySelector('.drill [role=status] button'), cards: [...document.querySelectorAll('.dr-spot .hand .card')].map((c) => c.textContent).join(''),
            tail: sp ? sp.innerHTML.slice(-300) : '', pressed: [...document.querySelectorAll('.dr-spot button[aria-pressed=true]')].map((b) => b.textContent).join() };
        });
        const k = JSON.stringify([x.fb, x.load, x.cards, x.pressed]);
        if (k !== last) { note('transition @' + i * 30 + 'ms: ' + k + (x.fb ? '' : ' tail=' + x.tail.replace(/\s+/g, ' '))); last = k; }
        if (x.cards !== X.cards && !x.load) break;
        await page.waitForTimeout(30);
      }
    }
    r = await playHands(page, 4);
    const after = r.spots;
    const badA = after.filter((s) => !/^Giữa giải \(mid\)/.test(s.summary) || !/Shove hay fold\?/.test(s.prompt));
    rec('Back to Cấp 1 mid-run: next hands are Cấp 1 mid opens (queued Cấp 4 hands dropped)', !badA.length, JSON.stringify(badA.map((s) => s.summary.slice(0, 60) + ' | ' + s.prompt.slice(0, 50))));
    note(`after demotion waits ms: ${r.waits.join(',')}`);
    note('after: ' + JSON.stringify(after.map((s) => [s.fb, s.anyErr, s.loading, s.level, s.summary.slice(0, 30), s.prompt.slice(0, 50), s.cards, s.timer])));
    note('Cấp 4 hands: ' + JSON.stringify(l4.map((s) => [s.level, s.summary.slice(0, 30), s.prompt.slice(0, 40), s.cards])));

    // Session counter / report / history
    const sess = await page.locator('.dr-session').textContent();
    note('session: ' + sess.replace(/\s+/g, ' ').slice(0, 200));
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.waitForSelector('.dr-report h3', { timeout: 15000 });
    const rep = await page.locator('.dr-report').innerText();
    rec('session report lists Giữa giải (mid), Bubble, ITM, Bàn cuối', /Giữa giải \(mid\)/.test(rep) && /Bubble/.test(rep) && /ITM/.test(rep) && /Bàn cuối/.test(rep), rep.slice(0, 500).replace(/\n/g, ' | '));
    fs.writeFileSync('/tmp/drill1-report.txt', rep);
    // Drill lại from the report if offered
    const replayBtn = page.getByRole('button', { name: /Drill lại/ }).first();
    if (await replayBtn.count()) {
      await replayBtn.click();
      const t1 = Date.now();
      await spotReady(page);
      const rs = await readSpot(page);
      const banner = await page.locator('.dr-replay-banner').count();
      rec('Drill lại from the session report shows a replay hand', banner === 1 && !rs.err, `${Date.now() - t1} ms; ${rs.summary.slice(0, 100)} ${rs.err}`);
      const rr = await playHands(page, 6, { delay: 300 });
      note('replay hands: ' + rr.spots.map((s) => s.summary.slice(0, 30)).join(' / '));
      const endTxt = await page.locator('.drill').innerText();
      note('after replay: ' + (endTxt.match(/Drill lại[^\n]*\n[^\n]*/g) || []).slice(0, 3).join(' || '));
    } else note('no Drill lại button in session report');
    // History
    await page.locator('.dr-history').waitFor({ timeout: 10000 }).catch(() => {});
    const hist = (await page.locator('.dr-history').count()) ? await page.locator('.dr-history').innerText() : '';
    rec('history Theo giai đoạn lists Giữa giải (mid)', /Theo giai đoạn[\s\S]*Giữa giải \(mid\)/.test(hist), hist.slice(0, 300).replace(/\n/g, ' | '));
    fs.writeFileSync('/tmp/drill1-history.txt', hist);
    // reload: local records with mid survive
    await page.reload();
    await page.waitForSelector('.dr-history', { timeout: 20000 }).catch(() => {});
    const hist2 = (await page.locator('.dr-history').count()) ? await page.locator('.dr-history').innerText() : '';
    rec('after reload: history still lists Giữa giải (mid)', /Giữa giải \(mid\)/.test(hist2));
    rec('level persisted across reload (Cấp 1 selected)', /^Cấp 1/.test(await page.getByLabel('Độ khó').locator('option:checked').textContent()));
    note('flicker: ' + JSON.stringify(await page.evaluate(() => window.__flicker)).slice(0, 1500));
    rec('levels run: no page/console errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Fast answers (300 ms) at Cấp 2 bubble: stress the hand buffer ----------
  if (want('fast')) {
    const { ctx, page, errors } = await newPage(browser);
    await setLevel(page, 2);
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    const t0 = Date.now();
    await spotReady(page);
    note(`first spot (Cấp 2 bubble) after ${Date.now() - t0} ms`);
    const r = await playHands(page, 24, { delay: 1000 });
    const w = r.waits.slice(1);
    note(`Cấp 2 1s cadence waits: ${w.join(',')}`);
    rec('Cấp 2 at 1 s cadence: p90 wait ≤ 500 ms', p90(w) <= 500, `p90 ${p90(w)} max ${Math.max(...w)}`);
    const r2 = await playHands(page, 12, { delay: 150 });
    note(`Cấp 2 0.15 s cadence waits: ${r2.waits.join(',')}`);
    // Huỷ / Chia lại during a run
    await page.getByRole('button', { name: 'Chia lại' }).click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Chia lại' }).click().catch(() => {});
    await page.waitForTimeout(100);
    const cancel = page.getByRole('button', { name: 'Huỷ' });
    if (await cancel.count()) await cancel.click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Chia lại|Bắt đầu drill/ }).first().click();
    await spotReady(page);
    const sp = await readSpot(page);
    rec('Chia lại ×2 + Huỷ + Chia lại: a Bubble hand comes back, no error', /^Bubble/.test(sp.summary) && !sp.err, sp.summary.slice(0, 80) + sp.err);
    rec('fast run: no page/console errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Tự chọn ----------
  if (want('custom')) {
    const { ctx, page, errors } = await newPage(browser);
    await page.locator('.dr-config summary').click();
    await setLevel(page, 'custom');
    const stageSel = page.getByLabel('Giai đoạn');
    rec('Tự chọn: Giai đoạn enabled, default Stack thực tế checked', !(await stageSel.isDisabled()) && await page.locator('.dr-config label', { hasText: 'Stack thực tế' }).locator('input').isChecked());
    const lblMin = await page.locator('.dr-config label', { has: page.getByLabel('Stack nhỏ nhất') }).innerText();
    rec('Tự chọn field: label "Stack của bạn từ"', /Stack của bạn từ/.test(lblMin), lblMin);
    const summ = (await page.locator('.dr-config summary').innerText()).trim();
    note('Tự chọn closed summary: ' + summ);
    for (const stage of ['mid', 'bubble', 'itm', 'finalTable', 'early']) {
      await stageSel.selectOption(stage);
      await page.getByRole('button', { name: /Bắt đầu drill|Áp dụng & chia lại|Chia lại/ }).first().click();
      const t0 = Date.now();
      await spotReady(page);
      const ms = Date.now() - t0;
      const r = await playHands(page, 4, { delay: 400 });
      const s0 = r.spots[0];
      note(`Tự chọn ${stage}: first ${ms} ms; ${s0.summary.slice(0, 140)}; waits ${r.waits.join(',')}`);
      const hb = r.spots.map((s) => heroBb(s.prompt)).filter(Boolean);
      rec(`Tự chọn ${stage}: hero stacks within 5–15bb`, hb.every((h) => h.bb >= 5 && h.bb <= 15), JSON.stringify(hb));
      if (stage === 'early') rec('Tự chọn early: chipEV', r.spots.every((s) => /chipEV$/.test(s.summary.split('·').pop().trim()) || /chipEV/.test(s.summary)), s0.summary);
      if (stage === 'mid') rec('Tự chọn mid: ICM (gần chipEV)', r.spots.every((s) => /ICM \(gần chipEV\)/.test(s.summary)), s0.summary);
      await page.locator('.dr-config summary').click().catch(() => {});
    }
    // Random stacks, equal stacks
    await page.locator('.dr-config label', { hasText: 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
    await stageSel.selectOption('bubble');
    await page.getByRole('button', { name: /Áp dụng & chia lại|Chia lại/ }).first().click();
    let r = await playHands(page, 4, { delay: 400 });
    rec('Tự chọn random stacks bubble: all seats ≤ 15bb', r.spots.every((s) => seatBbs(s.seats).every((x) => x <= 15)), JSON.stringify(r.spots.map((s) => seatBbs(s.seats))));
    await page.locator('.dr-config summary').click().catch(() => {});
    await page.locator('.dr-config label', { hasText: 'Mọi người cùng stack' }).locator('input').check();
    await page.getByRole('button', { name: /Áp dụng & chia lại|Chia lại/ }).first().click();
    r = await playHands(page, 4, { delay: 400 });
    rec('Tự chọn equal stacks: all seats equal', r.spots.every((s) => new Set(seatBbs(s.seats)).size === 1), JSON.stringify(r.spots.map((s) => seatBbs(s.seats))));
    // Invalid stack range under Tự chọn field
    await page.locator('.dr-config summary').click().catch(() => {});
    await page.locator('.dr-config label', { hasText: 'Stack thực tế' }).locator('input').check();
    await page.getByLabel('Stack nhỏ nhất').fill('25');
    await page.waitForTimeout(200);
    const errTxt = (await page.locator('.dr-config-error, .dr-config .error').allTextContents()).join(' ');
    rec('Tự chọn field: min 25bb rejected with an error', /2–20bb|Stack/.test(errTxt), errTxt);
    await page.getByLabel('Stack nhỏ nhất').fill('5');
    // Back to a level: summary and disabled controls
    await setLevel(page, 3);
    await page.waitForTimeout(200);
    rec('Cấp 3 config: Giai đoạn, Mô hình EV, stack inputs disabled', await stageSel.isDisabled() && await page.getByLabel('Mô hình EV').isDisabled() && await page.getByLabel('Stack nhỏ nhất').isDisabled());
    const noteTxt = await page.locator('.dr-config').innerText();
    rec('Cấp 3 config note "Do cấp độ quyết định: ITM và bubble bàn cuối (ICM)…"', /Do cấp độ quyết định: ITM và bubble bàn cuối \(ICM\), tay sát ngưỡng, .*RNG\. Số ghế và loại tình huống vẫn theo cấu hình\./.test(noteTxt), noteTxt.slice(0, 400).replace(/\n/g, ' | '));
    const minVal = await page.getByLabel('Stack nhỏ nhất').inputValue();
    note(`Cấp 3: disabled stack inputs show ${minVal}–${await page.getByLabel('Stack lớn nhất').inputValue()} (level hero range is 5–20)`);
    rec('custom run: no page/console errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Satellite ----------
  if (want('sat')) {
    for (const key of (process.env.SATKEYS || 'sat1000,sat30').split(',')) {
      const { ctx, page, errors } = await newPage(browser, { settings: SETTINGS[key] });
      for (const lv of [1, 2, 3, 4]) {
        await setLevel(page, lv);
        await page.getByRole('button', { name: /Bắt đầu drill|Chia lại|Áp dụng/ }).first().click();
        const t0 = Date.now();
        let r;
        try { r = await playHands(page, 5, { delay: 600 }); } catch (e) { rec(`${key} Cấp ${lv}: hands appear`, false, e.message); continue; }
        const s0 = r.spots[0];
        const err = r.spots.find((s) => s.err);
        note(`${key} Cấp ${lv}: ${Date.now() - t0} ms for 5; waits ${r.waits.join(",")}; ${r.spots.map((s) => s.summary.split('·')[0].trim()).join(' / ')}; e.g. ${s0.summary.slice(0, 160)}`);
        rec(`${key} Cấp ${lv}: hands without error`, !err, err?.err);
        if (lv >= 2) rec(`${key} Cấp ${lv}: satellite bubble spots (Bubble)`, r.spots.every((s) => /^Bubble ·/.test(s.summary)), r.spots.map((s) => s.summary.slice(0, 40)).join(' / '));
        if (lv === 1) rec(`${key} Cấp 1: mid opens from BTN/SB`, r.spots.every((s) => /^Giữa giải/.test(s.summary) && ['BTN', 'SB'].includes(heroBb(s.prompt)?.pos)), r.spots.map((s) => s.prompt.slice(0, 50)).join(' / '));
      }
      const desc = await page.getByLabel('Độ khó').locator('option[value="3"]').getAttribute('title');
      note(`${key} Cấp 3 option title: ${desc}`);
      rec(`${key}: no page/console errors`, !errors.length, errors.join(' | '));
      await ctx.close();
    }
  }

  // ---------- Satellite 1,000 runners, Tự chọn bubble + random stacks, 1 s cadence (comparable with main) ----------
  if (want('satcustom')) {
    const { ctx, page, errors } = await newPage(browser, { settings: SETTINGS.sat1000 });
    await page.locator('.dr-config summary').click();
    await setLevel(page, 'custom');
    await page.getByLabel('Giai đoạn').selectOption('bubble');
    await page.locator('.dr-config label', { hasText: 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
    await page.getByRole('button', { name: /Bắt đầu drill/ }).click();
    const r = await playHands(page, 16, { delay: 1000 });
    const w = r.waits.slice(1);
    note(`sat1000 Tự chọn bubble random, 1 s: waits ${w.join(',')}; p90 ${p90(w)} max ${Math.max(...w)}`);
    rec('sat1000 Tự chọn bubble random 1 s: p90 ≤ 500 ms', p90(w) <= 500, `p90 ${p90(w)}`);
    note('flicker: ' + JSON.stringify(await page.evaluate(() => window.__flicker)).slice(0, 1500));
    rec('satcustom: no errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- Bàn của tôi ----------
  if (want('table')) {
    for (const key of ['table', 'tableBubble']) {
      const { ctx, page, errors } = await newPage(browser, { settings: SETTINGS[key] });
      const srcSel = page.getByLabel('Bàn').first();
      note(`${key}: Bàn select default ${await srcSel.inputValue()}; level select disabled: ${await page.getByLabel('Độ khó').isDisabled()}`);
      if ((await srcSel.inputValue()) !== 'table') await srcSel.selectOption('table');
      await page.getByRole('button', { name: /Bắt đầu drill/ }).click();
      const r = await playHands(page, 3, { delay: 500 });
      note(`${key}: ${r.spots.map((s) => s.summary.slice(0, 160)).join(' // ')}`);
      if (key === 'table') rec('Bàn của tôi at settings stage mid: ICM (gần chipEV)', r.spots.every((s) => /Bàn của tôi.*ICM \(gần chipEV\)/.test(s.summary)), r.spots[0]?.summary);
      else rec('Bàn của tôi bubble: ICM (not gần chipEV)', r.spots.every((s) => /ICM/.test(s.summary) && !/gần chipEV/.test(s.summary)), r.spots[0]?.summary);
      // rotate
      await page.locator('.dr-config summary').click().catch(() => {});
      const rot = page.locator('label', { hasText: /Xoay/ }).locator('input');
      if (await rot.count()) {
        await rot.first().check();
        await page.getByRole('button', { name: /Áp dụng & chia lại|Chia lại/ }).first().click();
        const rr = await playHands(page, 8, { delay: 400 });
        note(`${key} rotate waits: ${rr.waits.join(',')}; heroes ${rr.spots.map((s) => heroBb(s.prompt)?.pos).join(',')}`);
        rec(`${key} rotate: hands without error`, rr.spots.every((s) => !s.err), rr.spots.map((s) => s.err).join(''));
      }
      rec(`${key}: no page/console errors`, !errors.length, errors.join(' | '));
      await ctx.close();
    }
  }

  // ---------- 390 px phone ----------
  if (want('phone')) {
    const { ctx, page, errors } = await newPage(browser, { width: 390, height: 844, mobile: true });
    for (const lv of [1, 3, 4]) {
      await setLevel(page, lv);
      await page.getByRole('button', { name: /Bắt đầu drill|Chia lại|Áp dụng/ }).first().click();
      await spotReady(page);
      const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, over: [...document.querySelectorAll('.drill *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName).slice(0, 5) }));
      rec(`390px Cấp ${lv}: no horizontal overflow`, ov.sw <= 390 && !ov.over.length, JSON.stringify(ov));
      const sp = await readSpot(page);
      await page.screenshot({ path: `/tmp/drill1-390-l${lv}.png`, fullPage: false });
      // answer by tapping the buttons
      await page.locator('.dr-spot button.dr-act-fold').tap();
      await page.waitForSelector('.dr-feedback', { timeout: 15000 });
      const ov2 = await page.evaluate(() => document.documentElement.scrollWidth);
      rec(`390px Cấp ${lv}: feedback without overflow`, ov2 <= 390, `sw ${ov2}; ${sp.summary.slice(0, 80)}`);
      await page.getByRole('button', { name: /Tiếp/ }).tap();
    }
    await page.locator('.dr-config summary').click();
    await page.screenshot({ path: '/tmp/drill1-390-config.png', fullPage: true });
    const ov3 = await page.evaluate(() => document.documentElement.scrollWidth);
    rec('390px config panel open: no overflow', ov3 <= 390, `sw ${ov3}`);
    rec('phone: no page/console errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  // ---------- 2-core fallback ----------
  if (want('cores2')) {
    const { ctx, page, errors } = await newPage(browser, { cores: 2 });
    const workers = [];
    page.on('worker', (w) => workers.push(w.url()));
    await setLevel(page, 2);
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    const r = await playHands(page, 6, { delay: 800 });
    rec('2 cores: Cấp 2 hands appear', r.spots.length === 6 && r.spots.every((s) => !s.err));
    note(`2 cores waits: ${r.waits.join(',')}; page workers: ${workers.map((u) => u.split('/').pop()).join(',')}`);
    rec('2 cores: no page/console errors', !errors.length, errors.join(' | '));
    await ctx.close();
    const c4 = await newPage(browser, { cores: 4 });
    const w4 = [];
    c4.page.on('worker', (w) => w4.push(w.url()));
    await setLevel(c4.page, 2);
    await c4.page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    const r4 = await playHands(c4.page, 6, { delay: 800 });
    note(`4 cores waits: ${r4.waits.join(',')}; page workers: ${w4.map((u) => u.split('/').pop()).join(',')}`);
    rec('4 cores: no page/console errors', !c4.errors.length, c4.errors.join(' | '));
    await c4.ctx.close();
  }

  await browser.close();
  const fails = results.filter((r) => !r.pass);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
