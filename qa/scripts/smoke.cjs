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

/** Opens a view by its place in the navigation (UX-3): the section, then the view when the section has several. */
const PLACES = {
  Plan: ['Hôm nay'], Trainer: ['Luyện tập', 'Push/fold ≤ 20bb'], Preflop: ['Luyện tập', 'Preflop 15–60bb'],
  Overcall: ['Luyện tập', 'Gặp shove và call'],
  Bot: ['Chơi', 'Đấu bot'], Mini: ['Chơi', 'Giải tay đôi'], Run: ['Chơi', 'Chơi cả giải'],
  Study: ['Tra cứu', 'Lời giải'], Postflop: ['Tra cứu', 'Sau flop'], 'Push/Fold': ['Tra cứu', 'Bảng push/fold'], Ranges: ['Tra cứu', 'Range'], Equity: ['Tra cứu', 'Equity'], ICM: ['Tra cứu', 'ICM'], Hands: ['Soi hand'],
};
async function tab(page, name) {
  const [section, view] = PLACES[name];
  await page.locator('.main-nav button', { hasText: section }).click();
  if (view) await page.locator('.section-nav').getByRole('button', { name: view, exact: true }).click();
}

/** The settings of a running drill fold into one line (Setup.tsx): opens them. */
async function openSetup(page) {
  const b = page.getByRole('button', { name: 'Đổi cài đặt', exact: true });
  if (await b.count()) await b.click();
}

