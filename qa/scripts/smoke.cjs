// Headless smoke test of every tab. Usage: node qa/scripts/smoke.cjs [baseUrl]
// Expects `npx vite preview --port 4173` to be running (or pass another base URL).
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

async function tab(page, name) {
  await page.locator('nav button', { hasText: name }).first().click();
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  const headerText = await page.textContent('header');
  rec('app loads, auth area (local mode or sign-in)', /Local mode|Đăng nhập|Đăng xuất/.test(headerText), headerText.slice(0, 80));
  // B-70: one-row header on desktop; on a phone a compact header (≤ 112px) with the 6 tabs on one scrollable line.
  const headerBox = (p) => p.evaluate(() => ({
    h: document.querySelector('header').getBoundingClientRect().height, sw: document.documentElement.scrollWidth,
    tops: [...new Set([...document.querySelectorAll('nav[aria-label="Mục chính"] button')].map((b) => b.offsetTop))].length,
  }));
  /**
   * FIX-1 R-1: the header tools at a width just above the 900px breakpoint, signed in with a long email (injected in
   * place of the Local mode chip unless a real .hdr-user is there): nothing overlaps the nav, the settings chip keeps a
   * readable width, nothing leaves the header / page.
   */
  const toolsClear = (p) => p.evaluate(() => {
    if (!document.querySelector('.hdr-tools .hdr-user')) {
      const u = document.createElement('span');
      u.className = 'small hdr-user';
      u.innerHTML = '<span class="hdr-email">a-very-long-address-for-the-header@example.com</span><button class="link">Đăng xuất</button>';
      document.querySelector('.hdr-tools > :last-child').replaceWith(u);
    }
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const nav = r('header nav'), btn = r('.hdr-tools .settings-btn'), user = r('.hdr-tools .hdr-user'), hdr = r('header');
    const d = { navRight: Math.round(nav.right), btnLeft: Math.round(btn.left), btnW: Math.round(btn.width), userRight: Math.round(user.right), hdrRight: Math.round(hdr.right), sw: document.documentElement.scrollWidth };
    d.ok = btn.left >= nav.right && btn.width >= 40 && user.right <= hdr.right + 0.5 && d.sw <= innerWidth;
    return d;
  });
  {
    const d = await headerBox(page);
    rec('header (desktop): nav on one line, header ≤ 64px', d.tops === 1 && d.h <= 64, JSON.stringify(d));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    mp.on('pageerror', (e) => errors.push('pageerror (phone): ' + e.message));
    await mp.goto(BASE);
    await mp.waitForSelector('nav button');
    const m = await headerBox(mp);
    rec('header (phone 390): ≤ 112px, tabs on one line, no page overflow', m.h <= 112 && m.tops === 1 && m.sw <= 390, JSON.stringify(m));
    await ctx.close();
    const tp = await browser.newPage({ viewport: { width: 960, height: 800 } });
    await tp.goto(BASE);
    await tp.waitForSelector('nav button');
    const t = await toolsClear(tp);
    rec('header (960, signed in with a long email): tools clear of the nav, settings chip ≥ 40px, no overflow', t.ok && (await headerBox(tp)).tops === 1, JSON.stringify(t));
    await tp.close();
  }

  // ---------------- Trainer: tournament drill (B-6, default mode) ----------------
  {
    rec('drill: default Trainer mode is the tournament drill', (await page.locator('h2').first().textContent()).includes('Drill giải đấu'));
    rec('drill: old RFI mode still offered', (await page.getByRole('button', { name: 'Preflop RFI (cash, cũ)' }).count()) === 1);
    // T-2: a new user starts at Cấp 1 with Tự động on (open shove only).
    const lvlSel = page.getByLabel('Độ khó');
    rec('drill: Độ khó shows Cấp 1, Tự động checked', /^Cấp 1/.test(await lvlSel.locator('option:checked').textContent())
      && await page.getByLabel('Tự động lên/xuống cấp').isChecked());
    // UX-1 B-52 / B-54: compact landing (Cấu hình closed, no score before the first decision), nav landmark.
    rec('drill: Cấu hình closed on load', (await page.locator('details.dr-config').getAttribute('open')) === null);
    rec('drill: "Accuracy: —" at 0 decisions', /Accuracy: — · EV mất: —/.test(await page.locator('.dr-session').textContent()));
    const startBox = await page.getByRole('button', { name: 'Bắt đầu drill' }).boundingBox();
    rec('drill: "Bắt đầu drill" above the fold (desktop)', !!startBox && startBox.y + startBox.height <= page.viewportSize().height, JSON.stringify(startBox));
    rec('nav: active tab has aria-current="page"', (await page.locator('nav[aria-label="Mục chính"] button[aria-current="page"]').textContent()) === 'Trainer');
    // B-58: the "Bàn" select (random table by default without per-seat stacks; "Bàn của tôi" needs them).
    const srcSel = page.getByRole('combobox', { name: 'Bàn', exact: true });
    rec('drill: Bàn select defaults to Bàn ngẫu nhiên without per-seat stacks', (await srcSel.inputValue()) === 'random');
    await srcSel.selectOption('table');
    rec('drill: Bàn của tôi without stacks disables Bắt đầu drill and shows "Nhập stack từng ghế"',
      (await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled()) && (await page.getByRole('button', { name: 'Nhập stack từng ghế' }).count()) === 1);
    await srcSel.selectOption('random');
    rec('drill: back to Bàn ngẫu nhiên enables Bắt đầu drill', !(await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled()));
    await page.locator('.dr-config summary').click();
    await page.getByLabel('Số ghế').selectOption('6');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await page.waitForSelector('.dr-spot', { timeout: 60000 });
    rec('drill: table view shows 6 seats with stacks', (await page.locator('.dr-seat').count()) === 6 && /\dbb/.test(await page.locator('.dr-seat').first().textContent()));
    const prompt = await page.locator('.dr-prompt').textContent();
    rec('drill: Cấp 1 first prompt is an open shove (Shove hay fold?)', /Shove hay fold\?/.test(prompt), prompt);
    rec('drill: two hero cards', (await page.locator('.dr-spot .hand .card').count()) === 2);
    const session = async () => (await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    let fbText = await page.locator('.dr-feedback').textContent();
    rec('drill: F answers fold with a grade, EVs of both actions and the solver mix', /^(Best|Correct|Inaccuracy|Mistake|Blunder)/.test(fbText.trim()) && /EV fold/.test(fbText) && /Solver/.test(fbText), fbText.slice(0, 120));
    rec('drill: grade Best iff no EV lost', fbText.trim().startsWith('Best') === !/ — mất /.test(fbText), fbText.slice(0, 120));
    // The mini grid is in a lazy chunk (LazySlot): wait for it instead of reading it the moment the feedback appears.
    await page.waitForSelector('.dr-grid .cell.hl', { timeout: 10000 }).catch(() => {});
    rec('drill: mini grid with the hand highlighted', (await page.locator('.dr-grid .cell.hl').count()) === 1);
    rec('drill: session counts 1 decision', (await session()) === '1', await session());
    rec('drill: Tiếp focused after F', (await page.evaluate(() => document.activeElement?.textContent)) === 'Tiếp (Space)');
    rec('drill: Fold aria-pressed="true" after F', (await page.locator('.dr-spot button.dr-act-fold').getAttribute('aria-pressed')) === 'true');
    rec('drill: level progress line "Cấp 1 · 1/30"', /Cấp 1 · 1\/30/.test(await page.locator('.dr-session').textContent()));
    await page.keyboard.press('KeyF');
    rec('drill: second F after answer ignored', (await session()) === '1');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 60000 });
    rec('drill: Space deals the next (pre-solved) spot', (await page.locator('.dr-feedback').count()) === 0);
    const playBtn = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
    await page.keyboard.press(playBtn.startsWith('Shove') ? 'KeyS' : 'KeyC');
    await page.waitForSelector('.dr-feedback');
    fbText = await page.locator('.dr-feedback').textContent();
    rec(`drill: ${playBtn[0]} key answers ${playBtn.split(' ')[0].toLowerCase()}`, new RegExp(`bạn chọn ${playBtn.split(' ')[0].toLowerCase()}`).test(fbText) && (await session()) === '2', fbText.slice(0, 80));
    // T-4: session report opens (lazy chunk) and closes.
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.waitForSelector('.dr-report h3', { timeout: 10000 });
    const repText = await page.locator('.dr-report').textContent();
    rec('drill: Báo cáo phiên shows "Theo vị trí" and the worst mistakes (or none)', /Báo cáo phiên — /.test(repText) && /Theo vị trí/.test(repText)
      && (/lỗi nặng nhất/.test(repText) || /Không có lỗi nào từ Inaccuracy/.test(repText)), repText.slice(0, 160));
    await page.getByRole('button', { name: 'Đóng báo cáo' }).click();
    rec('drill: Đóng báo cáo closes the report', (await page.locator('.dr-report').count()) === 0);
    await page.waitForSelector('.dr-history');
    const hist = await page.locator('.dr-history').textContent();
    rec('drill: local history (signed out) lists the session', /trên máy này/.test(hist) && /Phiên gần đây/.test(hist), hist.slice(0, 120));
    // ICM stage: losses also in % of the prize pool.
    await page.locator('.dr-config summary').click();
    await page.getByLabel('Giai đoạn').selectOption('finalTable');
    await page.getByRole('button', { name: 'Áp dụng & chia lại' }).click();
    await page.waitForSelector('.dr-spot .dr-summary', { timeout: 60000 });
    await page.waitForFunction(() => /ICM/.test(document.querySelector('.dr-summary')?.textContent || ''), null, { timeout: 60000 });
    rec('drill: final table spot uses ICM', /Bàn cuối.*ICM/.test(await page.locator('.dr-summary').textContent()));
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    fbText = await page.locator('.dr-feedback').textContent();
    rec('drill: ICM EVs shown as % pool and buy-ins', /% pool = [\d.]+ buy-in/.test(fbText), fbText.slice(0, 160));
    await page.getByRole('button', { name: 'Preflop RFI (cash, cũ)' }).click();
  }

  // ---------------- Trainer: preflop RFI (old mode) ----------------
  const counter = async () => (await page.locator('p.small', { hasText: 'Phiên này' }).textContent()).trim();
  const fb = async () => (await page.locator('p.ok, p.error').count()) ? (await page.locator('p.ok, p.error').first().textContent()) : null;
  rec('trainer: initial counter 0/0', (await counter()).startsWith('Phiên này: 0/0'), await counter());
  await page.getByRole('button', { name: 'Raise (R)' }).click();
  let f = await fb();
  rec('trainer: Raise button gives feedback', !!f && /(Đúng|Sai) — \S+ ở (UTG|HJ|CO|BTN|SB): raise \d+% \/ fold \d+%/.test(f), f);
  rec('trainer: counter 1 after raise', (await counter()).startsWith('Phiên này: ') && /\/1 /.test(await counter() + ' '), await counter());
  rec('trainer: range grid shown with highlight', (await page.locator('.cell.hl').count()) === 1);
  rec('trainer: Raise disabled after answer', await page.getByRole('button', { name: 'Raise (R)' }).isDisabled());
  // pressing r again must not double count
  await page.keyboard.press('r');
  rec('trainer: second R after answer ignored', /\/1 /.test(await counter() + ' '), await counter());
  await page.getByRole('button', { name: 'Tiếp (Space)' }).click();
  rec('trainer: Next clears feedback', (await fb()) === null);
  await page.getByRole('button', { name: 'Fold (F)' }).click();
  rec('trainer: Fold button feedback + counter 2', !!(await fb()) && /\/2 /.test(await counter() + ' '), await counter());
  // Correctness logic check: compare feedback against displayed frequency
  {
    const t = await fb();
    const m = t.match(/raise (\d+)% \/ fold (\d+)%/);
    const foldPct = +m[2];
    const ok = t.includes('Đúng');
    rec('trainer: fold verdict consistent with freq (>=25% => correct)', ok === (foldPct >= 25), t);
  }
  // keyboard: Space -> next, lowercase r/f
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Space');
  rec('trainer: Space advances', (await fb()) === null);
  await page.keyboard.press('KeyR');
  rec('trainer: key r answers', !!(await fb()) && /\/3 /.test(await counter() + ' '), await counter());
  await page.keyboard.press('Space');
  await page.keyboard.press('KeyF');
  rec('trainer: key f answers', !!(await fb()) && /\/4 /.test(await counter() + ' '), await counter());
  await page.keyboard.press('Enter');
  rec('trainer: Enter advances', (await fb()) === null);
  // Uppercase R (Shift+R / CapsLock) — README advertises keys `R`/`F`
  await page.keyboard.press('Shift+KeyR');
  rec('trainer: uppercase R (Shift+R) answers', !!(await fb()), 'feedback=' + (await fb()) + ' counter=' + (await counter()));
  if (await fb()) await page.keyboard.press('Space');
  // Space with focus on "Tiếp" button should advance exactly once
  await page.getByRole('button', { name: 'Fold (F)' }).click();
  await page.getByRole('button', { name: 'Tiếp (Space)' }).focus();
  await page.keyboard.press('Space');
  rec('trainer: Space with Next button focused advances', (await fb()) === null);
  // After clicking a position checkbox, keys are ignored (target is <input>)
  await page.locator('label', { hasText: 'UTG' }).locator('input').click();
  await page.keyboard.press('KeyR');
  const afterCb = await fb();
  rec('trainer: R after toggling a position checkbox answers', !!afterCb, 'feedback=' + afterCb);
  // Focus is on the checkbox: Space would toggle it (intended), so move focus to body first.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  if (afterCb) await page.keyboard.press('Space');
  rec('trainer: Space after body click advances (checkbox not toggled)', (await fb()) === null && await page.locator('label', { hasText: 'UTG' }).locator('input').isChecked() === false, 'feedback=' + (await fb()));
  // Only SB enabled -> new spots are SB
  for (const p of ['HJ', 'CO', 'BTN']) await page.locator('label', { hasText: p }).locator('input').uncheck();
  let allSB = true;
  for (let i = 0; i < 8; i++) {
    await page.getByRole('button', { name: 'Fold (F)' }).click();
    await page.getByRole('button', { name: 'Tiếp (Space)' }).click();
    const h2 = await page.textContent('h2');
    if (!h2.includes('SB')) allSB = false;
  }
  rec('trainer: position filter (SB only) respected', allSB);
  // Uncheck all
  await page.locator('label', { hasText: 'SB' }).locator('input').uncheck();
  await page.getByRole('button', { name: 'Fold (F)' }).click();
  await page.getByRole('button', { name: 'Tiếp (Space)' }).click();
  rec('trainer: all positions unchecked still deals', !!(await page.textContent('h2')), await page.textContent('h2'));
  // Dealt cards should be two distinct
  const cards = await page.locator('.hand .card').allTextContents();
  rec('trainer: two distinct cards shown', cards.length === 2 && cards[0] !== cards[1], cards.join(' '));

  // ---------------- Ranges ----------------
  await tab(page, 'Ranges');
  const pctText = async () => (await page.locator('p.muted.small', { hasText: '% combos' }).textContent()).match(/([\d.]+)% combos/)[1];
  const pcts = {};
  for (const p of ['UTG', 'HJ', 'CO', 'BTN', 'SB']) {
    await page.getByRole('button', { name: `${p} RFI` }).click();
    pcts[p] = +(await pctText());
  }
  rec('ranges: presets switch & % changes', new Set(Object.values(pcts)).size >= 4, JSON.stringify(pcts));
  rec('ranges: UTG<HJ<CO<BTN', pcts.UTG < pcts.HJ && pcts.HJ < pcts.CO && pcts.CO < pcts.BTN, JSON.stringify(pcts));
  await page.getByRole('button', { name: 'UTG RFI' }).click();
  const cell72 = page.locator('.cell', { hasText: /^72o$/ });
  const w0 = await cell72.locator('.fill').evaluate((e) => e.style.width);
  await cell72.click();
  const w1 = await cell72.locator('.fill').evaluate((e) => e.style.width);
  rec('ranges: paint a cell (72o 0% -> 100%)', w0 === '0%' && w1 === '100%', `${w0} -> ${w1}`);
  // Brush 50% drag paint
  await page.getByRole('button', { name: '50%', exact: true }).click();
  const c1 = await page.locator('.cell', { hasText: /^32o$/ }).boundingBox();
  const c2 = await page.locator('.cell', { hasText: /^42o$/ }).boundingBox();
  await page.mouse.move(c1.x + c1.width / 2, c1.y + c1.height / 2);
  await page.mouse.down();
  await page.mouse.move(c2.x + c2.width / 2, c2.y + c2.height / 2, { steps: 5 });
  await page.mouse.up();
  const wd = await page.locator('.cell', { hasText: /^42o$/ }).locator('.fill').evaluate((e) => e.style.width);
  rec('ranges: drag paint with 50% brush', wd === '50%', wd);
  // Export -> Clear -> Import round trip
  const before = await pctText();
  await page.getByRole('button', { name: 'Export' }).click();
  const exported = await page.locator('textarea').inputValue();
  await page.getByRole('button', { name: 'Clear' }).click();
  rec('ranges: Clear -> 0%', +(await pctText()) === 0);
  await page.getByRole('button', { name: 'Import' }).click();
  const after = await pctText();
  rec('ranges: Export/Import round trip', before === after && exported.includes('72o'), `${before} vs ${after}; text="${exported.slice(0, 60)}..."`);
  await page.getByRole('button', { name: 'Export' }).click();
  rec('ranges: re-export identical', (await page.locator('textarea').inputValue()) === exported);
  for (const bad of ['AKx', 'ZZ', 'KAs', 'AA:abc', 'AA:1:1', 'AA:150%']) {
    await page.locator('textarea').fill(bad);
    await page.getByRole('button', { name: 'Import' }).click();
    const e = await page.locator('p.error').count() ? await page.locator('p.error').textContent() : '';
    rec(`ranges: invalid input "${bad}" shows error`, !!e, e);
  }
  // ';' is a valid separator since round-1 (P-3)
  await page.locator('textarea').fill('QQ+; AKs');
  await page.getByRole('button', { name: 'Import' }).click();
  rec('ranges: ";" separator accepted', (await page.locator('p.error').count()) === 0 && Math.abs(+(await pctText()) - (22 / 1326) * 100) < 0.05, await pctText());
  await page.locator('textarea').fill('AA:50%');
  await page.getByRole('button', { name: 'Import' }).click();
  rec('ranges: "AA:50%" accepted (=0.5)', (await page.locator('p.error').count()) === 0 && Math.abs(+(await pctText()) - (3 / 1326) * 100) < 0.05, await pctText());
  // Questionable-but-accepted inputs
  for (const odd of ['AA:2', 'AA:-1', 'AA:']) {
    await page.locator('textarea').fill(odd);
    await page.getByRole('button', { name: 'Import' }).click();
    const e = await page.locator('p.error').count() ? await page.locator('p.error').textContent() : '';
    rec(`ranges: out-of-range freq "${odd}" rejected`, !!e, e ? e : `accepted, shows ${await pctText()}% combos`);
  }
  // valid import clears error
  await page.locator('textarea').fill('QQ+, AKs');
  await page.getByRole('button', { name: 'Import' }).click();
  rec('ranges: valid import clears error & sets range', (await page.locator('p.error').count()) === 0 && Math.abs(+(await pctText()) - (22 / 1326) * 100) < 0.05, await pctText());

  // ---------------- Equity ----------------
  await tab(page, 'Equity');
  const runEq = async () => {
    await page.getByRole('button', { name: 'Tính equity' }).click();
    await page.waitForFunction(() => !document.querySelector('button.primary')?.disabled, null, { timeout: 120000 });
    await page.waitForTimeout(50);
    const eqs = await page.locator('.eq').allTextContents();
    const err = await page.locator('p.error').count() ? await page.locator('p.error').textContent() : '';
    return { eqs, err };
  };
  const inputsLoc = () => page.locator('.panel .row input.grow:not([placeholder])');
  let t0 = Date.now();
  let r = await runEq();
  const sum = (a) => a.filter(Boolean).reduce((s, x) => s + parseFloat(x), 0);
  rec('equity: default inputs', !r.err && r.eqs.filter(Boolean).length === 2 && Math.abs(sum(r.eqs) - 100) < 0.1, `${r.eqs.join(' / ')} (${Date.now() - t0}ms)`);
  // Board
  await inputsLoc().nth(0).fill('AsAh');
  await inputsLoc().nth(1).fill('KsKh');
  const boardInput = page.locator('input[placeholder="Ah7d2c"]');
  await boardInput.fill('Kd7c2d');
  r = await runEq();
  rec('equity: AA vs KK on K72 board (KK ~91%)', !r.err && parseFloat(r.eqs[1]) > 88 && parseFloat(r.eqs[1]) < 94, r.eqs.join(' / ') + r.err);
  await boardInput.fill('Kd7c2d3h4s');
  r = await runEq();
  rec('equity: full 5-card board (KK 100%)', !r.err && r.eqs[1] === '100.0%', r.eqs.join(' / ') + r.err);
  // 3+ players
  await boardInput.fill('');
  await page.getByRole('button', { name: '+ Người chơi' }).click();
  await inputsLoc().nth(2).fill('7c8c');
  await page.getByRole('button', { name: '+ Người chơi' }).click();
  await inputsLoc().nth(3).fill('22+');
  r = await runEq();
  rec('equity: 4 players (exact + range)', !r.err && r.eqs.filter(Boolean).length === 4 && Math.abs(sum(r.eqs) - 100) <= 0.05 * r.eqs.filter(Boolean).length + 1e-9, r.eqs.join(' / ') + r.err);
  // 6 players: + button disappears
  await page.getByRole('button', { name: '+ Người chơi' }).click();
  await page.getByRole('button', { name: '+ Người chơi' }).click();
  rec('equity: max 6 players (+ hidden)', (await page.getByRole('button', { name: '+ Người chơi' }).count()) === 0);
  // leave P5 empty, fill P6 -> check alignment of displayed equities
  await inputsLoc().nth(4).fill('');
  await inputsLoc().nth(5).fill('QdQc');
  r = await runEq();
  rec('equity: empty middle player does not misalign results', !r.err && r.eqs[4] === '' && r.eqs[5] !== '', `P1..P6 = [${r.eqs.join(', ')}]`);
  // remove extra players via ×
  while ((await page.locator('button.link.danger').count()) > 0) await page.locator('button.link.danger').last().click();
  rec('equity: remove players down to 2', (await inputsLoc().count()) === 2, 'inputs left: ' + (await inputsLoc().count()) + ', rows: ' + (await page.locator('.panel .row').count()));
  // stale results after removing a player: run 3-way, remove P2, check P3's number moved to row 2 without recompute
  await inputsLoc().nth(0).fill('AsAh');
  await inputsLoc().nth(1).fill('KsKh');
  await page.getByRole('button', { name: '+ Người chơi' }).click();
  await inputsLoc().nth(2).fill('2c7d');
  r = await runEq();
  const before3 = r.eqs.slice();
  await page.locator('button.link.danger').nth(1).click();
  const after3 = await page.locator('.eq').allTextContents();
  rec('equity: removing a player clears/updates stale results', !(after3[1] && after3[1] === before3[1]), `before [${before3.join(', ')}] -> after removing P2 (KsKh) row2 (now 2c7d) shows "${after3[1]}"`);
  // invalid cards
  await inputsLoc().nth(0).fill('AsXx');
  await inputsLoc().nth(1).fill('KsKh');
  r = await runEq();
  rec('equity: invalid card "AsXx" -> error', !!r.err, r.err);
  await inputsLoc().nth(0).fill('AsAh');
  await boardInput.fill('Zz7c2d');
  r = await runEq();
  rec('equity: invalid board -> error', !!r.err, r.err);
  await boardInput.fill('Kd7c2d3h4s5s');
  r = await runEq();
  rec('equity: 6-card board -> error', !!r.err, r.err);
  // conflicting cards
  await boardInput.fill('');
  await inputsLoc().nth(0).fill('AsAh');
  await inputsLoc().nth(1).fill('AsKh');
  t0 = Date.now();
  r = await runEq();
  const dtConf = Date.now() - t0;
  rec('equity: same card in two hands -> error', !!r.err, `${r.err || 'no error, ' + r.eqs.join(' / ')} (${dtConf}ms)`);
  rec('equity: conflict detected quickly (<2s)', dtConf < 2000, `${dtConf}ms`);
  await inputsLoc().nth(1).fill('KsKh');
  await boardInput.fill('As7c2d');
  t0 = Date.now();
  r = await runEq();
  rec('equity: hole card duplicated on board -> error', !!r.err, `${r.err || 'no error, ' + r.eqs.join(' / ')} (${Date.now() - t0}ms)`);
  await boardInput.fill('As7cAs');
  r = await runEq();
  rec('equity: duplicate card within board -> error', !!r.err, r.err);
  // Error then success clears error
  await boardInput.fill('');
  r = await runEq();
  rec('equity: recovers after error', !r.err && r.eqs.filter(Boolean).length === 2, r.eqs.join(' / '));
  // Range that is fully blocked by board
  await inputsLoc().nth(0).fill('AA');
  await inputsLoc().nth(1).fill('KsKh');
  await boardInput.fill('AsAhAd');
  t0 = Date.now();
  r = await runEq();
  rec('equity: range fully blocked (AA on AAA board) -> error', !!r.err, `${r.err} (${Date.now() - t0}ms)`);

  // ---------------- Push/fold multiway (default settings: GG 8-max, BB ante, PKO) ----------------
  await tab(page, 'Push/Fold 8–9 người');
  const solveMulti = async () => {
    const t = Date.now();
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /Solve|Đang/.test(x.textContent)); return b && b.textContent === 'Solve'; }, null, { timeout: 120000 });
    await page.waitForSelector('.pf-summary');
    const rows = await page.locator('.pf-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
    return { rows, summary: await page.locator('.pf-summary').textContent(), ms: Date.now() - t };
  };
  const pctOf = (x) => parseFloat(x);
  const pkoBox = page.getByLabel('Tính bounty PKO');
  // B-61: PKO needs per-seat stacks (who covers whom): with uniform stacks "Tính bounty" is disabled and unchecked.
  await pkoBox.waitFor();
  rec('pushfold multi: Tính bounty disabled with uniform stacks, title "PKO cần stack từng ghế"', (await pkoBox.isDisabled()) && !(await pkoBox.isChecked())
    && /PKO cần stack từng ghế/.test(await page.locator('label', { has: pkoBox }).getAttribute('title')));
  let mw = await solveMulti();
  rec('pushfold multi: 8 positions (8-max default)', mw.rows.length === 8 && mw.rows[0][0] === 'UTG' && mw.rows[7][0] === 'BB', mw.rows.map((r) => r[0]).join(' '));
  const shoves = mw.rows.slice(0, 7).map((r) => pctOf(r[3]));
  rec('pushfold multi: later positions shove wider (UTG < CO < BTN < SB)', shoves[0] < shoves[4] && shoves[4] < shoves[5] && shoves[5] < shoves[6], shoves.join(' / '));
  const bbCalls = mw.rows.slice(0, 7).map((r) => pctOf(r[5]));
  rec('pushfold multi: BB calls wider vs SB than vs UTG', bbCalls[6] > bbCalls[0], bbCalls.join(' / '));
  rec('pushfold multi: exploitability + iterations reported', /Exploitability: [\d.]+ bb\/ván/.test(mw.summary) && /đã đạt/.test(mw.summary), `${mw.summary.slice(0, 160)} (${mw.ms}ms)`);
  rec('pushfold multi: shove + call grids shown', (await page.locator('.pf-results .grid').count()) === 2 && /UTG shove/.test(await page.locator('h3.pf-shove').textContent()));
  await page.getByRole('group', { name: 'Vị trí shove' }).getByRole('button', { name: 'SB', exact: true }).click();
  rec('pushfold multi: choose SB opener -> BB call grid', /SB shove/.test(await page.locator('h3.pf-shove').textContent()) && /BB/.test(await page.getByLabel('Người call').inputValue().then(() => page.locator('h3.pf-call').textContent())));
  // B-61: the PKO widening check moved to tests/b61-pko.test.ts (uniform PKO no longer exists).
  await page.getByLabel('Mô hình EV').selectOption('icm');
  rec('pushfold multi: stale result flagged after a settings change', (await page.locator('.pf-results .warn', { hasText: 'Thiết lập đã thay đổi' }).count()) === 1);
  const mwIcm = await solveMulti();
  const icmCalls = mwIcm.rows.slice(0, 7).map((r) => pctOf(r[5]));
  rec('pushfold multi: ICM solves (mid stage) with bb-equivalent exploitability', /ICM/.test(mwIcm.summary) && /bb tương đương/.test(mwIcm.summary), `${icmCalls.join(' / ')}; ${mwIcm.ms}ms`);
  await page.getByLabel('Mô hình EV').selectOption('chipEV');

  // ---------------- Solver (heads-up) ----------------
  await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
  const setStack = async (v) => {
    await page.locator('input[type=range]').evaluate((el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, v);
  };
  const solveAt = async (v) => {
    await setStack(v);
    const label = await page.locator('label', { hasText: 'Effective stack' }).textContent();
    const t = Date.now();
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /Solve|Đang/.test(x.textContent)); return b && b.textContent === 'Solve'; }, null, { timeout: 300000 });
    const h3 = await page.locator('h3').allTextContents();
    const push = parseFloat(h3[0].match(/— ([\d.]+)%/)[1]);
    const call = parseFloat(h3[1].match(/— ([\d.]+)%/)[1]);
    const ev = await page.locator('p.muted.small', { hasText: 'EV của SB' }).textContent();
    return { label, push, call, h3, ev, ms: Date.now() - t };
  };
  const s10 = await solveAt(10);
  rec('solver: 10bb solves', s10.h3[0].includes('(10bb)'), `${s10.label}; push ${s10.push}% call ${s10.call}%; ${s10.ev}; ${s10.ms}ms (incl. matrix build)`);
  rec('solver: no warning at 10bb', (await page.locator('p.error', { hasText: 'Cảnh báo' }).count()) === 0);
  const s2 = await solveAt(2);
  rec('solver: 2bb solves', s2.h3[0].includes('(2bb)'), `push ${s2.push}% call ${s2.call}%; ${s2.ev}; ${s2.ms}ms`);
  // Slider max is 20bb since round-1 (P-6)
  const s25 = await solveAt(20);
  rec('solver: >15bb shows warning', (await page.locator('p.error', { hasText: 'Cảnh báo' }).count()) === 1);
  rec('solver: 20bb solves', s25.h3[0].includes('(20bb)'), `push ${s25.push}% call ${s25.call}%; ${s25.ev}; ${s25.ms}ms`);
  rec('solver: push widens as stack shrinks (20<10<2)', s25.push < s10.push && s10.push < s2.push, `${s25.push} < ${s10.push} < ${s2.push}`);
  rec('solver: call widens as stack shrinks (20<10<2)', s25.call < s10.call && s10.call < s2.call, `${s25.call} < ${s10.call} < ${s2.call}`);
  // AA shoved at 25bb
  const aaW = await page.locator('.grid').first().locator('.cell', { hasText: /^AA$/ }).locator('.fill').evaluate((e) => e.style.width);
  rec('solver: AA always shoved at 20bb', aaW === '100%', aaW);
  const s1 = await solveAt(1);
  rec('solver: 1bb (min) solves', s1.h3[0].includes('(1bb)'), `push ${s1.push}% call ${s1.call}%; ${s1.ev}`);
  const s30 = await solveAt(30);
  rec('solver: 30bb input clamped to 20bb max', s30.h3[0].includes('(20bb)') && /20/.test(s30.label), `push ${s30.push}% call ${s30.call}%; ${s30.ev}`);

  // ---------------- Push/fold Nash chart (B-4) ----------------
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  const ncCell = (label) => page.locator('.nc-grid .nc-cell', { has: page.locator('.nc-hand', { hasText: new RegExp(`^${label}$`) }) });
  const ncVal = async (label) => (await ncCell(label).locator('.nc-val').textContent()).trim();
  await page.waitForSelector('.nc-grid', { timeout: 30000 });
  rec('nash chart: defaults from settings (8-max, BB ante 1bb), shipped chart loads',
    (await page.getByLabel('Số người ở bàn').inputValue()) === '8' && (await page.getByLabel('Ante').inputValue()) === 'bb:1'
      && (await page.locator('.nc-grid .nc-cell').count()) === 169, await page.locator('h3.nc-title').textContent());
  rec('nash chart: UTG shove chart, AA = 20+, 72o short only', (await ncVal('AA')) === '20+' && parseFloat(await ncVal('72o')) < 5, `AA ${await ncVal('AA')}, 72o ${await ncVal('72o')}`);
  rec('nash chart: legend with colour scale', (await page.locator('.nc-legend .nc-swatch').count()) >= 7);
  const utg22 = parseFloat(await ncVal('22'));
  await page.getByRole('group', { name: 'Vị trí shove' }).getByRole('button', { name: 'BTN', exact: true }).click();
  rec('nash chart: BTN shoves 22 deeper than UTG', (await ncVal('22')) === '20+' || parseFloat(await ncVal('22')) > utg22, `UTG ${utg22}, BTN ${await ncVal('22')}`);
  await ncCell('A2o').hover();
  rec('nash chart: hover shows the hand value', /^A2o: BTN shove/.test(await page.locator('.nc-info').textContent()), await page.locator('.nc-info').textContent());
  await page.getByLabel('Call vs shove').check();
  await page.getByRole('button', { name: 'Call vs SB', exact: true }).click();
  rec('nash chart: BB call vs SB chart', /BB call khi SB all-in/.test(await page.locator('h3.nc-title').textContent()) && (await ncVal('AA')) === '20+', await page.locator('h3.nc-title').textContent());
  await page.getByRole('button', { name: 'Call vs BTN', exact: true }).click();
  await page.getByLabel('Người call').selectOption({ label: 'SB' });
  rec('nash chart: SB call vs BTN chart (any caller)', /^SB call khi BTN all-in/.test(await page.locator('h3.nc-title').textContent()) && (await ncVal('AA')) === '20+', await page.locator('h3.nc-title').textContent());
  await page.getByLabel('Người call').selectOption({ label: 'BB' });
  await page.getByLabel('Số người ở bàn').selectOption('6');
  await page.waitForSelector('.nc-grid', { timeout: 30000 });
  rec('nash chart: 6-max is shipped (no compute button)', (await page.getByRole('button', { name: /Tính chart/ }).count()) === 0 && /6-max/.test(await page.locator('h3.nc-title').textContent()));
  // A non-standard ante (BB ante 0.5bb in the settings) is computed on demand in the chart worker pool.
  await page.locator('button.settings-btn').click();
  {
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Mức ante (bb)' }).locator('input').fill('0.5');
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  }
  const computeBtn = page.getByRole('button', { name: /Tính chart/ });
  rec('nash chart: custom ante (BB 0.5bb) is computed on demand', (await page.getByLabel('Ante').inputValue()) === 'bb:0.5' && (await computeBtn.count()) === 1 && (await page.locator('.nc-grid').count()) === 0);
  await computeBtn.click();
  await page.getByRole('status').filter({ hasText: /Stack \d+\/39/ }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
  rec('nash chart: on-demand computation can be cancelled', (await page.getByRole('button', { name: /Tính chart/ }).isEnabled()) && (await page.locator('.nc-grid').count()) === 0);
  {
    const t = Date.now();
    await computeBtn.click();
    await page.waitForSelector('.nc-grid', { timeout: 120000 });
    rec('nash chart: 6-max BB ante 0.5bb computed in the chart workers, AA = 20+', (await ncVal('AA')) === '20+' && /6-max, BB ante 0.5bb/.test(await page.locator('h3.nc-title').textContent()), `${Date.now() - t}ms`);
  }
  await page.locator('button.settings-btn').click();
  {
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Mức ante (bb)' }).locator('input').fill('1');
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  }
  await page.getByLabel('Số người ở bàn').selectOption('8');
  await page.getByLabel('Shove khi được fold tới').check();
  await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)' }).click();

  // ---------------- Study (B-5) ----------------
  await tab(page, 'Study');
  const stIdle = () => page.waitForFunction(() => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn'), null, { timeout: 120000 });
  await page.waitForSelector('.st-grid', { timeout: 60000 });
  await stIdle();
  const stTitle = async () => (await page.locator('h3.st-title').textContent()).trim();
  const stCell = (l) => page.locator('.st-grid').first().locator('.st-cell', { has: page.locator('.st-hand', { hasText: new RegExp(`^${l}$`) }) });
  rec('study: default spot solves (hero from settings, open shove 10bb chipEV, 169 cells)',
    /shove khi được fold tới — 10bb — chipEV/.test(await stTitle()) && (await page.locator('.st-grid').first().locator('.st-cell').count()) === 169, await stTitle());
  rec('study: range summary (% hands, combos, mixed)', /\d+\.\d% tay shove \([\d.]+\/1326 combo\).*hỗn hợp/.test(await page.locator('.st-summary').first().textContent()), await page.locator('.st-summary').first().textContent());
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
  await stIdle();
  await stCell('AA').hover();
  {
    const d = await page.locator('.st-detail').textContent();
    rec('study: hover shows frequency, EV of each action, EV diff, equity when called', /AA \(6 combo\)/.test(d) && /100%/.test(d) && /\+[\d.]+bb/.test(d) && /Equity khi bị call/.test(d) && /P\(bị call\)/.test(d), d.slice(0, 160));
  }
  await page.getByRole('group', { name: 'Lọc tay bài' }).getByRole('button', { name: 'Đôi (pairs)' }).click();
  rec('study: pairs filter dims the 156 non-pairs', (await page.locator('.st-grid').first().locator('.st-cell.st-dim').count()) === 156);
  {
    // B-5 fix P-5: only hands within the borderline threshold; none → an explicit "no borderline hand" message.
    const bl = await page.locator('.st-borderline tbody tr td:first-child').allTextContents();
    const none = await page.locator('.st-borderline').getByText(/Không có tay nào sát ngưỡng/).count();
    rec('study: borderline hands panel (filtered to pairs)', (await page.locator('.st-borderline').count()) === 1 && (bl.length > 0 ? bl.every((x) => /^([2-9TJQKA])\1$/.test(x.trim())) : none === 1), bl.join(' ') || 'none within threshold');
  }
  await page.getByRole('group', { name: 'Lọc tay bài' }).getByRole('button', { name: 'Tất cả' }).click();
  await page.getByRole('radio', { name: /Facing shove/ }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await page.getByLabel('Người shove').selectOption({ label: 'SB' });
  await stIdle();
  rec('study: facing shove node (BB call vs SB)', /^BB call vs SB shove/.test(await stTitle()), await stTitle());
  await stCell('A2o').hover();
  rec('study: call node detail shows equity vs the shover range', /Equity vs range SB/.test(await page.locator('.st-detail').textContent()));
  await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
  await page.waitForSelector('.st-diff', { timeout: 120000 });
  await stIdle();
  {
    const sub = await page.locator('h3.st-sub').allTextContents();
    rec('study: chipEV ↔ ICM side by side + diff grid', sub.length === 3 && /chipEV/.test(sub[0]) && /ICM/.test(sub[1]) && (await page.locator('.st-diff .st-cell').count()) === 169, sub.join(' | '));
    const ex = await page.locator('.st-explain').textContent();
    rec('study: bubble factor / risk premium + explanation', /BB vs SB\s*[\d.]+\s*\+[\d.]+%/.test(ex) && /Bubble factor =/.test(ex), ex.slice(0, 120));
    await stCell('A2o').hover();
    const det = await page.locator('.st-detail').textContent();
    rec('study: ICM EVs in % prize pool and buy-ins', /% pool = [\d.]+ buy-in/.test(det), det.slice(0, 200));
  }
  // B-5 fix R-6: the bounty comparison needs per-seat stacks (uniform stacks: everyone covers everyone).
  rec('study: bounty comparison disabled with uniform stacks (explained)', (await page.getByRole('button', { name: 'So sánh có ↔ không bounty' }).isDisabled())
    && (await page.locator('.study-spot').getByText(/cần stack từng ghế/).count()) === 1);
  // "Nhập stack từng ghế" link: opens the settings on the per-seat stacks field; after saving, per-seat stacks are selected.
  await page.getByRole('button', { name: 'Nhập stack từng ghế' }).click();
  {
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    const input = d.locator('label.field', { hasText: 'Stack từng ghế' }).locator('input, textarea').first();
    await input.waitFor();
    await page.waitForTimeout(200);
    rec('study: "Nhập stack từng ghế" opens settings focused on the per-seat stacks field', await input.evaluate((el) => el === document.activeElement));
    await input.fill('12, 30, 8, 15, 20, 10, 25, 18');
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  }
  await page.waitForTimeout(200);
  rec('study: per-seat stacks selected after saving them from the link', await page.getByRole('radio', { name: /Stack từng ghế/ }).isChecked());
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  await page.getByRole('button', { name: 'So sánh có ↔ không bounty' }).click();
  await page.waitForSelector('.st-diff', { timeout: 120000 });
  await stIdle();
  rec('study: PKO event: with ↔ without bounty comparison (per-seat stacks)', /chipEV \+ bounty/.test((await page.locator('h3.st-sub').allTextContents()).join()) && /Ảnh hưởng của bounty/.test(await page.locator('.st-explain').textContent()));
  // B-61: Push/Fold with the per-seat stacks just saved: "Tính bounty" enabled and the bounty / stack ratio line (no solve).
  await tab(page, 'Push/Fold 8–9 người');
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  rec('pushfold multi: per-seat stacks → Tính bounty enabled', !(await pkoBox.isDisabled()) && (await pkoBox.isChecked()));
  {
    const t = (await page.locator('.pf-bounty').textContent()) ?? '';
    rec('pushfold multi: bounty / stack ratio line with per-seat stacks', /Bounty TB ≈ [\d.]+ ?bb .*≈ [\d.]+× stack/.test(t), t);
  }
  await page.getByRole('radio', { name: /Mọi người cùng stack/ }).check();
  await tab(page, 'Study');
  await page.waitForSelector('.study-spot');
  await page.locator('button.settings-btn').click();
  {
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Stack từng ghế' }).locator('input, textarea').first().fill('');
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  }
  rec('study: per-seat stacks removed → "Mọi người cùng stack" checked again (T-1)', await page.getByRole('radio', { name: /Mọi người cùng stack/ }).isChecked());
  await page.getByRole('button', { name: 'Một lời giải' }).click();
  await page.getByRole('radio', { name: /Open shove/ }).check();

  // ---------------- Study: Preflop 15–60bb (B-42) ----------------
  await page.getByRole('button', { name: 'Preflop 15–60bb (xấp xỉ)' }).click();
  {
    const pfIdle = () => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results') && !document.querySelector('.pfs-results .warn'), null, { timeout: 120000 });
    // B-43: the default spot (8-max BB ante open 2bb 25bb) is on the shipped grid: no solve.
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 10000 });
    await pfIdle();
    const pfSource = async () => (await page.locator('.pfs-results .pf-source').textContent()).trim();
    rec('preflop: default spot from the shipped grid (badge "Dữ liệu tính sẵn", footer after rounding)', (await pfSource()) === 'Dữ liệu tính sẵn'
      && /^Dữ liệu tính sẵn · exploitability 0\.00\d\d bb \/ khi fold tới BTN \(sau làm tròn\) · giải trước \d+ vòng lặp$/.test((await page.locator('.pf-footer').textContent()).trim()),
      `${await pfSource()} | ${await page.locator('.pf-footer').textContent()}`);
    rec('preflop: stack slider snaps to the 7 grid stacks', (await page.locator('#pfs-stack').getAttribute('max')) === '6'
      && (await page.locator('#pfs-stack').getAttribute('aria-valuetext')) === '25 bb');
    const pfTitle = async () => (await page.locator('h3.pf-title').textContent()).trim();
    const legend = async () => page.locator('.pf-legend').textContent();
    rec('preflop: default RFI spot 25bb chipEV, 169 cells, "xấp xỉ" badge', /open \(RFI\) — 25bb — chipEV/.test(await pfTitle())
      && (await page.locator('.pf-grid .pf-cell').count()) === 169 && /xấp xỉ/.test(await page.locator('.pfs-results .pf-approx').textContent()), await pfTitle());
    const sum = await page.locator('.pf-summary').textContent();
    rec('preflop: RFI range summary (Raise % and combos)', /Raise [\d.]+% \([\d.]+\/1326 combo\)/.test(sum), sum);
    await page.getByRole('radio', { name: 'Gặp open raise' }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
    await page.getByLabel('Người open').selectOption({ label: 'BTN' });
    await pfIdle();
    const lg = await legend();
    rec('preflop: BB vs BTN open 2bb, legend Call / 3-bet / All-in', /^BB vs BTN open 2bb — 25bb/.test(await pfTitle()) && /Call/.test(lg) && /3-bet/.test(lg) && /All-in/.test(lg), `${await pfTitle()} | ${lg}`);
    await page.locator('.pf-grid .pf-cell', { has: page.locator('.pf-hand', { hasText: /^AA$/ }) }).hover();
    const det = await page.locator('.pf-detail').textContent();
    const rows = await page.locator('.pf-detail tbody tr').allTextContents();
    rec('preflop: hover AA → frequency and EV vs fold per action, equity vs the open range',
      rows.length >= 3 && rows.every((r) => /%/.test(r) && /[+−-][\d.]+bb/.test(r)) && /Equity vs range open/.test(det), det.slice(0, 160));
    await page.evaluate(() => {
      window.__pfSolving = false;
      window.__pfObs = new MutationObserver(() => { if (/Đang giải/.test(document.querySelector('.pf-status')?.textContent || '')) window.__pfSolving = true; });
      window.__pfObs.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '15', exact: true }).click();
    await page.waitForFunction(() => /15bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    await pfIdle();
    const solving15 = await page.evaluate(() => { window.__pfObs.disconnect(); return window.__pfSolving; });
    rec('preflop: "15" → 15bb chart without a "Đang giải" status, badge still "Dữ liệu tính sẵn"', !solving15 && (await pfSource()) === 'Dữ liệu tính sẵn', await pfSource());
    rec('preflop: 15bb → no 3-bet in the legend, no push/fold link facing a raise', !/3-bet/.test(await legend())
      && (await page.getByRole('button', { name: 'Mở Study push/fold 15bb' }).count()) === 0, await legend());
    await page.getByRole('radio', { name: 'Gặp open all-in' }).check();
    await pfIdle();
    rec('preflop: 15bb facing all-in → "Mở Study push/fold 15bb" offered', (await page.getByRole('button', { name: 'Mở Study push/fold 15bb' }).count()) === 1);
    // B-43: a stack off the grid is solved on demand.
    await page.getByLabel('Stack khác (bb)').fill('27');
    await page.getByRole('button', { name: 'Giải 27bb' }).click();
    await page.waitForFunction(() => /27bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    await pfIdle();
    rec('preflop: "Stack khác" 27 + "Giải 27bb" → 27bb solved on demand, badge "Giải trực tiếp"', /— 27bb — chipEV/.test(await pfTitle()) && (await pfSource()) === 'Giải trực tiếp'
      && /27 bb \(giải trực tiếp\)/.test(await page.locator('label[for=pfs-stack]').textContent()), `${await pfTitle()} | ${await pfSource()}`);
  }
  // B-43 / AC 17: on a deployment (not the local preview), a grid file is served compressed with the immutable cache header.
  if (!/localhost|127\.0\.0\.1/.test(BASE)) {
    const id = require('fs').readFileSync(require('path').join(__dirname, '../../src/lib/preflopGridId.ts'), 'utf8').match(/PREFLOP_GRID_ID = '([0-9a-f]+)'/)[1];
    const resp = await page.request.get(new URL(`preflop/${id}/pf-bb1-ring-o2-s25.json`, BASE).href, { headers: { 'Accept-Encoding': 'br, gzip' } });
    const h = resp.headers();
    rec('deploy: preflop grid file 200, br/gzip, Cache-Control immutable', resp.status() === 200 && /^(br|gzip)$/.test(h['content-encoding'] || '')
      && /max-age=31536000/.test(h['cache-control'] || '') && /immutable/.test(h['cache-control'] || ''), `${resp.status()} ${h['content-encoding']} ${h['cache-control']}`);
  }
  await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
  await page.waitForSelector('.st-grid', { timeout: 60000 });

  // ---------------- ICM ----------------
  await tab(page, 'ICM');
  await page.waitForSelector('.bf-matrix', { timeout: 30000 });
  const icmRows = page.locator('.icm-table tbody tr:not(.muted)');
  const seats = await icmRows.count();
  rec('icm: prefilled from settings (8-max default)', seats === 8 && (await page.getByLabel('Số người còn lại').inputValue()) !== '', `${seats} seats`);
  const evPct = async () => (await page.locator('.icm-table td.eqc').allTextContents()).map((x) => parseFloat(x));
  const waitIcm = async () => {
    await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 30000 });
    await page.waitForTimeout(50);
  };
  await page.getByLabel('Số người còn lại').fill('3');
  await page.getByLabel('Xoá ghế 8').click();
  for (let i = 7; i > 3; i--) await page.getByLabel(`Xoá ghế ${i}`).click();
  await page.getByLabel('Stack ghế 1').fill('50');
  await page.getByLabel('Stack ghế 2').fill('30');
  await page.getByLabel('Stack ghế 3').fill('20');
  await waitIcm();
  let ev = await evPct();
  rec('icm: 3 seats, $EV ordered by stack', ev.length === 3 && ev[0] > ev[1] && ev[1] > ev[2], ev.join(' / '));
  const bfText = await page.locator('.bf-matrix tbody tr').nth(2).locator('td').first().textContent();
  const bfLeader = await page.locator('.bf-matrix tbody tr').nth(0).locator('td').nth(2).textContent();
  rec('icm: short stack bubble factor vs leader > leader vs short', parseFloat(bfText) > parseFloat(bfLeader) && parseFloat(bfLeader) >= 1, `BF(3 vs 1)=${bfText}, BF(1 vs 3)=${bfLeader}`);
  await page.getByLabel('Stack ghế 2').fill('0');
  await waitIcm();
  rec('icm: invalid stack shows error, no results', (await page.locator('.panel .error').count()) > 0 && (await page.locator('.bf-matrix').count()) === 0);
  await page.getByLabel('Stack ghế 2').fill('30');
  await page.getByLabel('Đơn vị stack').selectOption('chips');
  await waitIcm();
  const chipStack = await page.getByLabel('Stack ghế 1').inputValue();
  const ev2 = await evPct();
  rec('icm: bb -> chips keeps $EV (scale invariant)', chipStack === '50000' && ev2.join() === ev.join(), `${chipStack}; ${ev2.join(' / ')}`);
  await page.getByRole('button', { name: 'Lấy lại từ thiết lập giải' }).click();
  await waitIcm();
  rec('icm: reset to settings restores the table', (await icmRows.count()) === 8 && (await page.locator('.bf-matrix').count()) === 1);

  // Tab switching back and forth keeps app alive
  for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold 8–9 người', 'ICM', 'Trainer']) await tab(page, t);
  rec('tabs: switching all tabs no crash', (await page.locator('h2').count()) === 1);

  rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  require('fs').writeFileSync(__dirname + '/smoke-results.json', JSON.stringify({ results, errors }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
