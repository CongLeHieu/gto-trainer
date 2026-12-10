// FIX-1 tester (docs/BACKLOG.md "Parallel package FIX-1"): header / nav redesign (B-70), empty states (B-74a) and the
// Preflop Study facing-node defaults (B-63), desktop 1280×800 + a 390×844 touch phone.
// Usage: node qa/scripts/fix1-tester.cjs [baseUrl] [authBuildUrl]
//   baseUrl: `npx vite preview --port 4173` (default). authBuildUrl (optional): a preview of a build made with a fake
//   VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, for the login popover checks; without it they are skipped with a note.
//   The fake URL MUST be https://fake-project.invalid (the signed-in step seeds the session under the key
//   sb-fake-project-auth-token and mocks /fake-project\.invalid\/rest\/v1\//; any other URL crashes that step), e.g.
//     VITE_SUPABASE_URL=https://fake-project.invalid VITE_SUPABASE_ANON_KEY=x npx vite build --outDir <dir>
//     npx vite preview --port 4179 --outDir <dir>
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const AUTH = process.argv[3] || '';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 240) : ''}`);
};
const skip = (name, why) => console.log(`SKIP  ${name}  -- ${why}`);
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold 8–9 người', 'ICM'];
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function newPage(browser, opts, url = BASE) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror (${opts.viewport.width}): ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console (${opts.viewport.width}): ${m.text()}`); });
  await page.goto(url);
  await page.waitForSelector('nav button');
  return { ctx, page };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const header = (page) => page.evaluate(() => ({
  h: Math.round(document.querySelector('header').getBoundingClientRect().height * 100) / 100,
  sw: document.documentElement.scrollWidth,
  tops: [...new Set([...document.querySelectorAll('nav[aria-label="Mục chính"] button')].map((b) => b.offsetTop))].length,
  navOverflowX: getComputedStyle(document.querySelector('header nav')).overflowX,
}));
const headerH = async (page) => (await header(page)).h;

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

/** Tabs through the header from the top; every focused control inside it shows a ≥ 2px ring (ux1-tester helper). */
async function headerRings(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('a.skip-link').focus(); }); // start at the top
  const seen = [];
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      return { inHeader: !!el.closest('header'), what: `${el.tagName} ${(el.textContent || '').trim().slice(0, 18)}`, w: parseFloat(s.outlineWidth), style: s.outlineStyle };
    });
    if (r.inHeader) seen.push(r);
    else if (seen.length) break;
  }
  const bad = seen.filter((r) => !(r.w >= 2 && r.style !== 'none'));
  return { seen, bad };
}

async function saveSettings(page) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
  await page.locator('header span.small.ok').waitFor({ timeout: 5000 });
}

