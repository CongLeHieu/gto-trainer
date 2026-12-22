// B-66 tester exploration (QA round B-66), beyond b66-tester.cjs: every marked term in every reachable state opens the
// right definition; keyboard-only path (Tab into / out of the popover); roles / names; placement near edges and in a
// scrolled table; touch at 390; intros reset; glossary search edge queries; timebank while the dialog is open; chunk
// failure; returning-device edge cases; console errors.
// Usage: node qa/scripts/b66-tester-explore.cjs [baseUrl]   (default http://localhost:4173/)
const { readFileSync } = require('fs');
const { join } = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass === 'info' ? 'INFO' : pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const info = (name, detail) => rec(name, 'info', detail);

// Glossary ids → term / def, and visible Term text → id, both from the sources.
const GLOSS = readFileSync(join(__dirname, '../../src/lib/glossary.ts'), 'utf8');
const ENTRY = {};
for (const m of GLOSS.matchAll(/e\('([a-z-]+)', '([^']+)',[^\n]*\n\s*'([^']+)'/g)) ENTRY[m[1]] = { term: m[2], def: m[3] };
const TEXT2ID = {};
for (const f of ['DrillStatsLine', 'DrillFeedback', 'StudyTab', 'MultiPushFold', 'IcmTab', 'PreflopStudy', 'SolverTab', 'TabIntro']) {
  const src = readFileSync(join(__dirname, `../../src/components/${f}.tsx`), 'utf8');
  for (const m of src.matchAll(/<Term id="([a-z-]+)">([^<]+)<\/Term>/g)) TEXT2ID[m[2]] = m[1];
}

const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const pop = (page) => page.locator('.term-pop');

async function newCtx(browser, { viewport = { width: 1280, height: 800 }, touch = false, init = null } = {}) {
  const ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${viewport.width} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load resource|Failed to fetch dynamically/.test(m.text())) errors.push(`${viewport.width} console: ${m.text()}`); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return { ctx, page };
}

/** Opens every visible term button in `main` (click, or tap), checks title + def, Esc, focus back. Returns texts seen. */
async function checkTerms(page, where, how = 'click') {
  const seen = [];
  const n = await page.locator('button.term:visible').count();
  for (let i = 0; i < n; i++) {
    const t = page.locator('button.term:visible').nth(i);
    const text = await t.textContent();
    const id = TEXT2ID[text];
    await t.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250); // let the scroll event pass (a page scroll closes an open popover)
    if (how === 'tap') await t.tap(); else await t.click();
    await page.locator('.term-pop p').first().waitFor({ timeout: 10000 });
    const got = await page.evaluate(() => ({ title: document.getElementById('term-pop-t')?.textContent, def: document.querySelector('.term-pop p')?.textContent, n: document.querySelectorAll('.term-pop').length }));
    const ok = id && ENTRY[id] && got.title === ENTRY[id].term && got.def === ENTRY[id].def && got.n === 1;
    rec(`${where}: "${text}" → ${id} definition`, ok, ok ? '' : JSON.stringify({ id, got: got.title }));
    if (how === 'tap') {
      await page.getByRole('button', { name: 'Đóng', exact: true }).tap();
    } else {
      await page.keyboard.press('Escape');
      const back = await page.evaluate(() => document.activeElement?.textContent);
      if (back !== text) rec(`${where}: Esc returns focus to "${text}"`, false, back);
    }
    await pop(page).waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    seen.push(text);
  }
  return seen;
}