/** Opens "Cách tính" of a solution view. */
const more = async (p) => { await p.locator('.lk-more').waitFor(); const c = p.locator('.lk-more:not([open]) > summary'); if (await c.count()) await c.click(); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // DRILL-2 (B-25): count the Workers the page constructs (a cooperative cancel must not start a new one). CFR cannot be
  // interrupted, so on a slow machine a cancelled solve may answer later than CANCEL_GRACE_MS (3 s, workerClient.ts): the
  // worker is then replaced by design. Such a replacement (terminated ≥ 2.9 s after an unanswered cancel) is not counted.
  await page.addInitScript(() => {
    const W = window.Worker;
    window.__workers = 0;
    window.Worker = class extends W {
      constructor(...a) {
        super(...a);
        window.__workers++;
        this.cancels = new Map(); // unanswered cancels: request id → time
        this.addEventListener('message', ({ data }) => { if (!data.progress && !data.started) this.cancels.delete(data.id); });
      }
      postMessage(m, ...rest) {
        if (m?.kind === 'cancel') this.cancels.set(m.target, performance.now());
        super.postMessage(m, ...rest);
      }
      terminate() {
        if ([...this.cancels.values()].some((t) => performance.now() - t >= 2900)) window.__workers--;
        super.terminate();
      }
    };
  });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  // UX-3b: nothing saved = a freezeout. The checks below are about a PKO, so it is chosen here, as a player would.
  {
    const btn = page.locator('button.settings-btn'), first = await btn.getAttribute('aria-label');
    await btn.click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').selectOption('pko');
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
    const second = await btn.getAttribute('aria-label');
    rec('settings: a new visitor starts on a freezeout; PKO can be chosen and saved', /Freezeout/.test(first) && /PKO/.test(second), `${first} → ${second}`);
  }
  // B-79 R-1: a tab whose chunk has arrived shows at once (React 19 would hold a Suspense fallback for 300 ms). In-page
  // times of the first open of each lazy tab, on a page of its own; the fastest counts, so a slow machine does not matter.
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(BASE);
    await p.waitForSelector('nav button');
    const ms = [];
    await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
    for (const name of ['Range', 'Bảng push/fold', 'ICM', 'Equity', 'Soi hand']) {
      ms.push(await p.evaluate((n) => new Promise((res) => {
        const t0 = performance.now();
        const main = document.querySelector('main');
        const done = () => { if (![...main.querySelectorAll(':scope > p.muted')].some((e) => e.textContent === 'Đang tải…')) { o.disconnect(); res(Math.round(performance.now() - t0)); } };
        const o = new MutationObserver(done);
        o.observe(main, { childList: true, subtree: true });
        [...document.querySelectorAll('.section-nav button, .main-nav button')].find((b) => b.textContent === n).click();
      }), name));
    }
    rec('first open of a lazy tab is not held back (fastest < 250 ms)', Math.min(...ms) < 250, `${ms.join(', ')} ms`);
    await ctx.close();
  }
  const headerText = await page.textContent('header');
  rec('app loads, auth area (local mode or sign-in)', /Lưu trên máy này|Đăng nhập|Đăng xuất/.test(headerText), headerText.slice(0, 80));
  // B-70: one-row header on desktop; on a phone a compact header with the sections in a bar at the bottom (UX-3).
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

  // ---------------- Navigation (UX-3) ----------------
  {
    // RD-3: a new visitor gets a hand at once; five chosen hands, then the way on.
    await page.locator('.wl .dr-actions').waitFor();
    const onScreen = await page.locator('.wl .dr-play').evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight);
    rec('welcome: the first visit deals a hand, buttons on the first screen', onScreen && (await page.locator('.wl .card').count()) === 2);
    const grades = [];
    for (let i = 0; i < 5; i++) {
      await page.locator(i % 2 ? '.wl .dr-act-fold' : '.wl .dr-play').click();
      grades.push(await page.locator('.wl .dr-verdict').textContent());
      if (i === 1) {
        await page.reload();
        await page.locator('.wl .dr-verdict').waitFor();
      }
      await page.locator('.wl .dr-next .primary').click();
    }
    rec('welcome: every answer is graded, a reload keeps the place, five hands and a result', grades.length === 5 && grades.every(Boolean) && /^1\/5/.test(await page.locator('.wl h2').textContent()), grades[0]);
    await page.getByRole('button', { name: 'Vào trang Hôm nay' }).click();
    await page.locator('.tp-ways').waitFor();
    rec('home: after the first hands "Hôm nay" comes with the ways in', (await page.locator('.main-nav [aria-current="page"]').textContent()) === 'Hôm nay' && (await page.locator('.tp-ways b').count()) === 3 && (await page.locator('.tp-now .primary').count()) === 1);
    await page.locator('.tp-ways').getByRole('button', { name: /Tra lời giải/ }).click();
    const at = () => page.locator('.section-nav [aria-current="page"]').textContent();
    await tab(page, 'ICM');
    await page.goBack();
    const back = await at();
    await page.reload();
    await page.locator('.section-nav').waitFor();
    rec('nav: Back returns to the last view, a reload stays on it', back === 'Lời giải' && (await at()) === 'Lời giải', back);
    await page.locator('.settings-btn').click();
    await page.locator('.drawer').waitFor();
    await page.goBack();
    await page.locator('.drawer').waitFor({ state: 'detached' });
    rec('nav: Back closes the settings and stays on the view', (await at()) === 'Lời giải');
    await tab(page, 'Hands');
    await page.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
    rec('nav: a section opens on the view used last', (await at()) === 'Lời giải');
    for (const width of [320, 768, 901]) {
      const wp = await browser.newPage({ viewport: { width, height: 800 } });
      await wp.goto(BASE);
      const over = [];
      for (const v of ['Study', 'ICM', 'Hands']) { await tab(wp, v); await wp.waitForTimeout(150); over.push(await wp.evaluate(() => document.documentElement.scrollWidth)); }
      await toolsClear(wp); // signed in: the widest header
      over.push(await wp.evaluate(() => document.documentElement.scrollWidth));
      rec(`nav: no sideways scroll at ${width}px`, over.every((w) => w <= width), over.join());
      await wp.close();
    }
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    await mp.goto(BASE);
    const bar = await mp.locator('.main-nav').boundingBox();
    const btns = await mp.locator('.main-nav button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.right, r.height]; }));
    rec('nav (phone 390): five sections in view at the bottom, each ≥ 44px high', Math.round(bar.y + bar.height) === 844 && btns.length === 5 && btns.every(([l, r, h]) => l >= 0 && r <= 390 && h >= 44), JSON.stringify(btns));
    await ctx.close();
    await tab(page, 'Trainer');
  }

  // ---------------- Trainer: tournament drill (B-6, default mode) ----------------
  {
    rec('drill: default Trainer mode is the tournament drill', (await page.locator('h2').first().textContent()).includes('Drill giải đấu'));
    rec('drill: no cash / RFI mode', (await page.getByRole('button', { name: /RFI/ }).count()) === 0
      && (await page.locator('[aria-label="Chế độ luyện tập"]').count()) === 0);
    // T-2: a new user starts at Cấp 1 with Tự động on (open shove only).
    const lvlSel = page.getByLabel('Độ khó');
    rec('drill: Độ khó shows Cấp 1, Tự động checked', /^Cấp 1/.test(await lvlSel.locator('option:checked').textContent())
      && await page.getByLabel('Tự động lên/xuống cấp').isChecked());
    // UX-1 B-52 / B-54: compact landing (Cấu hình closed, no score before the first decision), nav landmark.
    rec('drill: Cấu hình closed on load', (await page.locator('details.dr-config').getAttribute('open')) === null);
    rec('drill: "Accuracy: —" at 0 decisions', /Accuracy: — · EV mất: —/.test(await page.locator('.dr-session').textContent()));
    const startBox = await page.getByRole('button', { name: 'Bắt đầu drill' }).boundingBox();
    rec('drill: "Bắt đầu drill" above the fold (desktop)', !!startBox && startBox.y + startBox.height <= page.viewportSize().height, JSON.stringify(startBox));
    rec('nav: active tab has aria-current="page"', (await page.locator('nav[aria-label="Mục chính"] button[aria-current="page"]').textContent()) === 'Luyện tập');
    // B-58: the "Bàn" select (random table by default without per-seat stacks; "Bàn của tôi" needs them).
    const srcSel = page.getByRole('combobox', { name: 'Bàn', exact: true });
    rec('drill: Bàn select defaults to Bàn ngẫu nhiên without per-seat stacks', (await srcSel.inputValue()) === 'random');
    await srcSel.selectOption('table');
    rec('drill: Bàn của tôi without stacks disables Bắt đầu drill and shows "Nhập stack từng ghế"',
      (await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled()) && (await page.getByRole('button', { name: 'Nhập stack từng ghế' }).count()) === 1);
    await srcSel.selectOption('random');
    rec('drill: back to Bàn ngẫu nhiên enables Bắt đầu drill', !(await page.getByRole('button', { name: 'Bắt đầu drill' }).isDisabled()));
    await page.locator('.dr-config summary').click();
    // DRILL-1: under a level the stage / stacks / EV model / PKO are the level's (disabled); the table size is the config's.
    rec('drill: Cấp 1 disables Giai đoạn, the stack controls, Mô hình EV and PKO', await page.getByLabel('Giai đoạn').isDisabled()
      && await page.getByLabel('Stack nhỏ nhất').isDisabled() && await page.getByLabel('Mô hình EV').isDisabled()
      && await page.locator('.dr-config input[type=radio]').first().isDisabled()
      && await page.locator('.dr-config label', { hasText: 'PKO (bounty)' }).locator('input').isDisabled());
    // QA DRILL-1 T-4: the disabled stack inputs show the level's hero range (Cấp 1: 8–13bb).
    rec('drill: Cấp 1 stack inputs show the level range 8–13', (await page.getByLabel('Stack nhỏ nhất').inputValue()) === '8'
      && (await page.getByLabel('Stack lớn nhất').inputValue()) === '13');
    rec('drill: closed config summary reads "Cấu hình: theo Cấp 1 — Cơ bản"', /^Cấu hình: theo Cấp 1 — Cơ bản/.test((await page.locator('.dr-config summary').textContent()).trim()));
    await page.getByLabel('Số ghế').selectOption('6');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await page.waitForSelector('.dr-spot', { timeout: 60000 });
    rec('drill: table view shows 6 seats with stacks', (await page.locator('.dr-seat').count()) === 6 && /\dbb/.test(await page.locator('.dr-seat').first().textContent()));
    const prompt = await page.locator('.dr-prompt').textContent();
    rec('drill: Cấp 1 first prompt is an open shove (Shove hay fold? / SB: Shove hay không?)', /Shove hay (fold|không)\?/.test(prompt), prompt);
    // DRILL-1 (B-59 AC 1): Cấp 1 = mid stage, open from the BTN / SB with 8–13bb (B-90). The event chosen above is a PKO, so
    // Cấp 1 leaves the bounties out (realism-2 D-13): its model reads "ICM", and the description says so.
    const summary1 = await page.locator('.dr-summary').textContent();
    rec('drill: Cấp 1 first hand is mid stage with ICM, without the bounties of a PKO event', /^\s*Giữa giải \(mid\) · .* · ICM/.test(summary1) && !/PKO/.test(summary1), summary1.trim().slice(0, 160));
    const heroBb = +((prompt.match(/Mọi người fold tới bạn ở (?:BTN|SB) \(([\d.]+)bb/) || [])[1]);
    rec('drill: Cấp 1 opens from the BTN / SB with 8–13bb', heroBb >= 8 && heroBb <= 13, prompt);
    rec('drill: the drill view says "xấp xỉ" at most once', ((await page.locator('.drill').innerText()).match(/xấp xỉ/g) || []).length <= 1);
    rec('drill: two hero cards', (await page.locator('.dr-spot .hand .card').count()) === 2);
    const session = async () => (await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback .icm-table');
    let fbText = (await page.locator('.ov-do, .dr-feedback').allTextContents()).join(' ');
    rec('drill: F answers fold with a grade, EVs of both actions and the solver mix', /^(Chuẩn|Ổn|Hơi lệch|Sai)/.test(fbText.trim()) && /EV fold|\$EV.* · fold /.test(fbText) && /Solver/.test(fbText), fbText.slice(0, 120));
    rec('drill: grade Chuẩn iff no EV lost', fbText.trim().startsWith('Chuẩn') === !/ — mất /.test(fbText), fbText.slice(0, 120));
    // The mini grid is in a lazy chunk (LazySlot): wait for it instead of reading it the moment the feedback appears.
    await page.waitForSelector('.dr-grid .cell.hl', { timeout: 10000 }).catch(() => {});
    rec('drill: mini grid with the hand highlighted', (await page.locator('.dr-grid .cell.hl').count()) === 1);
    rec('drill: session counts 1 decision', (await session()) === '1', await session());
    rec('drill: Tiếp focused after F', (await page.evaluate(() => document.activeElement?.textContent)) === 'Tiếp (Space)');
    rec('drill: the verdict takes the place of the buttons', (await page.locator('.dr-spot .dr-actions').count()) === 0 && (await page.locator('.dr-spot .dr-verdict .dr-grade').count()) === 1);
    rec('drill: the player sits at the bottom of the oval, one dealer button, blinds in front of the seats', await page.evaluate(() => {
      const mid = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
      const hero = mid(document.querySelector('.ov .dr-hero'));
      return [...document.querySelectorAll('.ov .dr-seat:not(.dr-hero)')].every((e) => mid(e) < hero)
        && document.querySelectorAll('.ov-button').length === 1 && [...document.querySelectorAll('.ov-bet')].map((e) => e.textContent).sort().join() === '0.5,1';
    }));
    rec('drill: level progress line "Cấp 1 · 1/30"', /Cấp 1 · 1\/30/.test(await page.locator('.dr-session').textContent()));
    await page.keyboard.press('KeyF');
    rec('drill: second F after answer ignored', (await session()) === '1');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 60000 });
    rec('drill: Space deals the next (pre-solved) spot', (await page.locator('.dr-feedback').count()) === 0);
    const playBtn = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
    await page.keyboard.press(playBtn.startsWith('Shove') ? 'KeyS' : 'KeyC');
    await page.waitForSelector('.dr-feedback .icm-table');
    fbText = (await page.locator('.ov-do, .dr-feedback').allTextContents()).join(' ');
    rec(`drill: ${playBtn[0]} key answers ${playBtn.split(' ')[0].toLowerCase()}`, new RegExp(`bạn chọn ${playBtn.split(' ')[0]}|${playBtn.split(' ')[0]} là lựa chọn tốt nhất`, 'i').test(fbText) && (await session()) === '2', fbText.slice(0, 80));
    // T-4: session report opens (lazy chunk) and closes.
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.waitForSelector('.dr-report h3', { timeout: 10000 });
    const repText = await page.locator('.dr-report').textContent();
    rec('drill: Báo cáo phiên shows "Theo vị trí" and the worst mistakes (or none)', /Báo cáo phiên — /.test(repText) && /Theo vị trí/.test(repText)
      && (/lỗi nặng nhất/.test(repText) || /Không có lỗi nào mất từ 0\.05bb trở lên/.test(repText)), repText.slice(0, 160));
    await page.getByRole('button', { name: 'Đóng báo cáo' }).click();
    rec('drill: Đóng báo cáo closes the report', (await page.locator('.dr-report').count()) === 0);
    await page.waitForSelector('.dr-history');
    const hist = await page.locator('.dr-history').textContent();
    rec('drill: local history (signed out) lists the session', /trên máy này/.test(hist) && /Phiên gần đây/.test(hist), hist.slice(0, 120));
    rec('drill: local history lists "Giữa giải (mid)" under Theo giai đoạn', /Theo giai đoạn.*Giữa giải \(mid\)/s.test(hist));
    // ICM stage: losses also in % of the prize pool. Tự chọn (B-59): the config's own stage, stacks and model.
    await openSetup(page);
    await page.locator('.dr-config summary').click();
    await page.getByLabel('Độ khó').selectOption('custom');
    const stageSel = page.getByLabel('Giai đoạn');
    rec('drill: Tự chọn enables Giai đoạn with "Giữa giải (mid)" and "Stack thực tế" checked', !(await stageSel.isDisabled())
      && (await stageSel.locator('option', { hasText: 'Giữa giải (mid)' }).count()) === 1
      && await page.locator('.dr-config label', { hasText: 'Stack thực tế' }).locator('input').isChecked()
      && !(await page.getByLabel('Mô hình EV').isDisabled()));
    await stageSel.selectOption('finalTable');
    await page.getByRole('button', { name: 'Áp dụng & chia lại' }).click();
    await page.waitForSelector('.dr-spot .dr-summary', { timeout: 60000 });
    await page.waitForFunction(() => /ICM/.test(document.querySelector('.dr-summary')?.textContent || ''), null, { timeout: 60000 });
    rec('drill: final table spot uses ICM', /Bàn cuối.*ICM/.test(await page.locator('.dr-summary').textContent()));
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback .icm-table');
    fbText = (await page.locator('.ov-do, .dr-feedback').allTextContents()).join(' ');
    // CLR-1 B-107: the verdict leads with bb; $EV (≤ 2 decimals) and % pool (2 decimals) are one row of the EV table.
    rec('drill: ICM verdict in bb, $EV row in buy-ins and % pool', !/— mất (?![\d.]+bb)/.test(fbText)
      && /\$EV.*?[\d.]+ buy-in \(<?\d+\.\d{2}% pool\)/.test(fbText), fbText.slice(0, 200));
    // DRILL-2 Part A AC 1: Chia lại twice, Huỷ, then Thử lại / Tiếp: the solves are cancelled cooperatively, no new Worker
    // (one more may be the drill's second solver, started with few bb: dualSolver, B-139; restarts would add two or more).
    const workers0 = await page.evaluate(() => window.__workers);
    const decisions0 = +(await session());
    await openSetup(page);
    await page.getByRole('button', { name: 'Chia lại', exact: true }).click();
    await openSetup(page);
    await page.getByRole('button', { name: 'Chia lại', exact: true }).click();
    const huy = page.getByRole('button', { name: 'Huỷ', exact: true });
    // The solve can finish between count() and click() (the button then detaches): both clicks are optional.
    if (await huy.count()) await huy.click({ timeout: 3000 }).catch(() => {});
    const retry = page.getByRole('button', { name: 'Thử lại' });
    if (await retry.count()) await retry.click({ timeout: 3000 }).catch(() => {});
    else if (await page.locator('.dr-feedback').count()) await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback'), null, { timeout: 60000 });
    const workers1 = await page.evaluate(() => window.__workers);
    rec('drill: Chia lại ×2 + Huỷ + Thử lại construct no new Worker (cooperative cancel)', workers0 > 0 && workers1 <= workers0 + 1, `${workers0} → ${workers1}`);
    rec('drill: a hand is shown after the cancel', (await page.locator('.dr-spot .hand .card').count()) === 2);
    rec('drill: the session still counts after the cancel', +(await session()) >= decisions0, `${decisions0} → ${await session()}`);
  }

  // ---------------- Trainer: preflop drill 15–60bb (B-45) ----------------
  {
    await tab(page, 'Preflop');
    await page.waitForSelector('text=Drill preflop 15–60bb');
    rec('pf drill: view switch shows the preflop drill', (await page.locator('h2').first().textContent()).includes('Drill preflop 15–60bb'));
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    const seen = new Set();
    let ok = true;
    for (let i = 0; i < 6; i++) {
      await page.locator('.pfd-act').first().waitFor({ timeout: 60000 });
      const btns = await page.locator('.pfd-act').count();
      for (const t of await page.locator('.pfd-act').allTextContents()) seen.add(t.split(' ')[0]);
      ok = ok && btns >= 2 && (await page.locator('.dr-spot .hand .card').count()) === 2;
      await page.keyboard.press('f');
      await page.locator('.dr-feedback').waitFor({ timeout: 5000 });
      ok = ok && (await page.locator('.dr-feedback tbody tr').count()) === btns;
      await page.keyboard.press('Space');
      // The answered hand stays (dimmed) until the next one is dealt (QA B-45 U-1).
      await page.waitForFunction(() => !document.querySelector('.drill .dr-feedback') && !document.querySelector('.drill .pfd-busy'), null, { timeout: 60000 });
    }
    rec('pf drill: 6 hands answered by keyboard, ≥ 2 actions each, feedback row per action', ok, [...seen].join(','));
    rec('pf drill: session counts the answers', /Quyết định: 6/.test(await page.locator('.drill .panel').nth(1).textContent()));
    // B-45b: levels, history, report, Study link (the full flow is qa/scripts/b45b.cjs).
    rec('pf drill: Cấp 1 progress and local history', /6\/30/.test(await page.locator('.dr-level').textContent()) && (await page.locator('.dr-history tbody tr').count()) >= 4);
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.locator('.dr-report h3').waitFor({ timeout: 15000 });
    rec('pf drill: session report', /6 quyết định/.test(await page.locator('.dr-report h3').textContent()));
    await page.getByRole('button', { name: 'Đóng báo cáo' }).click();
    await page.keyboard.press('f');
    await page.getByRole('button', { name: 'Xem lời giải' }).click();
    await page.getByRole('group', { name: 'Loại lời giải' }).waitFor({ timeout: 15000 });
    rec('pf drill: Xem lời giải opens the preflop Study', (await page.getByRole('group', { name: 'Loại lời giải' }).locator('.active').textContent()) === 'Preflop 15–60bb');
    // Study back on its push/fold view for the checks below.
    await page.getByRole('group', { name: 'Loại lời giải' }).getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
    await tab(page, 'Trainer');
  }

  // ---------------- Trainer: training plan (T-8; the full flow is qa/scripts/t8.cjs) ----------------
  {
    await tab(page, 'Plan');
    await page.locator('.tp-steps > li').first().waitFor({ timeout: 20000 });
    rec('plan: the plan of the day has steps', (await page.locator('.tp-steps > li').count()) >= 1, (await page.locator('.tp-steps > li').allTextContents()).join(' | '));
    rec('plan: the leak panel is shown', (await page.locator('h2').allTextContents()).includes('Điểm yếu lớn nhất'));
    await page.locator('.tp-now .primary').click();
    await page.locator('.tp-bar').waitFor({ timeout: 20000 });
    rec('plan: a step opens its drill with the progress bar', /\d+\/\d+/.test(await page.locator('.tp-bar').textContent()));
    await page.locator('.tp-bar').getByRole('button', { name: 'Về kế hoạch' }).click();
    rec('plan: back to the plan', (await page.locator('.tp-steps').count()) === 1);
  }

  // ---------------- Trainer: a hand against the GTO bot (T-11a); whole hands: qa/scripts/play-bot.cjs ----------------
  {
    await tab(page, 'Bot');
    await page.getByLabel('Bạn ngồi').selectOption('bb');
    await page.getByRole('button', { name: 'Chia bài' }).click();
    await page.locator('.pb-do .pfd-act').first().waitFor({ timeout: 60000 });
    rec('bot: a hand is dealt, the bot has opened and its cards are hidden', (await page.locator('.pb-table .ov-cards').count()) === 1 && /Bot (Raise|All-in)/.test(await page.locator('.pb-log').textContent()));
    await page.keyboard.press('f');
    await page.locator('.pb-outcome').waitFor({ timeout: 5000 });
    rec('bot: a fold ends the hand; bot cards, review and totals are shown', (await page.locator('.pb-table .ov-cards').count()) === 0 && (await page.locator('.pb-table .ov-shown').count()) === 1 && (await page.locator('.pb-step').count()) === 2
      && /1 ván/.test(await page.locator('.drill').textContent()), await page.locator('.pb-outcome').textContent());
    // the unnamed opponent (T-11c): one hand, a guess, the answer
    await page.locator('.pb-setup summary').click();
    await page.getByLabel('Đối thủ').selectOption('hidden');
    await page.getByRole('button', { name: /^Ván tiếp/ }).click();
    await page.locator('.pb-do .pfd-act').first().waitFor({ timeout: 60000 });
    await page.keyboard.press('f');
    await page.locator('.pb-outcome').waitFor({ timeout: 5000 });
    rec('hidden bot: the hand is over, its type is not shown', /Đối thủ này là kiểu nào/.test(await page.locator('.pb-hidden h3').textContent()) && (await page.locator('.pb-two').count()) === 0);
    await page.locator('.pb-types input').first().check();
    await page.getByRole('button', { name: 'Đoán và xem đáp án' }).click();
    rec('hidden bot: the guess shows the type and what the hands say', /đối thủ là/.test(await page.locator('.pb-hidden h3').textContent()) && (await page.locator('.pb-odds .pb-true').count()) === 1
      && (await page.getByRole('button', { name: 'Phiên mới' }).count()) === 1, await page.locator('.pb-hidden h3').textContent());
  }

  // ---------------- Trainer: the mini-tournament against the bots (T-11d); whole matches: qa/scripts/play-mini.cjs ----------------
  {
    await tab(page, 'Mini');
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const next = page.locator('.pb-do button.primary:enabled'), option = page.locator('.pb-do .pfd-act');
    await option.first().or(next).waitFor({ timeout: 60000 });
    rec('mini: the first match starts with equal stacks and blinds 25/50', /Bán kết/.test(await page.locator('.pm-head').textContent()) && /25\/50/.test(await page.locator('.pm-head').textContent())
      // the bot in the small blind can fold at once: the first hand is over and the big blind (antes included) has moved
      && (await page.locator('.pm-chips b').allTextContents()).join() === (await option.count() ? '2,000,2,000' : '2,025,1,975'), await page.locator('.pm-head').textContent());
    // folds as soon as it can: behind the bot's limp the BB can only check, and goes on to the flop
    for (let i = 0; i < 40 && !(await next.count()); i++) {
      await option.first().or(next).first().waitFor({ timeout: 60000 });
      const labels = await option.allTextContents();
      if (labels.length) await page.keyboard.press(labels.some((l) => l.startsWith('Fold')) ? 'f' : 'c');
      await page.waitForTimeout(100);
    }
    await next.waitFor({ timeout: 5000 });
    const after = (await page.locator('.pm-chips b').allTextContents()).map((x) => +x.replace(',', ''));
    rec('mini: the hand moves the chips', after[0] !== 2000 && after[0] + after[1] === 4000, after.join(' / '));
  }

  // ---------------- Exercise: a shove and a call before the hero (R-4) ----------------
  {
    await tab(page, 'Overcall');
    await page.getByRole('button', { name: 'Bắt đầu luyện' }).click();
    await page.locator('.dr-actions button:not([disabled])').first().waitFor({ timeout: 60000 });
    const prompt = await page.locator('.dr-prompt').innerText();
    await page.keyboard.press('f');
    await page.locator('.tr-result').waitFor({ timeout: 10000 });
    // the event here is a PKO: a fold is left ungraded, and says so, when he could win a bounty
    const graded = await page.locator('.dr-feedback .dr-grade').count(), bounty = await page.getByText(/Lượt này không chấm: nếu chỉ tính chip thì fold, nhưng bạn có thể loại người khác để lấy bounty/).count();
    rec('overcall: a shove and a call come first, the answer is graded (or its bounty is named)', /shove .*call/.test(prompt) && graded + bounty === 1, prompt);
  }

  // ---------------- Preflop exercise "Stack lệch" (B-48b) ----------------
  {
    await tab(page, 'Preflop');
    await openSetup(page);
    await page.getByRole('button', { name: 'Luyện stack lệch' }).click();
    await page.waitForFunction(() => /bounty/.test(document.querySelector('.drill .dr-seat')?.textContent ?? ''), null, { timeout: 90000 });
    const stacks = await page.locator('.drill .dr-seat > span:first-of-type').allTextContents();
    await page.locator('.pfd-act:enabled').first().click();
    rec('uneven drill: every seat has its own stack and bounty, the answer is graded', new Set(stacks).size > 2 && (await page.locator('.dr-verdict .dr-grade').count()) === 1, stacks.join(' '));
    await openSetup(page);
    await page.getByRole('button', { name: 'Thoát bài' }).click();
  }

  // ---------------- Trainer: tournament run (T-7) ----------------
  {
    await tab(page, 'Run');
    await page.getByRole('button', { name: 'Bắt đầu giải' }).waitFor();
    rec('run: view switch shows the tournament run setup', (await page.locator('h2').first().textContent()).includes('Chơi cả giải'));
    await page.locator('.tr-run-config select').first().selectOption('finalTable');
    await page.getByLabel('Luôn chipEV (nhanh)').check();
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    let asked = 0, ok = true;
    for (let i = 0; i < 25 && asked < 3; i++) {
      await page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((b) => b.textContent.startsWith('Ván tiếp') && !b.disabled), null, { timeout: 60000 });
      if (await page.locator('.tr-finish').count()) break;
      if (await page.locator('.dr-actions button:not([disabled])').count()) {
        ok = ok && (await page.locator('.dr-spot .hand .card, .rt-hand .card').count()) === 2;
        // fold, or check where nothing is to call: a hand with streets asks again until it is over
        for (let k = 0; k < 12 && !(await page.locator('.tr-result, .tr-finish').count()); k++) {
          await page.keyboard.press('f');
          await page.keyboard.press('c');
          await page.waitForFunction(() => document.querySelector('.tr-result, .tr-finish') || document.querySelector('.dr-actions button:not([disabled])'), null, { timeout: 60000 });
        }
        await page.locator('.tr-result, .tr-finish').first().waitFor({ timeout: 15000 }); // graded or "Lượt này không chấm"
        asked++;
      }
      if (await page.locator('.tr-finish').count()) break;
      await page.getByRole('button', { name: /Ván tiếp/ }).click();
    }
    // The run may end inside the loop (the hero busts): then the finish card replaces the header.
    const head = await page.locator('.tr-run-head, .tr-finish').first().textContent();
    const finished = (await page.locator('.tr-finish').count()) > 0;
    rec('run: hands are played and answered by keyboard; header shows hand, level, players left (or the finish card)', ok && (finished ? /hạng|Vô địch|Có vé/.test(head) : /Ván \d+ · Mức \d+/.test(head) && /còn \d+/i.test(head)), `${asked} asked · ${head}`);
    rec('run: the side panel counts the answers and logs the hands', (await page.locator('.tr-log li').count()) > 0 && /Quyết định: \d/.test(await page.locator('.drill .panel').nth(1).textContent()));
    await page.reload();
    await page.locator('.tr-run-head, .tr-finish').first().waitFor({ timeout: 30000 });
    rec('run: the run survives a reload', /Ván \d+|sau \d+ ván/.test(await page.locator('.tr-run-head, .tr-finish').first().textContent()));
    page.once('dialog', (d) => d.accept());
    const quit = page.getByRole('button', { name: /Bỏ giải này|Đổi thiết lập/ }).first();
    await quit.click();
    await page.getByRole('button', { name: 'Bắt đầu giải' }).waitFor({ timeout: 10000 });
    rec('run: Bỏ giải returns to the setup', true);
    await tab(page, 'Trainer');
    rec('pf drill: back to push/fold drill', (await page.locator('h2').first().textContent()).includes('Drill giải đấu'));
  }

  // ---------------- Trainer: custom drills (T-9) ----------------
  {
    await openSetup(page);
    const drillBtn = page.getByRole('button', { name: 'Bài drill của tôi' });
    await drillBtn.click();
    await page.getByRole('button', { name: 'Tạo tình huống' }).click();
    const cd = page.locator('.cd');
    await cd.getByLabel('Tên bài').fill('Smoke BB vs SB');
    await cd.getByLabel('Số người').selectOption('6');
    await cd.getByRole('radio', { name: 'Bạn ngồi BB' }).check();
    await cd.getByLabel('Trước bạn').selectOption({ index: 5 });
    await cd.getByLabel('Stack SB (bb)').fill('9');
    await cd.getByLabel('Mô hình EV').selectOption('chipEV');
    await cd.getByRole('checkbox', { name: 'PKO (bounty)' }).uncheck(); // with the bounty the BB calls any two: no decision
    await cd.getByLabel('Chỉ chia các tay').fill('AA, 72o');
    await cd.getByRole('button', { name: 'Lưu và chơi' }).click();
    await page.waitForFunction(() => /SB shove 9bb/.test(document.querySelector('.dr-prompt')?.textContent ?? ''), null, { timeout: 60000 });
    rec('custom drill: the built spot is dealt (SB shove 9bb, hero BB), 6 seats', /Bạn ở BB/.test(await page.locator('.dr-prompt').textContent()) && (await page.locator('.dr-seat').count()) === 6);
    rec('custom drill: running drill named, not counted for the level', /Đang chơi bài Smoke BB vs SB/.test(await page.locator('.dr-custom').textContent()));
    const ranks = (await page.locator('.dr-spot .hand .card').allTextContents()).map((x) => x[0]).sort().join('');
    rec('custom drill: only the filtered hands are dealt', ranks === 'AA' || ranks === '27', ranks);
    await page.keyboard.press('f');
    await page.waitForSelector('.dr-feedback', { timeout: 20000 });
    rec('custom drill: answered in a session of its own', /Quyết định: 1\b/.test(await page.locator('.dr-session').textContent()));
    await openSetup(page);
    await drillBtn.click(); // playing closed the panel
    await cd.getByRole('button', { name: 'Chia sẻ bài Smoke BB vs SB' }).click();
    const url = await cd.getByLabel('Link chia sẻ').inputValue();
    await openSetup(page);
    await page.getByRole('button', { name: 'Thoát bài' }).click();
    rec('custom drill: Thoát bài ends the run', (await page.locator('.dr-spot').count()) === 0);
    await cd.getByRole('button', { name: 'Xoá bài Smoke BB vs SB' }).click();
    await cd.getByRole('button', { name: 'Xoá hẳn' }).click();
    rec('custom drill: deleted', (await cd.locator('.cd-list').textContent()) === 'Chưa có bài nào.');
    await drillBtn.click();
    // The link in a fresh browser (signed out, no data), on a phone.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const sp = await ctx.newPage();
    sp.on('pageerror', (e) => errors.push('pageerror (link): ' + e.message));
    await sp.goto(url);
    const shared = sp.locator('.cd-shared');
    await shared.waitFor({ timeout: 20000 });
    rec('custom drill link: opens the drill, leaves the address bar', /Smoke BB vs SB/.test(await shared.textContent()) && !sp.url().includes('#'), sp.url());
    rec('custom drill link (phone 390): no page overflow', (await sp.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await shared.getByRole('button', { name: 'Lưu vào bài của tôi' }).click();
    await sp.reload();
    await sp.getByRole('button', { name: 'Bài drill của tôi' }).click();
    await sp.getByRole('button', { name: 'Chơi bài Smoke BB vs SB' }).click();
    await sp.waitForFunction(() => /SB shove 9bb/.test(document.querySelector('.dr-prompt')?.textContent ?? ''), null, { timeout: 60000 });
    rec('custom drill link: saved, survives a reload and plays the same spot', true);
    await ctx.close();
  }

  // ---------------- Ranges ----------------
  await tab(page, 'Ranges');
  const pctText = async () => (await page.locator('p.muted.small', { hasText: '% combos' }).textContent()).match(/([\d.]+)% combos/)[1];
  rec('ranges: starts empty (0.0% combos), no RFI preset buttons', (await pctText()) === '0.0' && (await page.getByRole('button', { name: /RFI/ }).count()) === 0, await pctText());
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
  await page.getByRole('button', { name: 'Lưới → text', exact: true }).click();
  const exported = await page.locator('textarea').inputValue();
  await page.getByRole('button', { name: 'Xoá lưới', exact: true }).click();
  rec('ranges: Clear -> 0%', +(await pctText()) === 0);
  await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
  const after = await pctText();
  rec('ranges: Export/Import round trip', before === after && exported.includes('72o'), `${before} vs ${after}; text="${exported.slice(0, 60)}..."`);
  await page.getByRole('button', { name: 'Lưới → text', exact: true }).click();
  rec('ranges: re-export identical', (await page.locator('textarea').inputValue()) === exported);
  // B-72: one tab stop, arrows move, Space paints, Shift + arrows paint along
  await page.locator('.cell', { hasText: /^92o$/ }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Shift+ArrowRight');
  const kb = await page.evaluate(() => {
    const w = (h) => [...document.querySelectorAll('.cell')].find((c) => c.textContent === h).querySelector('.fill').style.width;
    return { w: [w('92o'), w('82o'), w('62o')], focus: document.activeElement.textContent, stops: document.querySelectorAll('.grid .cell[tabindex="0"]').length };
  });
  rec('ranges: keyboard paints (Space, Shift + arrow) with one tab stop', kb.w.join() === '50%,50%,0%' && kb.focus === '82o' && kb.stops === 1, JSON.stringify(kb));
  await page.getByRole('button', { name: '0%', exact: true }).click();
  for (const h of ['92o', '82o']) await page.locator('.cell', { hasText: new RegExp(`^${h}$`) }).click();
  await page.getByRole('button', { name: '50%', exact: true }).click();
  // B-82: a tab switch keeps the work in progress (grid + text box)
  await tab(page, 'Equity');
  await tab(page, 'Ranges');
  rec('ranges: tab switch keeps painted range and text', (await pctText()) === after && (await page.locator('textarea').inputValue()) === exported, await pctText());
  for (const bad of ['AKx', 'ZZ', 'KAs', 'AA:abc', 'AA:1:1', 'AA:150%']) {
    await page.locator('textarea').fill(bad);
    await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
    const e = await page.locator('p.error').count() ? await page.locator('p.error').textContent() : '';
    rec(`ranges: invalid input "${bad}" shows error`, !!e, e);
  }
  // ';' is a valid separator since round-1 (P-3)
  await page.locator('textarea').fill('QQ+; AKs');
  await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
  rec('ranges: ";" separator accepted', (await page.locator('p.error').count()) === 0 && Math.abs(+(await pctText()) - (22 / 1326) * 100) < 0.05, await pctText());
  await page.locator('textarea').fill('AA:50%');
  await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
  rec('ranges: "AA:50%" accepted (=0.5)', (await page.locator('p.error').count()) === 0 && Math.abs(+(await pctText()) - (3 / 1326) * 100) < 0.05, await pctText());
  // Questionable-but-accepted inputs
  for (const odd of ['AA:2', 'AA:-1', 'AA:']) {
    await page.locator('textarea').fill(odd);
    await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
    const e = await page.locator('p.error').count() ? await page.locator('p.error').textContent() : '';
    rec(`ranges: out-of-range freq "${odd}" rejected`, !!e, e ? e : `accepted, shows ${await pctText()}% combos`);
  }
  // valid import clears error
  await page.locator('textarea').fill('QQ+, AKs');
  await page.getByRole('button', { name: 'Text → lưới', exact: true }).click();
  rec('ranges: valid import clears error & sets range', (await page.locator('p.error').count()) === 0 && Math.abs(+(await pctText()) - (22 / 1326) * 100) < 0.05, await pctText());
  // B-81: one-click import of a tournament range (the grid holds 22 combos, so each import asks for confirmation)
  {
    const pfBtn = page.getByRole('button', { name: 'Nạp từ Preflop 15–60bb', exact: true });
    const nashBtn = page.getByRole('button', { name: 'Nạp từ Nash chart', exact: true });
    rec('ranges: import buttons present', (await pfBtn.count()) === 1 && (await nashBtn.count()) === 1);
    const importBtn = page.getByRole('button', { name: 'Nạp vào lưới', exact: true });
    const replace = page.getByRole('button', { name: 'Thay range', exact: true });
    await nashBtn.click();
    await importBtn.click();
    await replace.click({ timeout: 15000 });
    await page.waitForSelector('.ri-loaded', { timeout: 15000 });
    const nashCap = (await page.locator('.ri-loaded').textContent()).trim();
    rec('ranges: Nash import replaces after confirm', +(await pctText()) > 0 && nashCap.startsWith('Đã nạp: Nash chart'), `${nashCap} | ${await pctText()}%`);
    await pfBtn.click();
    await importBtn.click();
    await replace.click({ timeout: 15000 });
    const pfCap = await page.waitForFunction(() => {
      const t = document.querySelector('.ri-caption')?.textContent ?? '';
      return !t.includes('Nash chart') && t;
    }, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => '');
    rec('ranges: preflop grid import', /^Đã nạp: .*Dữ liệu tính sẵn$/.test(pfCap) && +(await pctText()) > 0, pfCap);
    await page.getByRole('button', { name: 'Xoá lưới', exact: true }).click();
  }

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
  // UX-3: the range of a player from the grid (P2's is open): a press adds or removes, the text follows.
  {
    const p2 = page.getByLabel('P2', { exact: true });
    await p2.fill('AA');
    await page.locator('.range-grid .cell', { hasText: /^KK$/ }).click();
    await page.locator('.range-grid .cell', { hasText: /^AA$/ }).click();
    rec('equity: the grid edits the range of P2', (await p2.inputValue()) === 'KK', await p2.inputValue());
  }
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
  // B-86: a tab switch keeps the inputs and the result
  await tab(page, 'ICM');
  await tab(page, 'Equity');
  const eqsBack = await page.locator('.eq').allTextContents();
  rec('equity: tab switch keeps inputs and result', (await inputsLoc().count()) === 4 && (await inputsLoc().nth(3).inputValue()) === '22+' && eqsBack.join() === r.eqs.join(), eqsBack.join(' / '));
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

  // ---------------- Push/fold multiway (GG 8-max, BB ante, PKO) ----------------
  await tab(page, 'Push/Fold');
  const solveMulti = async () => {
    const t = Date.now();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /Giải|Đang/.test(x.textContent)); return b && b.textContent === 'Giải'; }, null, { timeout: 120000 });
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
  const phMulti = await page.locator('.nc-placeholder').count();
  let mw = await solveMulti();
  rec('push/fold: placeholder grid before Solve (Nhiều người)', phMulti === 1 && (await page.locator('.nc-placeholder').count()) === 0
    && (await page.locator('.nc-placeholder-caption').count()) === 0, `before ${phMulti}`);
  rec('pushfold multi: 8 positions (8-max default)', mw.rows.length === 8 && mw.rows[0][0] === 'UTG' && mw.rows[7][0] === 'BB', mw.rows.map((r) => r[0]).join(' '));
  const shoves = mw.rows.slice(0, 7).map((r) => pctOf(r[3]));
  rec('pushfold multi: later positions shove wider (UTG < CO < BTN < SB)', shoves[0] < shoves[4] && shoves[4] < shoves[5] && shoves[5] < shoves[6], shoves.join(' / '));
  const bbCalls = mw.rows.slice(0, 7).map((r) => pctOf(r[5]));
  rec('pushfold multi: BB calls wider vs SB than vs UTG', bbCalls[6] > bbCalls[0], bbCalls.join(' / '));
  rec('pushfold multi: exploitability + iterations reported', /Exploitability[^:]*: [\d.]+ bb\/ván/.test(mw.summary) && /đã đạt/.test(mw.summary), `${mw.summary.slice(0, 160)} (${mw.ms}ms)`);
  rec('pushfold multi: shove + call grids shown', (await page.locator('.pf-results .grid').count()) === 2 && /UTG shove/.test(await page.locator('h3.pf-shove').textContent()));
  await page.getByRole('group', { name: 'Vị trí shove' }).getByRole('button', { name: 'SB', exact: true }).click();
  rec('pushfold multi: choose SB opener -> BB call grid', /SB shove/.test(await page.locator('h3.pf-shove').textContent()) && /BB/.test(await page.getByLabel('Người call', { exact: true }).inputValue().then(() => page.locator('h3.pf-call').textContent())));
  // B-61: the PKO widening check moved to tests/b61-pko.test.ts (uniform PKO no longer exists).
  await page.getByLabel('Mô hình EV').selectOption('icm');
  rec('pushfold multi: stale result flagged after a settings change', (await page.locator('.pf-results .warn', { hasText: 'Thiết lập đã thay đổi' }).count()) === 1);
  const mwIcm = await solveMulti();
  const icmCalls = mwIcm.rows.slice(0, 7).map((r) => pctOf(r[5]));
  rec('pushfold multi: ICM solves (mid stage) with bb-equivalent exploitability', /ICM/.test(mwIcm.summary) && /bb tương đương/.test(mwIcm.summary), `${icmCalls.join(' / ')}; ${mwIcm.ms}ms`);
  await page.getByLabel('Mô hình EV').selectOption('chipEV');

  // ---------------- Solver (heads-up) ----------------
  await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
  const huCopy = await page.locator('.panel p.muted.small').first().textContent();
  rec('solver: HU copy has no "không có ante"', !/không có ante/.test(huCopy) && /Heads-up cuối giải, chỉ có blind/.test(huCopy), huCopy.slice(0, 120));
  const setStack = async (v) => {
    await page.locator('input[type=range]').evaluate((el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, v);
  };
  const solveAt = async (v) => {
    await setStack(v);
    const label = await page.locator('label', { hasText: 'Stack hiệu dụng' }).textContent();
    const t = Date.now();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /Giải|Đang/.test(x.textContent)); return b && b.textContent === 'Giải'; }, null, { timeout: 300000 });
    const h3 = await page.locator('h3').allTextContents();
    const push = parseFloat(h3[0].match(/— ([\d.]+)%/)[1]);
    const call = parseFloat(h3[1].match(/— ([\d.]+)%/)[1]);
    const ev = await page.locator('p.muted.small', { hasText: 'EV của SB' }).textContent();
    return { label, push, call, h3, ev, ms: Date.now() - t };
  };
  const phHu = await page.locator('.nc-placeholder').count();
  const s10 = await solveAt(10);
  rec('push/fold: placeholder grids before Solve (HU: SB shove + BB call)', phHu === 2 && (await page.locator('.nc-placeholder').count()) === 0, `before ${phHu}`);
  rec('solver: 10bb solves', s10.h3[0].includes('(10bb)'), `${s10.label}; push ${s10.push}% call ${s10.call}%; ${s10.ev}; ${s10.ms}ms (incl. matrix build)`);
  rec('solver: no warning at 10bb', (await page.locator('p.error', { hasText: 'Cảnh báo' }).count()) === 0);
  const s2 = await solveAt(2);
  rec('solver: 2bb solves', s2.h3[0].includes('(2bb)'), `push ${s2.push}% call ${s2.call}%; ${s2.ev}; ${s2.ms}ms`);
  // Slider max is 20bb since round-1 (P-6)
  const s25 = await solveAt(20);
  rec('solver: >12bb says that real tables mostly raise small', (await page.locator('p.warn', { hasText: 'Trên 12bb' }).count()) === 1);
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
  rec('nash chart: UTG shove chart, AA = 20+, 72o never', (await ncVal('AA')) === '20+' && (await ncVal('72o')) === '—', `AA ${await ncVal('AA')}, 72o ${await ncVal('72o')}`);
  rec('nash chart: legend with colour scale', (await page.locator('.nc-legend .nc-swatch').count()) >= 7);
  const utg22 = parseFloat(await ncVal('22'));
  await page.getByRole('group', { name: 'Vị trí shove' }).getByRole('button', { name: 'BTN', exact: true }).click();
  rec('nash chart: BTN shoves 22 deeper than UTG', (await ncVal('22')) === '20+' || parseFloat(await ncVal('22')) > utg22, `UTG ${utg22}, BTN ${await ncVal('22')}`);
  await ncCell('A2o').hover();
  rec('nash chart: hover shows the hand value', /^A2o: BTN shove/.test(await page.locator('.nc-info').textContent()), await page.locator('.nc-info').textContent());
  await page.getByLabel('Gặp shove (call / fold)').check();
  await page.getByRole('group', { name: 'Người shove', exact: true }).getByRole('button', { name: 'SB', exact: true }).click();
  rec('nash chart: BB call vs SB chart', /BB call vs SB shove/.test(await page.locator('h3.nc-title').textContent()) && (await ncVal('AA')) === '20+', await page.locator('h3.nc-title').textContent());
  await page.getByRole('group', { name: 'Người shove', exact: true }).getByRole('button', { name: 'BTN', exact: true }).click();
  await page.getByLabel('Người call', { exact: true }).selectOption({ label: 'SB' });
  rec('nash chart: SB call vs BTN chart (any caller)', /^SB call vs BTN shove/.test(await page.locator('h3.nc-title').textContent()) && (await ncVal('AA')) === '20+', await page.locator('h3.nc-title').textContent());
  await page.getByLabel('Người call', { exact: true }).selectOption({ label: 'BB' });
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
  await page.getByLabel('Open shove').check();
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
  // DRILL-2 Part B AC 3: two drill restarts (Chia lại) keep the Study solve in the worker cache: back on the default
  // spot (after another one), it is answered from the cache.
  const heroDefault = await page.getByLabel('Vị trí hero').inputValue();
  const stWorkers0 = await page.evaluate(() => window.__workers);
  await tab(page, 'Trainer');
  await openSetup(page);
  await page.locator('.dr-start').click();
  await page.waitForSelector('.drill [role=status]', { timeout: 5000 }).catch(() => {});
  await openSetup(page);
  await page.locator('.dr-start').click(); // aborts the first restart's solve while it runs
  await page.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('[role=status]'), null, { timeout: 60000 });
  await tab(page, 'Study');
  await page.waitForSelector('.st-grid', { timeout: 60000 });
  await page.getByLabel('Vị trí hero').selectOption({ label: heroDefault === 'CO' ? 'HJ' : 'CO' });
  await stIdle();
  await page.getByLabel('Vị trí hero').selectOption(heroDefault);
  await stIdle();
  {
    const timing = await page.locator('.study-results p', { hasText: 'exploitability' }).first().textContent();
    const stWorkers1 = await page.evaluate(() => window.__workers);
    rec('study: after 2 drill Chia lại (no new Worker) the same game comes from the worker cache ("(cache)")', /\(cache\)/.test(timing) && stWorkers1 <= stWorkers0 + 1, `${timing.trim().slice(-40)}; Workers ${stWorkers0} → ${stWorkers1}`);
  }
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
  await page.getByRole('radio', { name: /Gặp shove/ }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await page.getByLabel('Người shove', { exact: true }).selectOption({ label: 'SB' });
  await stIdle();
  rec('study: facing shove node (BB call vs SB)', /^BB call vs SB shove/.test(await stTitle()), await stTitle());
  await stCell('A2o').hover();
  rec('study: call node detail shows equity vs the shover range', /Equity vs range SB/.test(await page.locator('.st-detail').textContent()));
  await more(page);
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
  // B-68: ICM ↔ ICM + the next hand (FGS), solved with the helper workers.
  await page.getByRole('button', { name: 'So sánh ICM ↔ FGS' }).click();
  await page.waitForFunction(() => /FGS/.test(document.querySelectorAll('h3.st-sub')[1]?.textContent || ''), null, { timeout: 120000 });
  await stIdle();
  {
    const sub = await page.locator('h3.st-sub').allTextContents();
    rec('study: ICM ↔ FGS side by side + diff grid', sub.length === 3 && /ICM/.test(sub[0]) && !/FGS/.test(sub[0]) && (await page.locator('.st-diff .st-cell').count()) === 169, sub.join(' | '));
  }
  await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
  await stIdle();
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
  await tab(page, 'Push/Fold');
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
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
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
    const legend = async () => page.locator('.pfs-results .grid-legend').textContent();
    rec('preflop: default RFI spot 25bb chipEV, 169 cells, "Vì sao xấp xỉ?" disclosure, no badge', /open \(RFI\) — 25bb — chipEV/.test(await pfTitle())
      && (await page.locator('.pf-grid .pf-cell').count()) === 169 && /^Vì sao xấp xỉ\? — pot có người call là ước lượng/.test((await page.locator('details.pfs-why summary').textContent()).trim())
      && !(await page.locator('details.pfs-why').evaluate((d) => d.open)) && (await page.locator('.pf-approx').count()) === 0, await pfTitle());
    const sum = await page.locator('.pf-summary').textContent();
    rec('preflop: RFI range summary (Raise % and combos)', /Raise [\d.]+% \([\d.]+\/1326 combo\)/.test(sum), sum);
    await page.getByRole('radio', { name: 'Gặp open raise' }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
    await page.getByLabel('Người open', { exact: true }).selectOption({ label: 'BTN' });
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
      && (await page.getByRole('button', { name: 'Mở lời giải push/fold 15bb' }).count()) === 0, await legend());
    await page.getByRole('radio', { name: 'Gặp open shove', exact: true }).check();
    await pfIdle();
    rec('preflop: 15bb facing all-in → "Mở lời giải push/fold 15bb" offered', (await page.getByRole('button', { name: 'Mở lời giải push/fold 15bb' }).count()) === 1);
    // B-48: without stacks in the settings the choice is closed, with a way to enter them; with them, a live solve (page of its own).
    await more(page);
    rec('preflop: "Stack từng ghế" closed until the stacks are entered', await page.getByRole('radio', { name: /^Stack từng ghế .* chưa nhập$/ }).isDisabled()
      && (await page.locator('.pfs-spot').getByRole('button', { name: 'Nhập stack từng ghế' }).count()) === 1);
    {
      const ctx = await browser.newContext(), p = await ctx.newPage();
      await p.goto(BASE);
      await p.locator('button.settings-btn').click();
      const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').selectOption('pko');
      await d.getByRole('button', { name: 'Lưu' }).click();
      await d.waitFor({ state: 'detached' });
      await p.evaluate(() => {
        const k = Object.keys(localStorage).find((x) => /ettings/.test(x) && /"settings"/.test(localStorage.getItem(x))), e = JSON.parse(localStorage.getItem(k));
        Object.assign(e.settings, { stacks: [25, 40, 12, 60, 18, 30], buttonSeat: 4, heroSeat: 4 });
        localStorage.setItem(k, JSON.stringify(e));
      });
      await p.reload();
      await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
      await p.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
      await more(p);
      await p.getByRole('radio', { name: /^Stack từng ghế/ }).check();
      await p.waitForFunction(() => /BTN 60bb — chipEV \+ bounty/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
      const title = await p.locator('h3.pf-title').textContent(), cmp = await p.locator('.pf-compare').textContent().catch(() => '');
      rec('preflop: own stacks with bounties → solved for the seat, compared with chipEV', /^BTN open \(RFI\) — BTN 60bb — chipEV \+ bounty/.test(title) && /^chipEV → chipEV \+ bounty: /.test(cmp), `${title} | ${cmp}`);
      await ctx.close();
    }
    // B-43: a stack off the grid is solved on demand.
    await page.getByLabel('Stack khác (bb)').fill('27');
    await page.getByRole('button', { name: 'Giải 27bb' }).click();
    await page.waitForFunction(() => /27bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    await pfIdle();
    rec('preflop: "Stack khác" 27 + "Giải 27bb" → 27bb solved on demand, badge "Giải trực tiếp"', /— 27bb — chipEV/.test(await pfTitle()) && (await pfSource()) === 'Giải trực tiếp'
      && /27 bb \(giải trực tiếp\)/.test(await page.locator('label[for=pfs-stack]').textContent()), `${await pfTitle()} | ${await pfSource()}`);
    // B-44: nodes after a raise (grid, 60bb): the opener vs a 3-bet (4-bet to size), the 3-bettor vs a 4-bet.
    await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '60', exact: true }).click();
    await page.locator('.pf-node-group:not([open]) > summary', { hasText: 'Tình huống khác' }).click();
    await page.getByRole('radio', { name: 'Gặp 3-bet', exact: true }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' });
    await page.getByLabel('Người 3-bet', { exact: true }).selectOption({ label: 'BTN' });
    await page.waitForFunction(() => /^UTG vs BTN 3-bet/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    await pfIdle();
    const lg3 = await legend();
    rec('preflop B-44: UTG vs BTN 3-bet 6bb at 60bb from the grid, legend 4-bet 15bb, shares of the hands that get here',
      /^UTG vs BTN 3-bet 6bb — 60bb — chipEV/.test(await pfTitle()) && /4-bet 15bb/.test(lg3) && (await page.locator('.pf-grid .pf-cell').count()) === 169
      && /^UTG đến đây với [\d.]+% số tay \(open raise\)\. Trong các tay đó: Defend/.test((await page.locator('.pf-summary').textContent()).trim()) && (await pfSource()) === 'Dữ liệu tính sẵn',
      `${await pfTitle()} | ${lg3}`);
    // QA B-44a U-1 / U-2: unreached classes are hatched without bars, with a legend entry.
    rec('preflop B-44a: unreached cells .pf-away (no bars), legend "Không đến được"',
      (await page.locator('.pf-grid .pf-cell.pf-away').count()) > 0 && (await page.locator('.pf-grid .pf-cell.pf-away .pf-bars > span').count()) === 0
      && /Không đến được/.test(lg3), `${await page.locator('.pf-grid .pf-cell.pf-away').count()} away`);
    await page.getByRole('radio', { name: 'Gặp 4-bet', exact: true }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
    await page.getByLabel('Người 4-bet', { exact: true }).selectOption({ label: 'UTG' });
    await page.waitForFunction(() => /^BTN vs UTG 4-bet/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    await pfIdle();
    rec('preflop B-44: BTN vs UTG 4-bet 15bb, legend Fold / Call / All-in', /^BTN vs UTG 4-bet 15bb — 60bb/.test(await pfTitle()) && /Call/.test(await legend()) && /All-in 60bb/.test(await legend()),
      `${await pfTitle()} | ${await legend()}`);
    await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '20', exact: true }).click();
    await page.waitForSelector('.pf-missing', { timeout: 60000 });
    rec('preflop B-44: 20bb has no 4-bet to size → message pointing to "Gặp 4-bet shove"', /Gặp 4-bet shove/.test(await page.locator('.pf-missing').textContent()));
    // QA B-44a U-3: the notice sits in the spot panel and its button switches to the node it names.
    await page.locator('.pfs-spot .pf-missing').getByRole('button', { name: 'Xem “Gặp 4-bet shove”' }).click();
    await page.waitForFunction(() => /^BTN vs UTG 4-bet shove/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    rec('preflop B-44a: "Xem “Gặp 4-bet shove”" switches node (BTN vs UTG 4-bet shove, villain select "Người 4-bet shove")',
      (await page.getByRole('radio', { name: 'Gặp 4-bet shove', exact: true }).isChecked()) && (await page.getByLabel('Người 4-bet shove', { exact: true }).count()) === 1, await pfTitle());
    await page.getByRole('radio', { name: 'Open (RFI)' }).check();
    await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '25', exact: true }).click();
    // B-44b: ICM on demand (default settings: mid stage, payouts) — title "— ICM", comparison line, chipEV column.
    await page.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
    await pfIdle();
    await page.getByRole('radio', { name: /^ICM/ }).check();
    await page.waitForFunction(() => /— ICM/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 120000 });
    await pfIdle();
    await page.locator('.pf-grid .pf-cell', { has: page.locator('.pf-hand', { hasText: /^A5s$/ }) }).hover();
    const cmpText = (await page.locator('.pf-compare').textContent()).trim();
    rec('preflop B-44b: ICM answer (BTN RFI 25bb) with "chipEV → ICM" line, ICM situation and a "Tần suất chipEV" column', /^BTN open \(RFI\) — 25bb — ICM/.test(await pfTitle())
      && /^chipEV → ICM: Raise [\d.]+% → [\d.]+%/.test(cmpText) && (await page.locator('.pf-detail thead th').allTextContents()).includes('Tần suất chipEV')
      && /^ICM · .*còn [\d,]+\/[\d,]+ người/.test((await page.locator('.pf-icm-situation').textContent()).trim())
      && (await pfSource()) === 'Giải trực tiếp' && /bb tương đương \(ICM\)/.test(await page.locator('.pf-footer').textContent()), `${await pfTitle()} | ${cmpText}`);
    // QA B-44b U-1: moved classes carry a corner flag drawn above the bars (::after), as many as the line counts.
    const movedN = +(cmpText.match(/(\d+) loại tay đổi/) || [0, 0])[1];
    const flags = await page.locator('.pf-grid .pf-cell.pf-moved').evaluateAll((els) => els.map((e) => getComputedStyle(e, '::after').content));
    rec('preflop B-44b: moved cells show the corner flag (::after) and match the comparison line', movedN > 0 && flags.length === movedN && flags.every((c) => c && c !== 'none'),
      `line ${movedN}, cells ${flags.length}, content ${flags[0]}`);
    await page.getByRole('radio', { name: 'chipEV', exact: true }).check();
    await page.waitForFunction(() => /— chipEV/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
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

  // ---------------- Sau flop ----------------
  await tab(page, 'Postflop');
  await page.waitForSelector('.pft-table', { timeout: 30000 });
  const flopsShown = await page.locator('.pft-flops li').count();
  await page.locator('.pft-flops button').first().click();
  await page.waitForSelector('.pfl-grid', { timeout: 30000 });
  await page.locator('button.pfl-act', { hasText: 'Check' }).first().click();
  rec('postflop: report of 30 flops, a flop opens and its line goes on', flopsShown === 30 && /^Lượt BTN/.test(await page.locator('.pft-hand h3').innerText()), `${flopsShown}`);
  await page.goBack();
  rec('postflop: Back returns to the report', await page.locator('.pft-table').isVisible());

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
  {
    await page.getByLabel('Giá buy-in, để xem $EV ra tiền').fill('10');
    const head = await page.locator('.icm-seats thead').textContent();
    rec('icm: everyone left at the table → chip chop beside $EV, in money with a buy-in price', /\$EV \(tiền\)/.test(head) && /Chia theo chip \(tiền\)/.test(head), head);
  }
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
  // B-18: a very large field is exact (no simplified-field label) and quick.
  {
    await page.getByLabel('Số người còn lại').fill('900');
    await waitIcm();
    const txt = await page.locator('.icm-table').textContent();
    rec('icm: large field computed without a simplified field', (await icmRows.count()) >= 8 && !/xấp xỉ|gộp/.test(txt), txt.slice(-160));
  }

  // Tab switching back and forth keeps app alive
  for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'Postflop', 'ICM', 'Hands', 'Trainer']) await tab(page, t);
  rec('tabs: switching all tabs no crash', (await page.locator('h2').count()) === 1);

  // Phase 7: Hands tab reads a pasted PokerStars hand and scores the hero's preflop decision.
  {
    const fs = require('fs');
    const hh = fs.readFileSync(require('path').join(__dirname, '../../tests/fixtures/hh/ps-bbante.txt'), 'utf8')
      .replace('Seat 5: Hero (21600 in chips)', 'Seat 5: Hero (12000 in chips)')
      .replace('Hero: raises 1200 to 2400', 'Hero: raises 10800 to 12000 and is all-in').replace('[7s 7c]', '[3s 2c]');
    await tab(page, 'Hands');
    await page.getByRole('button', { name: 'Xem thử 3 hand mẫu' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.hh-table tbody .dr-grade').length === 3, null, { timeout: 60000 }).catch(() => {});
    const sample = await page.locator('.hh-table tbody tr').allInnerTexts();
    rec('hands: the sample hands are scored at once, not offered for the plan', sample.length === 3 && (await page.locator('.hh-table .dr-grade').count()) === 3 && (await page.locator('.hh-plan').count()) === 0, sample.join(' | ').replace(/\s+/g, ' '));
    await page.getByRole('button', { name: 'Đổi file / nội dung' }).click();
    await page.getByLabel('Nội dung lịch sử hand').fill(hh);
    const parsedLine = await page.getByText(/Đọc được 1 hand/).innerText().catch(() => '');
    await page.getByRole('button', { name: /Phân tích 1 quyết định/ }).click();
    const row = page.locator('.hh-table tbody tr').first();
    await row.locator('.dr-grade').waitFor({ timeout: 60000 }).catch(() => {});
    const rowText = await row.innerText().catch(() => '');
    rec('hands: paste a hand → its 10bb BTN 32o shove is scored push/fold (Fold best, an error grade)', /Đọc được 1 hand · 1 quyết định/.test(parsedLine) && /Shove\s+Fold/.test(rowText) && /Hơi lệch|Sai/.test(rowText) && /Push\/fold/.test(rowText), `${parsedLine} | ${rowText.replace(/\s+/g, ' ')}`);
    await tab(page, 'Trainer');
  }

  // B-67: no cash copy left on any tab (default settings, drawer closed). A seat's stack of 100bb on a
  // drill table ("SB 100bb"; drawFieldStacks clamps at the 100bb cap, so it is common) is a tournament stack, not cash copy.
  const cashHits = [];
  for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'Postflop', 'ICM', 'Hands']) {
    await tab(page, t);
    await page.waitForTimeout(300);
    const txt = await page.evaluate(() => document.body.innerText);
    for (const re of [/(?<!min-)cash/i, /(?<!\b(?:UTG(?:\+\d)?|MP|LJ|HJ|CO|BTN|SB|BB)\s+(?:D\s+)?)100bb/, /6-max 100/, /không có ante/]) { const m = re.exec(txt); if (m) cashHits.push(`${t}: ${re} «${txt.slice(Math.max(0, m.index - 60), m.index + 20).replace(/\s+/g, ' ')}»`); }
  }
  rec('no cash copy on any tab', cashHits.length === 0, cashHits.join(' | '));

  // B-66 beginner mode (fresh context = no app data, so it is on): the Trainer intro shows; "Đã hiểu" hides it for good.
  {
    const ctx = await browser.newContext();
    const bp = await ctx.newPage();
    bp.on('pageerror', (e) => errors.push('pageerror (beginner): ' + e.message));
    bp.on('console', (m) => { if (m.type() === 'error') errors.push('console (beginner): ' + m.text()); });
    await bp.goto(BASE);
    await bp.waitForSelector('nav button');
    await tab(bp, 'Trainer');
    const intro = bp.locator('div.intro');
    await intro.waitFor();
    const shown = (await intro.count()) === 1 && /Mỗi ván là một tình huống giải đấu/.test(await intro.textContent());
    await bp.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    await bp.reload();
    await bp.waitForSelector('nav button');
    rec('intro: Trainer intro shown on a fresh load, "Đã hiểu" hides it after reload', shown && (await bp.locator('div.intro').count()) === 0);
    await bp.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    const dlg = bp.locator('dialog.gl');
    await dlg.waitFor({ timeout: 10000 });
    const h2 = await dlg.locator('h2').textContent();
    await bp.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    rec('header: "Thuật ngữ" button opens the dialog (h2 Thuật ngữ), Esc closes', h2 === 'Thuật ngữ' && (await dlg.count()) === 0, h2);
    await ctx.close();
  }

  rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  require('fs').writeFileSync(__dirname + '/smoke-results.json', JSON.stringify({ results, errors }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