async function desktop(browser) {
  const { ctx, page } = await newPage(browser, DESKTOP);
  // 1. Header (AC 19)
  const d = await header(page);
  rec('B-70 desktop: header one row ≤ 64px, the 6 tabs share one offsetTop', d.h <= 64 && d.tops === 1, JSON.stringify(d));
  rec('B-70: tab names, order, aria-current, nav[aria-label="Mục chính"] unchanged',
    (await page.locator('nav[aria-label="Mục chính"] button').allTextContents()).join('|') === TABS.join('|')
      && (await page.locator('nav[aria-label="Mục chính"] [aria-current="page"]').textContent()) === 'Trainer');
  rec('B-70: brand "♠ GTO Trainer" kept as text', (await page.locator('header h1').textContent()) === '♠ GTO Trainer');
  // Settings chip (AC 22): full summarize() text as textContent, title = full text.
  const chip = page.locator('button.settings-btn');
  const chipText = (await chip.textContent()).replace(/^⚙\s*/, '');
  rec('B-70: settings chip keeps the full summary, title holds it too', /GGPoker · 8-max · PKO · 1,000/.test(chipText) && (await chip.getAttribute('title')).includes(chipText), `${chipText} | ${await chip.getAttribute('title')}`);
  // Local mode chip (AC 21)
  const auth = await page.textContent('header');
  if (/Local mode/.test(auth)) {
    rec('B-70: local mode chip "Local mode", title "chưa cấu hình Supabase"', (await page.locator('header .hdr-chip').textContent()) === 'Local mode'
      && (await page.locator('header .hdr-chip').getAttribute('title')) === 'chưa cấu hình Supabase');
  }
  rec('B-70: header text still matches Local mode|Đăng nhập|Đăng xuất', /Local mode|Đăng nhập|Đăng xuất/.test(auth));
  for (const w of [901, 960]) {
    const tp = await browser.newPage({ viewport: { width: w, height: 800 } });
    await tp.goto(BASE);
    await tp.waitForSelector('nav button');
    const t = await toolsClear(tp);
    rec(`FIX-1 R-1 ${w}: long signed-in email (injected): tools clear of the nav, settings chip ≥ 40px, no overflow`, t.ok, JSON.stringify(t));
    await tp.close();
  }

  // Status toast (AC 20)
  const before = await headerH(page);
  await saveSettings(page);
  const status = page.locator('header span.small.ok');
  const after = await headerH(page);
  rec('B-70: save status "Đã lưu trên máy này" (header span.small.ok, role=status), header height Δ = 0',
    /Đã lưu trên máy này/.test(await status.textContent()) && (await status.getAttribute('role')) === 'status' && after === before, `before ${before} after ${after}`);
  rec('B-70: the status is absolutely positioned (a toast)', (await status.evaluate((e) => getComputedStyle(e).position)) === 'absolute');
  await page.waitForTimeout(6300);
  rec('B-70: the status disappears after 6 s', (await status.count()) === 0);
  await saveSettings(page);
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  rec('B-70: the status disappears on the next click', (await status.count()) === 0);

  // 4. Focus rings (AC 23)
  const rings = await headerRings(page);
  rec('B-70 / B-54: Tab through the header: every control has a ≥ 2px ring', rings.seen.length >= 7 && rings.bad.length === 0,
    rings.bad.length ? JSON.stringify(rings.bad) : rings.seen.map((r) => r.what).join(' | '));

  // 5. Equity (AC 25)
  await tab(page, 'Equity');
  const eqTexts = () => page.locator('.eq').allTextContents();
  const rowHs = () => page.locator('.eq-row').evaluateAll((rs) => rs.map((r) => r.getBoundingClientRect().height));
  const hBefore = await rowHs();
  rec('B-74: Equity rows show "—" before computing, no bar, hint shown', (await eqTexts()).every((t) => t === '—') && (await page.locator('.eq-bar').count()) === 0
    && (await page.locator('.eq-track').count()) === 2 && (await page.getByText('Nhập bài / range rồi bấm Tính equity').count()) === 1, (await eqTexts()).join(' / '));
  await page.getByRole('button', { name: 'Tính equity' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.eq-bar').length === 2, null, { timeout: 60000 });
  const eqs = await eqTexts();
  const widths = await page.locator('.eq-bar').evaluateAll((bs) => bs.map((b) => parseFloat(b.style.width)));
  rec('B-74: after computing: % in .eq, bar width = equity %', eqs.every((t) => /%$/.test(t)) && widths.every((w, i) => Math.abs(w - parseFloat(eqs[i])) < 0.06), `${eqs.join(' / ')} | ${widths.join(' / ')}`);
  rec('B-74: the hint disappears, no layout jump of the rows', (await page.getByText('Nhập bài / range rồi bấm Tính equity').count()) === 0
    && JSON.stringify(await rowHs()) === JSON.stringify(hBefore), `${hBefore} → ${await rowHs()}`);

  // 6. Ranges (AC 26)
  await tab(page, 'Ranges');
  if (await page.getByText('Đăng nhập để lưu range vào database.').count()) {
    skip('B-74: Ranges "Chưa có range đã lưu" / disabled "Lưu" title', 'local mode (not signed in): the saved-range list is not shown');
  } else {
    rec('B-74: Ranges disabled "Lưu" has title "Nhập tên range để lưu"', (await page.getByRole('button', { name: 'Lưu', exact: true }).getAttribute('title')) === 'Nhập tên range để lưu');
  }

  // 7. Nash chart placeholder (AC 27)
  await tab(page, 'Push/Fold 8–9 người');
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  await page.waitForSelector('.nc-grid', { timeout: 30000 });
  rec('B-74: shipped setup (BB ante 1bb): chart, no placeholder', (await page.locator('.nc-placeholder').count()) === 0);
  await page.locator('button.settings-btn').click();
  {
    const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await dlg.locator('label.field', { hasText: 'Mức ante (bb)' }).locator('input').fill('0.5');
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await dlg.waitFor({ state: 'detached' });
  }
  const ph = page.locator('.nc-placeholder');
  rec('B-74: BB ante 0.5bb (not shipped): .nc-placeholder with 169 hand labels, aria-hidden, no .nc-grid',
    (await page.getByLabel('Ante').inputValue()) === 'bb:0.5' && (await ph.count()) === 1 && (await ph.locator('span').count()) === 169
      && (await ph.getAttribute('aria-hidden')) === 'true' && (await page.locator('.nc-grid').count()) === 0
      && (await ph.locator('span').first().textContent()) === 'AA' && (await ph.locator('.cell, button').count()) === 0);
  const cap = await page.locator('.nc-placeholder-caption').textContent();
  rec('B-74: caption "Chart sẽ hiện ở đây sau khi tính (≈ N giây)", below "Tính chart"', /^Chart sẽ hiện ở đây sau khi tính \(≈ \d+ giây\)$/.test(cap)
    && (await page.getByRole('button', { name: /Tính chart/ }).boundingBox()).y < (await ph.boundingBox()).y, cap);
  await page.getByLabel('Ante').selectOption('bb:1');
  await page.waitForSelector('.nc-grid', { timeout: 30000 });
  rec('B-74: back to a shipped ante → no placeholder', (await ph.count()) === 0);

  // 9. Console: every tab
  for (const t of TABS) { await tab(page, t); await page.waitForTimeout(300); }
  await ctx.close();
}

async function phone(browser) {
  const { ctx, page } = await newPage(browser, PHONE);
  // 1. Header (AC 18, 24)
  const m = await header(page);
  rec('B-70 phone 390: header ≤ 112px, 6 tabs on one line, no page overflow, strip overflow-x auto', m.h <= 112 && m.tops === 1 && m.sw <= 390 && m.navOverflowX === 'auto', JSON.stringify(m));
  rec('B-70 phone: brand smaller but shown', await page.locator('header h1').isVisible() && parseFloat(await page.locator('header h1').evaluate((e) => getComputedStyle(e).fontSize)) < 20);
  const chip = page.locator('button.settings-btn');
  rec('B-70 phone: settings chip ellipsised inside the viewport', (await chip.evaluate((e) => getComputedStyle(e).textOverflow)) === 'ellipsis'
    && (await chip.boundingBox()).x + (await chip.boundingBox()).width <= 390);
  const taps = await page.locator('header button').evaluateAll((bs) => bs.filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height));
  rec('B-70 phone: header tap targets ≥ 40px tall (coarse pointer)', taps.every((h) => h >= 40), taps.join(','));
  const before = await headerH(page);
  await saveSettings(page);
  rec('B-70 phone: header height Δ = 0 with the save status', (await headerH(page)) === before, `${before} → ${await headerH(page)}`);
  await page.locator('main').click({ position: { x: 5, y: 5 } });

  // 2. Tab strip: the active tab is scrolled into the strip, the page does not scroll (AC 18)
  await page.evaluate(() => window.scrollTo(0, 0));
  const bad = [];
  // Every click changes the tab, alternately from the far side of the strip: ICM, Trainer, Push/Fold, Study, Equity, Ranges.
  for (const [i, toEnd] of [[5, false], [0, true], [4, false], [1, true], [3, false], [2, true]]) {
    const t = TABS[i];
    const r = await page.evaluate(async ([idx, toEnd]) => {
      const nav = document.querySelector('header nav');
      nav.scrollLeft = toEnd ? nav.scrollWidth : 0; // start from the far side
      const y = window.scrollY;
      nav.querySelectorAll('button')[idx].click();
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const n = nav.getBoundingClientRect(), b = nav.querySelector('[aria-current="page"]').getBoundingClientRect();
      return { inside: b.left >= n.left - 0.5 && b.right <= n.right + 0.5, dy: window.scrollY - y, scroll: nav.scrollWidth > nav.clientWidth };
    }, [i, toEnd]);
    if (!r.inside || r.dy !== 0) bad.push({ t, ...r });
    await page.waitForTimeout(200);
  }
  rec('B-70 phone: each of the 6 tabs, when active, is fully inside the strip; window.scrollY unchanged', bad.length === 0, JSON.stringify(bad));
  const fade = await page.locator('header nav').evaluate((e) => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage);
  rec('B-70 phone: right-edge fade on the strip', /linear-gradient/.test(fade), fade);

  // 9. Console: every tab
  for (const t of TABS) { await tab(page, t); await page.waitForTimeout(300); }
  await ctx.close();
}

/** 8. Preflop Study facing-node defaults (AC 13–16), 8-max BB ante 25bb. */
async function preflop(browser) {
  const pfIdle = (page) => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results')
    && !document.querySelector('.pfs-results .warn'), null, { timeout: 120000 });
  const title = async (page) => (await page.locator('h3.pf-title').textContent()).trim();
  const open = async () => {
    const { ctx, page } = await newPage(browser, DESKTOP);
    await tab(page, 'Study');
    await page.getByRole('button', { name: 'Preflop 15–60bb (xấp xỉ)' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
    await pfIdle(page);
    return { ctx, page };
  };
  let { ctx, page } = await open();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' });
  await pfIdle(page);
  rec('B-63: RFI with hero UTG', /^UTG open \(RFI\) — 25bb/.test(await title(page)) && (await page.locator('.pf-hero-note').count()) === 0, await title(page));
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await pfIdle(page);
  const note = page.locator('.pf-hero-note');
  rec('B-63: then "Gặp open raise" → BB vs BTN open 2bb — 25bb', /^BB vs BTN open 2bb — 25bb/.test(await title(page)), await title(page));
  rec('B-63: hero select shows BB, note "UTG không gặp open → BB"', (await page.getByLabel('Vị trí hero').locator('option:checked').textContent()) === 'BB'
    && (await note.count()) === 1 && (await note.textContent()) === 'UTG không gặp open → BB', (await note.count()) ? await note.textContent() : 'no note');
  await page.getByRole('radio', { name: 'Gặp open all-in' }).check();
  await pfIdle(page);
  rec('B-63: then "Gặp open all-in" → BB vs SB all-in, no "tình huống hiếm" notice', /^BB vs SB all-in — 25bb/.test(await title(page))
    && (await page.locator('.st-rare').count()) === 0 && (await page.locator('.pf-grid .pf-cell').count()) === 169, await title(page));
  rec('P-6: footer "khi fold tới SB"', /\/ khi fold tới SB /.test(await page.locator('.pf-footer').textContent()), await page.locator('.pf-footer').textContent());
  await ctx.close();

  ({ ctx, page } = await open());
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await pfIdle(page);
  rec('B-63: default settings (BTN hero) + "Gặp open raise" → BTN vs CO, no note', /^BTN vs CO open 2bb — 25bb/.test(await title(page)) && (await page.locator('.pf-hero-note').count()) === 0, await title(page));
  await ctx.close();
}

/** 3. Login popover (AC 21) on a build with a (fake) Supabase configured. */
async function login(browser) {
  if (!AUTH) {
    skip('B-70: login popover (toggle, Esc, outside click, focus return, getByLabel("Email"))', 'local-mode build: pass a fake-Supabase build URL as the 2nd argument');
    return;
  }
  for (const opts of [DESKTOP, PHONE]) {
    const w = opts.viewport.width;
    const { ctx, page } = await newPage(browser, opts, AUTH);
    await page.route(/supabase|\.invalid/, (r) => r.abort());
    const btn = page.locator('header .hdr-auth > button');
    const pop = page.locator('#auth-popover');
    rec(`B-70 ${w}: signed out: one "Đăng nhập" button with aria-expanded=false / aria-controls, popover hidden, form in the DOM`,
      (await btn.textContent()) === 'Đăng nhập' && (await btn.getAttribute('aria-expanded')) === 'false' && (await btn.getAttribute('aria-controls')) === 'auth-popover'
        && !(await pop.isVisible()) && (await page.locator('header input[type=email]').count()) === 1 && (await page.getByLabel('Email').count()) === 1
        && /Đăng nhập/.test(await page.textContent('header')));
    const h0 = await headerH(page);
    await btn.click();
    rec(`B-70 ${w}: click opens the popover (aria-expanded=true), focus in the email field, header height unchanged`,
      (await btn.getAttribute('aria-expanded')) === 'true' && await pop.isVisible() && (await page.evaluate(() => document.activeElement.id)) === 'auth-email'
        && (await headerH(page)) === h0);
    const pb = await pop.boundingBox();
    rec(`B-70 ${w}: popover inside the viewport`, pb.x >= 0 && pb.x + pb.width <= w + 0.5, JSON.stringify(pb));
    await page.keyboard.press('Escape');
    rec(`B-70 ${w}: Esc closes, focus back on the button`, !(await pop.isVisible()) && (await page.evaluate(() => document.activeElement.getAttribute('aria-controls'))) === 'auth-popover');
    await btn.click();
    await page.locator('header h1').click(); // outside, not focusable
    await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 2000 }).catch(() => {});
    rec(`B-70 ${w}: outside click closes, focus back on the button`, !(await pop.isVisible()) && (await page.evaluate(() => document.activeElement.getAttribute('aria-controls'))) === 'auth-popover');
    await btn.click();
    await btn.click();
    rec(`B-70 ${w}: the button toggles the popover`, !(await pop.isVisible()) && (await btn.getAttribute('aria-expanded')) === 'false');
    // FIX-1 R-3: Tab out of the popover closes it without moving focus; a later Esc does not pull focus back.
    await btn.click();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    const outside = await page.evaluate(() => !document.activeElement.closest('.hdr-auth') && document.activeElement !== document.body);
    rec(`FIX-1 R-3 ${w}: Tab out of the popover closes it, focus stays outside`, outside && !(await pop.isVisible()) && (await btn.getAttribute('aria-expanded')) === 'false');
    const before = await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80));
    await page.keyboard.press('Escape');
    rec(`FIX-1 R-3 ${w}: a later Esc leaves focus where it is`, (await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80))) === before);
    // FIX-1 R-2: the settings dialog closes the popover (programmatic click: no pointerdown / focus change first).
    await btn.click();
    await page.evaluate(() => document.querySelector('button.settings-btn').click());
    const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await dlg.waitFor();
    const z = await page.evaluate(() => getComputedStyle(document.querySelector('.hdr-popover')).zIndex);
    rec(`FIX-1 R-2 ${w}: opening the settings dialog closes the popover; header layers (z ${z}) below the drawer backdrop`,
      !(await pop.isVisible()) && Number(z) < Number(await page.evaluate(() => getComputedStyle(document.querySelector('.drawer-backdrop')).zIndex)));
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    // FIX-1 R-6: a sign-in result that arrives after the popover was closed reopens it (focus not taken).
    await page.unroute(/supabase|\.invalid/);
    await page.route(/supabase|\.invalid/, (r) => setTimeout(() => r.abort().catch(() => {}), 600));
    const errCount = errors.length;
    await btn.click();
    await page.locator('#auth-email').fill('a@example.com');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    const closedFirst = !(await pop.isVisible());
    await page.locator('#auth-popover [role=status]').waitFor({ timeout: 5000 }).catch(() => {});
    rec(`FIX-1 R-6 ${w}: closed before the result → reopened with the message, focus stays on the button`,
      closedFirst && await pop.isVisible() && /Lỗi đăng nhập|fetch/i.test(await pop.textContent())
        && (await page.evaluate(() => document.activeElement.getAttribute('aria-controls'))) === 'auth-popover');
    // The aborted OTP request is logged as a failed resource load: expected here, not a page error.
    errors.splice(errCount, errors.length, ...errors.slice(errCount).filter((e) => !/Failed to load resource: net::ERR_FAILED/.test(e)));
    await page.locator('header h1').click();
    await page.unroute(/supabase|\.invalid/);
    await page.route(/supabase|\.invalid/, (r) => r.abort());
    if (w > 400) {
      const rings = await headerRings(page);
      rec('B-70: Tab through the header (Supabase build): every control has a ≥ 2px ring, incl. "Đăng nhập"',
        rings.bad.length === 0 && rings.seen.some((r) => /Đăng nhập/.test(r.what)), rings.bad.length ? JSON.stringify(rings.bad) : rings.seen.map((r) => r.what).join(' | '));
    }
    await ctx.close();
  }
}