(async () => {
  const browser = await chromium.launch();
  const allSeen = new Set();

  // ---------------- 1. Every term in every reachable state (fresh device, 1280) ----------------
  {
    const { ctx, page } = await newCtx(browser);
    (await checkTerms(page, 'Trainer landing')).forEach((x) => allSeen.add(x));
    // ICM drill at the bubble: answer one hand → Best/Correct, % pool, bb tương đương.
    await page.selectOption('select[aria-label="Độ khó"]', 'custom');
    await page.locator('summary', { hasText: 'Cấu hình' }).first().click().catch(() => {});
    await page.selectOption('select[aria-label="Giai đoạn"]', 'bubble');
    await page.selectOption('select[aria-label="Mô hình EV"]', 'icm');
    await page.locator('button.dr-start').click();
    await page.waitForSelector('.dr-spot', { timeout: 60000 });
    await page.locator('body').click({ position: { x: 3, y: 3 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback', { timeout: 30000 });
    (await checkTerms(page, 'Trainer after an ICM answer')).forEach((x) => allSeen.add(x));

    await tab(page, 'Study');
    await page.waitForTimeout(500);
    await page.getByText(/exploitability \d/).first().waitFor({ timeout: 120000 }).catch(() => {});
    (await checkTerms(page, 'Study chipEV')).forEach((x) => allSeen.add(x));
    await page.selectOption('main select[aria-label="Mô hình EV"]', 'icm');
    await page.getByRole('button', { name: /^Giải$/ }).first().click().catch(() => {});
    await page.locator('button.term', { hasText: 'bb tương đương' }).first().waitFor({ timeout: 180000 }).catch(() => {});
    (await checkTerms(page, 'Study ICM')).forEach((x) => allSeen.add(x));
    await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
    await page.locator('button.term', { hasText: 'Risk premium' }).first().waitFor({ timeout: 180000 }).catch(() => {});
    (await checkTerms(page, 'Study chipEV ↔ ICM')).forEach((x) => allSeen.add(x));
    await page.getByRole('button', { name: 'Một lời giải' }).click();
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.locator('.pf-grid .pf-cell').first().waitFor({ timeout: 120000 });
    (await checkTerms(page, 'Study preflop')).forEach((x) => allSeen.add(x));

    await tab(page, 'Push/Fold');
    await page.getByRole('button', { name: /^Nhiều người/ }).click();
    await page.getByRole('button', { name: 'Giải', exact: true }).first().click();
    await page.locator('button.term', { hasText: 'P(được fold tới)' }).waitFor({ timeout: 180000 });
    (await checkTerms(page, 'Push/Fold multi solved')).forEach((x) => allSeen.add(x));
    await page.getByRole('button', { name: 'Heads-up (HU)', exact: true }).click();
    await page.locator('button.term', { hasText: 'Stack hiệu dụng' }).waitFor();
    (await checkTerms(page, 'Push/Fold HU')).forEach((x) => allSeen.add(x));
    // The term inside <label for="hu-stack">: the slider's accessible name and what a click on the label text does.
    const lab = await page.evaluate(() => {
      const r = document.getElementById('hu-stack');
      return { labelHasButton: !!r.labels?.[0]?.querySelector('button.term') };
    });
    const sliderName = await page.locator('#hu-stack').evaluate((e) => e.labels[0].textContent);
    info('HU: Stack hiệu dụng term sits inside <label for="hu-stack">', JSON.stringify({ ...lab, sliderName }));

    await tab(page, 'ICM');
    await page.locator('.bf-panel h3').waitFor({ timeout: 30000 });
    (await checkTerms(page, 'ICM')).forEach((x) => allSeen.add(x));
    for (const t of ['Ranges', 'Equity']) { await tab(page, t); await page.waitForTimeout(400); (await checkTerms(page, t)).forEach((x) => allSeen.add(x)); }
    const missing = Object.keys(TEXT2ID).filter((x) => !allSeen.has(x));
    rec('every marked term text was reached and checked at least once', missing.length === 0, `seen ${allSeen.size}/${Object.keys(TEXT2ID).length}; missing: ${missing.join(', ')}`);

    // Placement: the "% pool" header term in the ICM seats table and the BF heading (right side / table header).
    await tab(page, 'ICM');
    await page.locator('button.term', { hasText: '% pool' }).click();
    await page.locator('.term-pop p').waitFor();
    const pl = await page.evaluate(() => {
      const p = document.querySelector('.term-pop').getBoundingClientRect();
      const t = [...document.querySelectorAll('button.term')].find((x) => x.textContent === '% pool').getBoundingClientRect();
      return { pl: Math.round(p.left), pr: Math.round(p.right), pt: Math.round(p.top), pb: Math.round(p.bottom), tb: Math.round(t.bottom), tt: Math.round(t.top), vw: innerWidth, vh: innerHeight };
    });
    rec('1280 ICM "% pool" popover in viewport and adjacent to its trigger', pl.pl >= 12 && pl.pr <= pl.vw - 12 && pl.pt >= 0 && pl.pb <= pl.vh && (pl.pt - pl.tb >= 0 && pl.pt - pl.tb <= 8 || pl.tt - pl.pb >= 0 && pl.tt - pl.pb <= 8), JSON.stringify(pl));
    await page.keyboard.press('Escape');
    // Resize closes; page scroll closes.
    await page.locator('button.term', { hasText: 'FGS' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
    await page.locator('button.term', { hasText: 'FGS' }).click();
    await page.locator('.term-pop p').waitFor();
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForTimeout(150);
    rec('a window resize closes the popover', (await pop(page).count()) === 0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('button.term', { hasText: 'FGS' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
    await page.locator('button.term', { hasText: 'FGS' }).click();
    await page.locator('.term-pop p').waitFor();
    await page.mouse.wheel(0, -200); // the FGS term is near the page bottom: scroll up
    await page.waitForTimeout(250);
    rec('a page scroll closes the popover', (await pop(page).count()) === 0);
    if (await pop(page).count()) await page.keyboard.press('Escape');
    // Tab switch while open (Term unmounts).
    await page.locator('button.term', { hasText: 'FGS' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
    await page.locator('button.term', { hasText: 'FGS' }).click();
    await page.locator('.term-pop p').waitFor();
    await page.locator('nav button', { hasText: 'Equity' }).click();
    await page.waitForTimeout(150);
    rec('switching tabs closes the popover', (await pop(page).count()) === 0);
    // Popover → "Xem trong Thuật ngữ" → Esc returns focus to the trigger.
    await tab(page, 'ICM');
    await page.locator('.bf-panel h3').waitFor({ timeout: 30000 }); await page.waitForTimeout(1000);
    await page.locator('button.term', { hasText: 'FGS' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
    await page.locator('button.term', { hasText: 'FGS' }).click();
    await page.getByRole('button', { name: 'Xem trong Thuật ngữ' }).click();
    await page.locator('dialog.gl[open]').waitFor();
    await page.waitForTimeout(200);
    const atFgs = await page.evaluate(() => document.activeElement?.id);
    await page.keyboard.press('Escape');
    await page.locator('dialog.gl').waitFor({ state: 'detached' });
    rec('deep link focuses g-fgs; Esc closes the dialog and focus returns to the FGS term', atFgs === 'g-fgs' && (await page.evaluate(() => document.activeElement?.textContent)) === 'FGS', atFgs);
    // Opening "?" while a popover is open (pointerdown outside): one surface at a time.
    await page.locator('button.term', { hasText: 'FGS' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
    await page.locator('button.term', { hasText: 'FGS' }).click();
    await page.locator('.term-pop p').waitFor();
    await page.locator('.hdr-help').click();
    await page.locator('dialog.gl[open]').waitFor();
    rec('opening "Thuật ngữ" closes an open popover', (await pop(page).count()) === 0);
    await page.keyboard.press('Escape');
    await ctx.close();
  }

  // ---------------- 2. Keyboard only + roles / names ----------------
  {
    const { ctx, page } = await newCtx(browser);
    const act = () => page.evaluate(() => { const a = document.activeElement; return { tag: a?.tagName, text: (a?.textContent || '').trim().slice(0, 40), cls: a?.className || '', label: a?.getAttribute?.('aria-label') || '' }; });
    let steps = 0, a;
    do { await page.keyboard.press('Tab'); a = await act(); steps++; } while (!(a.cls.includes('term') && a.text === 'EV mất') && steps < 40);
    rec('keyboard: Tab reaches the intro term "EV mất"', a.text === 'EV mất', `${steps} Tab presses`);
    const order = [];
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); order.push((await act()).text); }
    info('keyboard: Tab order after "EV mất"', order.join(' → '));
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
    rec('keyboard: back on "EV mất"', (await act()).text === 'EV mất');
    await page.keyboard.press('Enter');
    await page.locator('.term-pop p').waitFor();
    const snap = await page.locator('.term-pop').ariaSnapshot();
    rec('SR: popover is a dialog named after the term, with two buttons', /dialog "EV mất"/.test(snap) && /button "Xem trong Thuật ngữ"/.test(snap) && /button "Đóng"/.test(snap), snap.replace(/\n/g, ' | ').slice(0, 200));
    const trig = await page.evaluate(() => { const t = [...document.querySelectorAll('button.term')].find((x) => x.textContent === 'EV mất'); return { exp: t.getAttribute('aria-expanded'), ctl: t.getAttribute('aria-controls'), ctlExists: !!document.getElementById(t.getAttribute('aria-controls')), name: t.textContent }; });
    rec('SR: trigger aria-expanded=true, aria-controls → existing popover id', trig.exp === 'true' && trig.ctlExists, JSON.stringify(trig));
    rec('keyboard: focus in popover root on open', (await act()).cls.includes('term-pop'));
    await page.keyboard.press('Tab');
    const f1 = (await act()).text;
    await page.keyboard.press('Tab');
    const f2 = (await act()).text;
    rec('keyboard: Tab walks "Xem trong Thuật ngữ" → "Đóng" inside the popover', f1 === 'Xem trong Thuật ngữ' && f2 === 'Đóng', `${f1} → ${f2}`);
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    const after = await act();
    const closed = (await pop(page).count()) === 0;
    rec('keyboard: Tab past "Đóng" closes the popover', closed);
    rec('keyboard: focus after tabbing out of the popover lands next to the trigger (not lost at the end of the page)', !['BODY', undefined].includes(after.tag) && after.text !== '', JSON.stringify(after));
    if (!closed) {
      await page.keyboard.press('Escape');
      const escClosed = (await pop(page).count()) === 0;
      await page.keyboard.press('Tab');
      const next = await act();
      info('keyboard: after tabbing past "Đóng" (popover still open): Esc closes it? / next Tab goes to', JSON.stringify({ escClosed, next, popOpen: await pop(page).count() }));
      if (await pop(page).count()) { await page.locator('button.term', { hasText: 'EV mất' }).click(); }
    }
    // Shift+Tab from the popover root.
    await page.locator('button.term', { hasText: 'EV mất' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('.term-pop p').waitFor();
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(100);
    const back = await act();
    info('keyboard: Shift+Tab from the popover root goes to', JSON.stringify({ ...back, popOpen: (await pop(page).count()) }));
    // Dialog roles / names.
    await page.locator('.hdr-help').focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog.gl[open]').waitFor();
    const dsnap = await page.locator('dialog.gl').ariaSnapshot();
    rec('SR: dialog "Thuật ngữ", checkbox + searchbox named, h2/h3 headings', /dialog "Thuật ngữ"/.test(dsnap) && /checkbox "Chế độ người mới/.test(dsnap) && /searchbox "Tìm thuật ngữ"/.test(dsnap) && /heading "Chấm điểm drill" \[level=3\]/.test(dsnap), dsnap.split('\n').slice(0, 8).join(' | '));
    rec('keyboard: focus moves into the dialog on open', await page.evaluate(() => !!document.activeElement?.closest('dialog.gl')));
    // Tab cycles inside the modal dialog.
    let leaked = false;
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); if (!(await page.evaluate(() => !!document.activeElement?.closest('dialog.gl') || document.activeElement === document.body))) leaked = true; }
    rec('keyboard: Tab stays inside the modal dialog', !leaked);
    const hb = await page.evaluate(() => { const b = document.querySelector('.hdr-help'); return { name: b.getAttribute('aria-label'), haspopup: b.getAttribute('aria-haspopup') }; });
    info('SR: header button', JSON.stringify(hb));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // Intro landmark.
    const intro = await page.evaluate(() => { const a = document.querySelector('aside.intro'); return { role: a?.tagName, insideMain: !!a?.closest('main'), label: a?.getAttribute('aria-label') }; });
    info('SR: intro is an <aside> (complementary landmark) nested inside <main>', JSON.stringify(intro));
    await ctx.close();
  }

  // ---------------- 3. Touch at 390 (and 320), scrolled table, short viewport ----------------
  {
    const { ctx, page } = await newCtx(browser, { viewport: { width: 390, height: 844 }, touch: true });
    for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) {
      await tab(page, t);
      await page.waitForTimeout(t === 'ICM' ? 1500 : 600);
      const n = await page.locator('button.term:visible').count();
      let bad = [];
      for (let i = 0; i < n; i++) {
        const b = page.locator('button.term:visible').nth(i);
        await b.scrollIntoViewIfNeeded();
        await b.tap();
        await page.locator('.term-pop p').first().waitFor({ timeout: 10000 }).catch(() => {});
        const d = await page.evaluate(() => { const p = document.querySelector('.term-pop'); if (!p) return null; const r = p.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, sw: document.documentElement.scrollWidth }; });
        if (!d || d.l < 11.5 || d.r > 390 - 11.5 || d.t < 0 || d.b > 844 || d.sw > 390) bad.push(`${await b.textContent()} ${JSON.stringify(d)}`);
        await page.locator('.term-pop').getByRole('button', { name: 'Đóng', exact: true }).tap().catch(() => {});
      }
      rec(`390 touch ${t}: ${n} term(s) open inside the viewport (12px margins), no overflow`, bad.length === 0, bad.join('; '));
    }
    // A tap outside closes.
    await tab(page, 'ICM');
    await page.locator('button.term', { hasText: 'Malmuth–Harville' }).first().tap();
    await page.locator('.term-pop p').waitFor();
    await page.touchscreen.tap(200, 820);
    await page.waitForTimeout(150);
    rec('390 touch: a tap outside closes the popover', (await pop(page).count()) === 0);
    // The P(được fold tới) header in the horizontally scrolling results table.
    await tab(page, 'Push/Fold');
    await page.getByRole('button', { name: /^Nhiều người/ }).tap();
    await page.getByRole('button', { name: 'Giải', exact: true }).first().tap();
    const pft = page.locator('button.term', { hasText: 'P(được fold tới)' });
    await pft.waitFor({ timeout: 180000 });
    await pft.scrollIntoViewIfNeeded();
    const sx = await page.evaluate(() => { const s = document.querySelector('.pf-results .scroll-x'); return s ? { sw: s.scrollWidth, cw: s.clientWidth } : null; });
    await pft.tap();
    await page.locator('.term-pop p').waitFor();
    const before = await page.evaluate(() => ({ p: document.querySelector('.term-pop').getBoundingClientRect().left, t: [...document.querySelectorAll('button.term')].find((x) => x.textContent === 'P(được fold tới)').getBoundingClientRect().left }));
    await page.evaluate(() => { const s = document.querySelector('.pf-results .scroll-x'); s.scrollLeft += 150; s.dispatchEvent(new Event('scroll')); });
    await page.waitForTimeout(200);
    const afterS = await page.evaluate(() => ({ open: !!document.querySelector('.term-pop'), p: document.querySelector('.term-pop')?.getBoundingClientRect().left, t: [...document.querySelectorAll('button.term')].find((x) => x.textContent === 'P(được fold tới)').getBoundingClientRect().left }));
    rec('390: scrolling the results table sideways closes the popover or keeps it with its trigger', !afterS.open || Math.abs((afterS.t - before.t) - (afterS.p - before.p)) < 2 || sx.sw <= sx.cw,
      JSON.stringify({ table: sx, before, after: afterS }));
    if (afterS.open) await page.locator('.term-pop').getByRole('button', { name: 'Đóng', exact: true }).tap();
    // The dialog at 390.
    await page.locator('.hdr-help').tap();
    await page.locator('dialog.gl[open]').waitFor();
    const dl = await page.evaluate(() => { const d = document.querySelector('dialog.gl').getBoundingClientRect(); return { w: Math.round(d.width), h: Math.round(d.height), sh: document.querySelector('dialog.gl').scrollHeight, ch: document.querySelector('dialog.gl').clientHeight, sw: document.documentElement.scrollWidth }; });
    rec('390: dialog full width and scrollable (content taller than it)', dl.w >= 388 && dl.sw <= 390 && dl.sh >= dl.ch, JSON.stringify(dl));
    await page.locator('dialog.gl').getByRole('button', { name: 'Đóng', exact: true }).tap();
    await ctx.close();
  }
  for (const vp of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const { ctx, page } = await newCtx(browser, { viewport: vp, touch: true });
    // The longest definition (grades) needs a hand on screen: answer one.
    await page.locator('button.dr-start').tap();
    await page.waitForSelector('.dr-spot', { timeout: 60000 });
    await page.locator('.dr-spot button', { hasText: /^Fold/ }).first().tap().catch(async () => { await page.keyboard.press('KeyF'); });
    await page.waitForSelector('.dr-feedback', { timeout: 30000 });
    const g = page.locator('button.term', { hasText: 'Best/Correct' }).first();
    await g.scrollIntoViewIfNeeded();
    await g.tap();
    await page.locator('.term-pop p').waitFor();
    const d = await page.evaluate(() => { const r = document.querySelector('.term-pop').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth }; });
    rec(`${vp.width}×${vp.height}: longest popover (grades) fits the viewport`, d.l >= 12 && d.r <= d.vw - 12 && d.t >= 0 && d.b <= d.vh && d.sw <= d.vw, JSON.stringify(d));
    await ctx.close();
  }

  // ---------------- 4. Intros: dismiss all, reset, off + reset ----------------
  {
    const { ctx, page } = await newCtx(browser);
    for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) {
      await tab(page, t);
      await page.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    }
    await page.reload(); await page.waitForSelector('nav button');
    let shown = 0;
    for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) { await tab(page, t); await page.waitForTimeout(150); shown += await page.locator('aside.intro').count(); }
    const ls = JSON.parse(await page.evaluate(() => localStorage.getItem('gto.beginner')));
    rec('all six intros dismissed stay hidden after reload; seen has 6 tabs', shown === 0 && ls.seen.length === 6, JSON.stringify(ls));
    await page.locator('.hdr-help').click();
    const dlg = page.locator('dialog.gl');
    await dlg.waitFor();
    const reset = dlg.getByRole('button', { name: 'Hiện lại các giới thiệu' });
    const en = await reset.isEnabled();
    await reset.click();
    const dis = await reset.isDisabled();
    const focusAfter = await page.evaluate(() => ({ tag: document.activeElement?.tagName, inDlg: !!document.activeElement?.closest('dialog') }));
    info('focus after "Hiện lại các giới thiệu" (button becomes disabled)', JSON.stringify(focusAfter));
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    const dlgClosed = (await dlg.count()) === 0;
    shown = 0;
    for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) { await tab(page, t); await page.waitForTimeout(150); shown += await page.locator('aside.intro').count(); }
    rec('"Hiện lại các giới thiệu": enabled with seen, disabled after, all 6 intros back', en && dis && shown === 6, `en ${en} dis ${dis} shown ${shown}`);
    rec('Esc still closes the dialog after the focused reset button became disabled', dlgClosed);
    // Off via the intro link, then reset while off: nothing shows (mode is off) — record the behaviour.
    await page.getByRole('button', { name: 'Tắt chế độ người mới' }).click();
    await page.locator('.hdr-help').click();
    await dlg.waitFor();
    const resetOff = await dlg.getByRole('button', { name: 'Hiện lại các giới thiệu' }).isEnabled();
    info('beginner OFF: "Hiện lại các giới thiệu" enabled?', `${resetOff} (seen empty → disabled; it does not turn the mode on)`);
    await page.keyboard.press('Escape');
    await ctx.close();
  }

  // ---------------- 5. Glossary search edge queries (UI) ----------------
  {
    const { ctx, page } = await newCtx(browser);
    await page.locator('.hdr-help').click();
    const dlg = page.locator('dialog.gl');
    await dlg.waitFor();
    const s = dlg.getByRole('searchbox', { name: 'Tìm thuật ngữ' });
    const qs = ['áp lực', 'ap luc', 'AP LUC', 'hội tụ', 'hoi tu', 'đơn giản', 'don gian', 'Đ', 'malmuth-harville', 'malmuth harville', 'Malmuth–Harville', 'push fold', 'push/fold', 'risk premium', 'risk-premium', 'stack hieu dung', '  bubble   factor ', 'GTO', 'xyz'];
    const out = [];
    for (const q of qs) { await s.fill(q); out.push(`${JSON.stringify(q)}=${(await dlg.locator('dt').allTextContents()).length}`); }
    info('search hit counts', out.join(' '));
    const n = (q) => out.find((x) => x.startsWith(JSON.stringify(q) + '='))?.split('=')[1];
    rec('search: accents / case / đ insensitive', n('áp lực') === n('ap luc') && n('ap luc') === n('AP LUC') && n('hội tụ') === n('hoi tu') && +n('hoi tu') > 0 && n('đơn giản') === n('don gian'));
    rec('search: punctuation variants find the same entry ("malmuth harville", "push fold", "risk-premium")', +n('malmuth harville') > 0 && +n('push fold') > 0 && +n('risk-premium') > 0,
      `malmuth harville=${n('malmuth harville')} push fold=${n('push fold')} risk-premium=${n('risk-premium')}`);
    // F typed in the search box while a drill hand is on screen does not answer (dialog over the drill).
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.locator('button.dr-start').click();
    await page.waitForSelector('.dr-spot', { timeout: 60000 });
    await page.locator('.hdr-help').click();
    await dlg.waitFor();
    await s.fill('');
    await s.focus();
    await page.keyboard.type('fsc f');
    await dlg.getByRole('checkbox').focus();
    await page.keyboard.press('Space'); // toggles the checkbox only
    await page.keyboard.press('Space');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    const dec = (await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
    rec('typing f/s/c/space in the search box and Space on the checkbox record no answer', dec === '0' && (await page.locator('.dr-feedback').count()) === 0, `decisions ${dec}`);
    await ctx.close();
  }

  // ---------------- 6. Timebank while "Thuật ngữ" / a popover / the settings drawer is open ----------------
  {
    for (const via of ['none', 'dialog', 'popover', 'settings']) {
      const { ctx, page } = await newCtx(browser);
      await page.selectOption('select[aria-label="Độ khó"]', 'custom');
      await page.locator('summary', { hasText: 'Cấu hình' }).first().click().catch(() => {});
      await page.getByLabel('Chế độ tốc độ').check();
      await page.selectOption('select[aria-label="Timebank"]', '5');
      await page.locator('button.dr-start').click();
      await page.locator('.dr-timer').waitFor({ timeout: 30000 });
      const t0 = Date.now();
      if (via === 'dialog') { await page.locator('.hdr-help').click(); await page.locator('dialog.gl[open]').waitFor(); }
      if (via === 'popover') { await page.locator('button.term', { hasText: 'EV mất' }).first().click(); await page.locator('.term-pop p').waitFor(); }
      if (via === 'settings') { await page.locator('button.settings-btn').click(); await page.getByRole('dialog', { name: 'Thiết lập giải đấu' }).waitFor(); }
      await page.waitForTimeout(6500);
      const scale = await page.evaluate(() => document.querySelector('.dr-timer-fill')?.style.transform || null);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const fb = (await page.locator('.dr-feedback').count()) ? (await page.locator('.dr-feedback').first().textContent()).slice(0, 90) : '';
      const dec = (await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)?.[1];
      info(`timebank 5 s, ${via} open 6.5 s`, JSON.stringify({ elapsed: Date.now() - t0, timerFill: scale, decisions: dec, timeoutFeedback: /Hết giờ|hết giờ/.test(fb), fb }));
      await ctx.close();
    }
  }

  // ---------------- 7. Glossary chunk fails to load ----------------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.route(/Glossary-[^/]*\.js$/, (r) => r.abort());
    const page = await ctx.newPage();
    const cons = [];
    page.on('console', (m) => { if (m.type() === 'error') cons.push(m.text()); });
    page.on('pageerror', (e) => cons.push('pageerror ' + e.message));
    await page.goto(BASE); await page.waitForSelector('nav button');
    await page.waitForTimeout(2500); // idle prefetch fails quietly
    await page.locator('button.term', { hasText: 'EV mất' }).click();
    await page.getByRole('button', { name: 'Không tải được — thử lại' }).waitFor({ timeout: 5000 }).catch(() => {});
    const retry = await page.getByRole('button', { name: 'Không tải được — thử lại' }).count();
    rec('chunk blocked: popover shows "Không tải được — thử lại"', retry === 1);
    await page.locator('.hdr-help').click();
    await page.waitForTimeout(800);
    info('chunk blocked: header "?" click', `dialog open: ${await page.locator('dialog.gl[open]').count()}, any visible feedback: ${await page.getByText(/Không tải được/).count()}`);
    await ctx.unroute(/Glossary-[^/]*\.js$/);
    await page.locator('button.term', { hasText: 'EV mất' }).click();
    if (!(await page.getByRole('button', { name: 'Không tải được — thử lại' }).count())) await page.locator('button.term', { hasText: 'EV mất' }).click();
    await page.getByRole('button', { name: 'Không tải được — thử lại' }).click().catch(() => {});
    await page.locator('.term-pop p').waitFor({ timeout: 5000 }).catch(() => {});
    rec('after unroute, "thử lại" loads the definition', (await page.locator('#term-pop-t').count()) === 1);
    const real = cons.filter((c) => !/Failed to load resource|ERR_FAILED|Failed to fetch dynamically/.test(c));
    rec('chunk failure: no app console error (network lines aside)', real.length === 0, `${cons.length} total; ${real.slice(0, 2).join(' | ')}`);
    await ctx.close();
  }

  // ---------------- 8. Device default edge cases ----------------
  for (const [label, init, want] of [
    ['only non-gto keys (e.g. a Supabase session)', () => { if (!sessionStorage.getItem('x')) { localStorage.setItem('sb-x-auth-token', '{}'); sessionStorage.setItem('x', '1'); } }, true],
    ['junk gto.beginner, no other gto key', () => { if (!sessionStorage.getItem('x')) { localStorage.setItem('gto.beginner', '{"on":"yes"}'); sessionStorage.setItem('x', '1'); } }, true],
    ['junk gto.beginner + drill history', () => { if (!sessionStorage.getItem('x')) { localStorage.setItem('gto.beginner', 'nope'); localStorage.setItem('gto.drillHistory:anon', '[]'); sessionStorage.setItem('x', '1'); } }, false],
    ['saved off, then a new gto key appears', () => { if (!sessionStorage.getItem('x')) { localStorage.setItem('gto.beginner', '{"on":true,"seen":["icm"]}'); localStorage.setItem('gto.nashCharts.v2', '{}'); sessionStorage.setItem('x', '1'); } }, true],
  ]) {
    const { ctx, page } = await newCtx(browser, { init });
    const on = (await page.locator('aside.intro').count()) === 1;
    const ls = await page.evaluate(() => localStorage.getItem('gto.beginner'));
    rec(`device default: ${label} → ${want ? 'ON' : 'OFF'}`, on === want, ls);
    await ctx.close();
  }

  // ---------------- 9. Header at 960 with a long email (signed-in markup), and 390 ----------------
  for (const w of [960, 390]) {
    const { ctx, page } = await newCtx(browser, { viewport: { width: w, height: 800 } });
    const t = await page.evaluate(() => {
      const u = document.createElement('span');
      u.className = 'small hdr-user';
      u.innerHTML = '<span class="hdr-email">a-very-long-address-for-the-header-check@example-domain.com</span><button class="link">Đăng xuất</button>';
      document.querySelector('.hdr-tools > :last-child').replaceWith(u);
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const help = r('.hdr-help'), set = r('.settings-btn'), user = r('.hdr-user'), nav = r('header nav'), hdr = r('header');
      const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return { helpW: help.width, helpH: help.height, helpRound: getComputedStyle(document.querySelector('.hdr-help')).borderRadius, overlapHelpSet: overlap(help, set), overlapHelpUser: overlap(help, user), overlapHelpNav: overlap(help, nav), hdrH: hdr.height, sw: document.documentElement.scrollWidth, vw: innerWidth };
    });
    await page.screenshot({ path: join(__dirname, `../reports/B-66/tester-header-${w}.png`), clip: { x: 0, y: 0, width: w, height: 140 } });
    rec(`header ${w} with a long email: "?" ≥ 32×32, no overlap, no page overflow`, t.helpW >= 32 && t.helpH >= 32 && !t.overlapHelpSet && !t.overlapHelpUser && !t.overlapHelpNav && t.sw <= t.vw, JSON.stringify(t));
    await ctx.close();
  }

  rec('no page / console errors (exploration)', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close();
  const failed = results.filter((r) => r.pass === false).length;
  console.log(`\n${results.filter((r) => r.pass === true).length} passed, ${failed} failed, ${results.filter((r) => r.pass === 'info').length} info`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
