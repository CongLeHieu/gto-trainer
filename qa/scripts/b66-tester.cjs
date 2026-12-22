// B-66 browser checks: beginner mode (tab intros, <Term> popovers, "Thuật ngữ" dialog). docs/specs/B-66.md
// AC 1–3 and 5–10 (AC 4, account sync, is a unit test in tests/b66.test.ts unless a magic-link account is available).
// Usage: node qa/scripts/b66-tester.cjs [baseUrl]   (default http://localhost:4173/)
const { readFileSync } = require('fs');
const { join } = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM'];
const INTRO_START = {
  Trainer: 'Mỗi ván là một tình huống giải đấu', Study: 'Xem lời giải từng tình huống', Ranges: 'Tô một range',
  Equity: 'Tính equity của từng người', 'Push/Fold': 'Range shove / call cho stack ngắn', ICM: 'Quy chip ra tiền thưởng',
};
// Glossary definitions (from the source, so the check follows src/lib/glossary.ts).
const GLOSS = readFileSync(join(__dirname, '../../src/lib/glossary.ts'), 'utf8');
const defOf = (id) => {
  const m = GLOSS.match(new RegExp(`e\\('${id}',[^\\n]*\\n\\s*'([^']+)'`));
  return m && m[1];
};
// fix3-tester.cjs: one "xấp xỉ" per view (exempt data-dependent notes).
const EXEMPT = [/Field đã đơn giản hoá[^.]*— xấp xỉ\./g, /ICM: field đã đơn giản hoá \(xấp xỉ\)\./g];
const approxCount = (text) => (EXEMPT.reduce((t, re) => t.replace(re, ''), text).match(/xấp xỉ/g) || []).length;
// Button names smoke.cjs queries by substring outside nav (getByRole('button', { name: '…' }) without exact).
const SMOKE = readFileSync(join(__dirname, 'smoke.cjs'), 'utf8');
const SMOKE_NAMES = [...SMOKE.matchAll(/getByRole\('button', \{ name: '([^']+)'( \})?/g)].filter((m) => m[2]).map((m) => m[1].toLowerCase());

const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const termCount = (page) => page.locator('button.term').count();
const popCount = (page) => page.locator('.term-pop').count();
const popText = (page) => page.locator('.term-pop').textContent();
const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent ?? '');

async function newCtx(browser, { viewport = { width: 1280, height: 800 }, seed = null, touch = false } = {}) {
  const ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });
  if (seed) await ctx.addInitScript((v) => { if (!localStorage.getItem('gto.tournamentSettings:anon')) localStorage.setItem('gto.tournamentSettings:anon', v); }, seed);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${viewport.width} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${viewport.width} console: ${m.text()}`); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return { ctx, page };
}

/** Opens the popover of the term with visible text `name` (button.term) by `how` (click | Enter | Space | tap). */
async function openTerm(page, name, how = 'click') {
  const t = page.locator('button.term', { hasText: name }).first();
  if (how === 'click') await t.click();
  else if (how === 'tap') await t.tap();
  else { await t.focus(); await page.keyboard.press(how); }
  await page.locator('.term-pop p').first().waitFor({ timeout: 10000 });
  return t;
}

(async () => {
  const browser = await chromium.launch();

  // ---------- Fresh device: beginner mode on ----------
  {
    const { ctx, page } = await newCtx(browser);
    rec('device copy written on first load (on)', JSON.parse(await page.evaluate(() => localStorage.getItem('gto.beginner'))).on === true);
    rec('AC9 first h2 on Trainer is the drill title', (await page.locator('h2').first().textContent()).includes('Drill giải đấu'));
    rec('AC9 "Accuracy: — · EV mất: —" with beginner on', /Accuracy: — · EV mất: —/.test(await page.locator('.dr-session').textContent()));
    rec('intro has no heading and the aria-label', (await page.locator('aside.intro[aria-label="Giới thiệu nhanh"] :is(h1,h2,h3,h4)').count()) === 0
      && (await page.locator('aside.intro[aria-label="Giới thiệu nhanh"]').count()) === 1);
    // AC 1: each tab shows its intro.
    for (const t of TABS) {
      await tab(page, t);
      const intro = page.locator('aside.intro');
      const txt = (await intro.count()) ? await intro.textContent() : '';
      rec(`AC1 ${t}: intro shown`, txt.includes(INTRO_START[t]) && txt.length <= 220 + 40, txt.slice(0, 60));
      rec(`${t}: intro has no "xấp xỉ"`, !txt.includes('xấp xỉ'));
    }
    // §6 rule: no term text contains a button name that smoke.cjs queries by substring.
    {
      const terms = new Set();
      for (const t of TABS) { await tab(page, t); await page.waitForTimeout(500); (await page.locator('button.term').allTextContents()).forEach((x) => terms.add(x)); }
      const clash = [...terms].filter((x) => SMOKE_NAMES.some((n) => x.toLowerCase().includes(n)));
      rec('term texts do not contain a smoke button name', terms.size >= 8 && clash.length === 0, `${[...terms].join(', ')}${clash.length ? ' CLASH ' + clash.join(',') : ''}`);
    }
    await tab(page, 'Trainer');
    await page.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    rec('AC1 Đã hiểu hides the intro and focuses <main>', (await page.locator('aside.intro').count()) === 0
      && (await page.evaluate(() => document.activeElement?.id)) === 'main');
    await page.reload();
    await page.waitForSelector('nav button');
    rec('AC1 Trainer intro stays hidden after reload', (await page.locator('aside.intro').count()) === 0);
    await tab(page, 'Study');
    rec('AC1 Study intro still shows', (await page.locator('aside.intro').count()) === 1);

    // AC 5: keyboard / click open, one popover, Esc returns focus.
    await tab(page, 'Trainer');
    const acc = await openTerm(page, 'Accuracy', 'Enter');
    rec('AC5 Enter opens the Accuracy popover with its definition', (await popText(page)).includes(defOf('accuracy')), (await popText(page)).slice(0, 80));
    rec('AC5 popover: role=dialog, aria-modal=false, labelled, focus inside', await page.evaluate(() => {
      const p = document.querySelector('.term-pop');
      return p.getAttribute('role') === 'dialog' && p.getAttribute('aria-modal') === 'false' && !!document.getElementById(p.getAttribute('aria-labelledby'))
        && p.contains(document.activeElement) && p.parentElement === document.body;
    }));
    rec('AC5 trigger aria-expanded=true', (await acc.getAttribute('aria-expanded')) === 'true');
    await page.keyboard.press('Escape');
    rec('AC5 Esc closes and returns focus to the trigger', (await popCount(page)) === 0 && (await focusedText(page)) === 'Accuracy');
    await page.keyboard.press('Space');
    await page.locator('.term-pop p').first().waitFor();
    rec('AC5 Space opens it', (await popCount(page)) === 1);
    await page.keyboard.press('Escape');
    await openTerm(page, 'Accuracy', 'click');
    await page.locator('button.term', { hasText: 'Accuracy' }).first().click(); // toggle
    rec('AC5 clicking the trigger again closes it', (await popCount(page)) === 0);
    // A second term while one is open: still one popover (Study intro term "EV" + Trainer has "Accuracy" only after dismissal).
    await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    await page.locator('dialog.gl').waitFor();
    await page.getByRole('button', { name: 'Hiện lại các giới thiệu' }).click();
    await page.keyboard.press('Escape');
    await page.locator('dialog.gl').waitFor({ state: 'detached' });
    await openTerm(page, 'Accuracy');
    await page.locator('button.term', { hasText: 'EV mất' }).first().click();
    await page.waitForTimeout(100);
    rec('AC5 at most one popover open', (await popCount(page)) === 1 && (await popText(page)).includes(defOf('ev-loss')));
    await page.mouse.click(5, 300);
    rec('pointerdown outside closes the popover', (await popCount(page)) === 0);

    // ICM tab: Bubble factor heading term (keyboard open, Esc back).
    await tab(page, 'ICM');
    await page.locator('.bf-panel h3').waitFor({ timeout: 30000 });
    await openTerm(page, 'Bubble factor', 'Enter');
    rec('AC5 Bubble factor popover (keyboard)', (await popText(page)).includes(defOf('bubble-factor')));
    await page.keyboard.press('Escape');
    rec('AC5 Esc returns focus to Bubble factor', (await popCount(page)) === 0 && (await focusedText(page)) === 'Bubble factor');

    // AC 8: dialog search and the deep link.
    await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    const dlg = page.locator('dialog.gl');
    await dlg.waitFor();
    rec('dialog: modal, h2, checkbox, reset, search, footer', await page.evaluate(() => {
      const d = document.querySelector('dialog.gl');
      return d.open && d.matches(':modal') && d.querySelector('h2').textContent === 'Thuật ngữ' && !d.closest('main')
        && /Định nghĩa ngắn để bắt đầu/.test(d.textContent);
    }));
    const search = dlg.getByRole('searchbox', { name: 'Tìm thuật ngữ' });
    await search.fill('bubble');
    const dts = await dlg.locator('dt').allTextContents();
    rec('AC8 "bubble" lists Bubble, Bubble factor, Risk premium', ['Bubble', 'Bubble factor', 'Risk premium'].every((x) => dts.includes(x)), dts.join(', '));
    await search.fill('ap luc');
    const dts2 = await dlg.locator('dt').allTextContents();
    rec('AC8 "ap luc" finds the "áp lực" entries', dts2.includes('Bubble'), dts2.join(', '));
    await search.fill('qqqzzz');
    rec('no match message', (await dlg.getByText('Không có thuật ngữ nào khớp.').count()) === 1);
    await page.keyboard.press('Escape'); // clears the search box first in Chromium
    if (await dlg.count()) await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    rec('dialog: Esc closes, focus back on the header button', (await dlg.count()) === 0
      && (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Thuật ngữ và chế độ người mới');
    await tab(page, 'Trainer');
    await openTerm(page, 'Accuracy');
    await page.getByRole('button', { name: 'Xem trong Thuật ngữ' }).click();
    await dlg.waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'g-accuracy', null, { timeout: 5000 }).catch(() => {});
    rec('AC8 "Xem trong Thuật ngữ" focuses that term', (await page.evaluate(() => document.activeElement?.id)) === 'g-accuracy');
    await dlg.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.waitForTimeout(100);
    rec('dialog Đóng returns focus to the term trigger', (await focusedText(page)) === 'Accuracy', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));

    // AC 3: the checkbox switches everything immediately and persists; "Tắt chế độ người mới" does the same.
    await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    await dlg.waitFor();
    await dlg.getByRole('checkbox').uncheck();
    const offNow = { intro: await page.locator('aside.intro').count(), terms: await termCount(page) };
    await page.keyboard.press('Escape');
    rec('AC3 unchecking hides intros and term buttons immediately', offNow.intro === 0 && offNow.terms === 0, JSON.stringify(offNow));
    await page.reload();
    await page.waitForSelector('nav button');
    let offTabs = 0;
    for (const t of TABS) { await tab(page, t); await page.waitForTimeout(200); offTabs += (await page.locator('aside.intro').count()) + (await termCount(page)); }
    rec('AC3 off survives a reload (no intro / term on any tab)', offTabs === 0, `${offTabs}`);
    await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    await dlg.waitFor();
    await dlg.getByRole('checkbox').check();
    await page.keyboard.press('Escape');
    await tab(page, 'Trainer');
    rec('AC3 checking turns them back on', (await page.locator('aside.intro').count()) === 1 && (await termCount(page)) > 0);
    await page.getByRole('button', { name: 'Tắt chế độ người mới' }).click();
    rec('AC3 "Tắt chế độ người mới" turns beginner mode off', (await page.locator('aside.intro').count()) === 0 && (await termCount(page)) === 0
      && JSON.parse(await page.evaluate(() => localStorage.getItem('gto.beginner'))).on === false);
    await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    await dlg.waitFor();
    await dlg.getByRole('checkbox').check();
    await page.keyboard.press('Escape');

    // AC 7: drill shortcuts do nothing while focus is in a popover or in the dialog.
    await tab(page, 'Trainer');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await page.waitForSelector('.dr-spot', { timeout: 60000 });
    const decisions = async () => (await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
    await openTerm(page, 'Accuracy');
    for (const k of ['KeyF', 'KeyS', 'KeyC', 'Space']) await page.keyboard.press(k);
    rec('AC7 F / S / C / Space in a popover record no answer', (await decisions()) === '0' && (await page.locator('.dr-feedback').count()) === 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
    await dlg.waitFor();
    await dlg.getByRole('checkbox').focus();
    for (const k of ['KeyF', 'KeyS', 'KeyC']) await page.keyboard.press(k);
    await dlg.getByRole('button', { name: 'Đóng', exact: true }).focus();
    await page.keyboard.press('KeyF');
    rec('AC7 keys in "Thuật ngữ" record no answer', (await decisions()) === '0' && (await page.locator('.dr-feedback').count()) === 0);
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    rec('AC7 F still answers outside the popover', (await decisions()) === '1');

    // AC 9: one "xấp xỉ" per view with beginner mode on.
    await tab(page, 'Push/Fold');
    await page.getByRole('button', { name: /^Nhiều người/ }).click();
    await page.getByRole('button', { name: /^(Giải|Đang giải…)$/ }).first().waitFor();
    const views = [['Push/Fold multi', null], ['Push/Fold HU', 'Heads-up (HU)'], ['Push/Fold Nash chart', 'Nash chart']];
    for (const [label, btn] of views) {
      if (btn) await page.getByRole('button', { name: btn, exact: true }).click();
      if (btn === 'Nash chart') await page.locator('h3.nc-title').waitFor({ timeout: 60000 });
      const n = approxCount(await page.locator('main').innerText());
      rec(`AC9 ${label}: "xấp xỉ" exactly once`, n === 1, `count ${n}`);
    }
    await tab(page, 'Study');
    await page.getByRole('button', { name: 'Push/fold ≤ 20bb', exact: true }).click();
    await page.locator('h3', { hasText: 'Giả định' }).waitFor();
    rec('AC9 Study push/fold: "xấp xỉ" exactly once', approxCount(await page.locator('main').innerText()) === 1);
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.locator('.pf-grid .pf-cell').first().waitFor({ timeout: 120000 });
    rec('AC9 Study preflop: "xấp xỉ" exactly once', approxCount(await page.locator('main').innerText()) === 1);
    await ctx.close();
  }

  // ---------- AC 6: 390×844 (touch) and 1280×800 layout ----------
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const touch = viewport.width < 500;
    const { ctx, page } = await newCtx(browser, { viewport, touch });
    const box = await page.getByRole('button', { name: 'Bắt đầu drill' }).boundingBox();
    rec(`AC6 ${viewport.width}: "Bắt đầu drill" fully in view with the intro`, (await page.locator('aside.intro').count()) === 1 && box && box.y >= 0 && box.y + box.height <= viewport.height, JSON.stringify(box));
    if (touch) {
      for (const name of ['EV mất', 'Accuracy']) {
        await openTerm(page, name, 'tap');
        const d = await page.evaluate(() => {
          const r = document.querySelector('.term-pop').getBoundingClientRect();
          return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), sw: document.documentElement.scrollWidth };
        });
        rec(`AC5/AC6 tap "${name}": popover inside 390×844, no overflow`, d.l >= 0 && d.r <= 390 && d.t >= 0 && d.b <= 844 && d.sw <= 390, JSON.stringify(d));
        const hit = await page.locator('button.term', { hasText: name }).first().boundingBox();
        rec(`"${name}" hit area ≥ 24×24`, hit.width >= 24 && hit.height >= 24, `${Math.round(hit.width)}×${Math.round(hit.height)}`);
        await page.getByRole('button', { name: 'Đóng', exact: true }).tap();
      }
      // A term near the bottom of the screen flips the popover above it.
      await tab(page, 'ICM');
      await page.locator('.bf-panel h3').waitFor({ timeout: 30000 });
      await page.locator('button.term', { hasText: 'Bubble factor' }).first().evaluate((e) => {
        const r = e.getBoundingClientRect();
        window.scrollBy(0, r.top - (innerHeight - 40));
      });
      await page.waitForTimeout(200);
      await openTerm(page, 'Bubble factor', 'tap');
      const d = await page.evaluate(() => {
        const r = document.querySelector('.term-pop').getBoundingClientRect();
        const t = [...document.querySelectorAll('button.term')].find((x) => x.textContent === 'Bubble factor').getBoundingClientRect();
        return { t: Math.round(r.top), b: Math.round(r.bottom), trig: Math.round(t.top), sw: document.documentElement.scrollWidth };
      });
      rec('AC6 popover flips above a term near the bottom, inside the viewport', d.t >= 0 && d.b <= 844 && d.b <= d.trig && d.sw <= 390, JSON.stringify(d));
      const hdr = await page.evaluate(() => ({ h: document.querySelector('header').getBoundingClientRect().height, sw: document.documentElement.scrollWidth }));
      rec('AC9 header (390) ≤ 112px, no page overflow', hdr.h <= 112 && hdr.sw <= 390, JSON.stringify(hdr));
    } else {
      const h = await page.locator('header').boundingBox();
      rec('AC9 header (1280) ≤ 64px', h.height <= 64, `${h.height}`);
    }
    const help = await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).boundingBox();
    rec(`${viewport.width}: Thuật ngữ button ≥ 32×32`, help.width >= 32 && help.height >= 32, `${help.width}×${help.height}`);
    if (touch) {
      await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).tap();
      await page.locator('dialog.gl').waitFor();
      const w = await page.evaluate(() => Math.round(document.querySelector('dialog.gl').getBoundingClientRect().width));
      rec('390: "Thuật ngữ" dialog is full width', w >= 388, `${w}`);
    }
    await ctx.close();
  }
  // AC 9 header at 960 with a long email (smoke.cjs check).
  {
    const { ctx, page } = await newCtx(browser, { viewport: { width: 960, height: 800 } });
    const t = await page.evaluate(() => {
      if (!document.querySelector('.hdr-tools .hdr-user')) {
        const u = document.createElement('span');
        u.className = 'small hdr-user';
        u.innerHTML = '<span class="hdr-email">a-very-long-address-for-the-header@example.com</span><button class="link">Đăng xuất</button>';
        document.querySelector('.hdr-tools > :last-child').replaceWith(u);
      }
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const nav = r('header nav'), btn = r('.hdr-tools .settings-btn'), help = r('.hdr-help'), user = r('.hdr-tools .hdr-user'), hdr = r('header');
      return { ok: help.left >= nav.right && btn.width >= 40 && user.right <= hdr.right + 0.5 && document.documentElement.scrollWidth <= innerWidth, btnW: Math.round(btn.width) };
    });
    rec('AC9 header (960, long email): tools clear of the nav, settings chip ≥ 40px', t.ok, JSON.stringify(t));
    await ctx.close();
  }

  // ---------- AC 2: returning device (app data from an earlier build) ----------
  {
    // A valid stored settings copy, as an earlier build would have saved it.
    const { ctx: c0, page: p0 } = await newCtx(browser);
    await p0.locator('button.settings-btn').click();
    await p0.getByRole('dialog', { name: 'Thiết lập giải đấu' }).getByRole('button', { name: 'Lưu' }).click();
    const seed = await p0.evaluate(() => localStorage.getItem('gto.tournamentSettings:anon'));
    await c0.close();
    rec('returning seed captured', !!seed);
    const { ctx, page } = await newCtx(browser, { seed: seed || '{}' });
    await page.evaluate(() => localStorage.removeItem('gto.beginner'));
    await page.reload();
    await page.waitForSelector('nav button');
    let on = 0;
    for (const t of TABS) { await tab(page, t); await page.waitForTimeout(300); on += (await page.locator('aside.intro').count()) + (await termCount(page)); }
    rec('AC2 returning device: beginner mode off (no intro, no term button)', on === 0
      && JSON.parse(await page.evaluate(() => localStorage.getItem('gto.beginner'))).on === false, `${on}`);
    await tab(page, 'Trainer');
    rec('AC2 "Thuật ngữ" button still there', (await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).count()) === 1);
    await ctx.close();
  }

  rec('AC10 no page / console errors (both modes)', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