/**
 * Signed in (fake session in localStorage, Supabase REST answered with empty lists): the truncated email + Đăng xuất
 * (AC 21) and the Ranges empty state (AC 26).
 */
async function signedIn(browser) {
  if (!AUTH) {
    skip('B-70 / B-74: signed-in header and Ranges empty state', 'local-mode build: pass a fake-Supabase build URL as the 2nd argument');
    return;
  }
  const email = 'a-very-long-address-for-the-header@example.com';
  const ctx = await browser.newContext({ ...PHONE });
  const now = Math.floor(Date.now() / 1000);
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  await ctx.addInitScript(([key, session]) => localStorage.setItem(key, session),
    ['sb-fake-project-auth-token', JSON.stringify({ access_token: 'x.e30.x', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r', user })]);
  await ctx.route(/fake-project\.invalid\/rest\/v1\//, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().method() === 'GET' ? '[]' : '' }));
  await ctx.route(/fake-project\.invalid\/auth\//, (r) => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(AUTH);
  await page.waitForSelector('header .hdr-email', { timeout: 10000 });
  const em = page.locator('header .hdr-email');
  const box = await em.boundingBox();
  rec('B-70 phone signed in: email truncated with an ellipsis (title = full email) + "Đăng xuất", no page overflow',
    (await em.getAttribute('title')) === email && (await em.evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === 'ellipsis'))
      && (await page.getByRole('button', { name: 'Đăng xuất' }).count()) === 1 && box.x + box.width <= 390
      && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390 && (await headerH(page)) <= 112, `header ${await headerH(page)}px`);
  await tab(page, 'Ranges');
  await page.getByText('Chưa có range đã lưu').waitFor({ timeout: 10000 });
  const save = page.getByRole('button', { name: 'Lưu', exact: true });
  rec('B-74: signed in, no saved range → "Chưa có range đã lưu"; disabled "Lưu" title "Nhập tên range để lưu"',
    (await save.isDisabled()) && (await save.getAttribute('title')) === 'Nhập tên range để lưu');
  await page.getByPlaceholder('Tên range').fill('x');
  rec('B-74: with a name, "Lưu" is enabled and has no title', (await save.isEnabled()) && (await save.getAttribute('title')) === null);
  // FIX-1 R-4: an account save error is a .warn toast that stays (click elsewhere / 6 s) until "×".
  await ctx.unroute(/fake-project\.invalid\/rest\/v1\//);
  await ctx.route(/fake-project\.invalid\/rest\/v1\//, (r) => r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    : r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }));
  await page.locator('button.settings-btn').click();
  const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await dlg.waitFor({ state: 'detached' });
  const warnToast = page.locator('header .hdr-toast.warn');
  await warnToast.waitFor({ timeout: 5000 }).catch(() => {});
  await warnToast.click().catch(() => {});
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(6300);
  const kept = (await warnToast.count()) === 1 && /lỗi lưu lên tài khoản/.test(await warnToast.textContent());
  await warnToast.getByRole('button', { name: 'Đóng thông báo' }).click().catch(() => {});
  rec('FIX-1 R-4: account save error = .warn toast, survives clicks and 6 s, closed by "Đóng thông báo"', kept && (await warnToast.count()) === 0);
  await page.setViewportSize({ width: 960, height: 800 });
  const t = await toolsClear(page);
  rec('FIX-1 R-1 960 signed in (real session): tools clear of the nav, settings chip ≥ 40px, no overflow', t.ok && !!t.userRight, JSON.stringify(t));
  rec('signed-in page: no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await desktop(browser);
    await phone(browser);
    await preflop(browser);
    await login(browser);
    await signedIn(browser);
  } catch (e) {
    rec('tester crashed', false, e.stack);
  }
  rec('no console / page errors (both sizes, every tab)', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
