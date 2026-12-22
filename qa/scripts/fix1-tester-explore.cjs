// FIX-1 tester exploration (qa/reports/FIX-1/tester.md): header / nav at 390 / 768 / 1440 (+ 920 / 1024), the login
// popover at 768, B-7 / B-8 in the Ranges UI, B-11 worker crash recovery (simulated), B-19 stored shipped chart,
// B-63 Preflop Study defaults per settings hero, B-74a empty states, console errors on every tab.
// Usage: node qa/scripts/fix1-tester-explore.cjs [baseUrl] [authBuildUrl] [section,...]
//   authBuildUrl: preview of a build with VITE_SUPABASE_URL=https://fake-project.invalid VITE_SUPABASE_ANON_KEY=x.
// Writes nothing under qa/reports.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4175/';
const AUTH = process.argv[3] || '';
const ONLY = (process.argv[4] || '').split(',').filter(Boolean);
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM'];
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 600));

async function newPage(browser, opts, url = BASE, init) {
  const ctx = await browser.newContext(opts);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
  await page.goto(url);
  await page.waitForSelector('nav button');
  return { ctx, page, errs };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const vp = (w, h = 900, touch = false) => ({ viewport: { width: w, height: h }, ...(touch ? { isMobile: true, hasTouch: true } : {}) });

async function headerState(page) {
  return page.evaluate(() => {
    const h = document.querySelector('header');
    const nav = document.querySelector('header nav');
    const n = nav.getBoundingClientRect();
    const act = nav.querySelector('[aria-current=page]');
    const a = act.getBoundingClientRect();
    const chip = document.querySelector('button.settings-btn');
    const btns = [...nav.querySelectorAll('button')];
    const hiddenTabs = btns.filter((b) => { const r = b.getBoundingClientRect(); return r.right > n.right + 0.5 || r.left < n.left - 0.5; }).map((b) => b.textContent);
    return {
      h: Math.round(h.getBoundingClientRect().height * 10) / 10,
      pageSW: document.documentElement.scrollWidth,
      navSW: nav.scrollWidth, navCW: nav.clientWidth, navScrollLeft: Math.round(nav.scrollLeft),
      tops: new Set(btns.map((b) => b.offsetTop)).size,
      active: act.textContent, activeInside: a.left >= n.left - 0.5 && a.right <= n.right + 0.5,
      hiddenTabs,
      mask: getComputedStyle(nav).maskImage || getComputedStyle(nav).webkitMaskImage,
      chipTrunc: chip.scrollWidth > chip.clientWidth, chipTitle: chip.title, chipText: chip.textContent,
      chipW: Math.round(chip.getBoundingClientRect().width), scrollY: window.scrollY,
    };
  });
}

async function headerAtWidths(browser) {
  for (const [w, touch] of [[390, true], [768, true], [920, false], [1024, false], [1440, false]]) {
    const { ctx, page, errs } = await newPage(browser, vp(w, 844, touch));
    const s0 = await headerState(page);
    info(`header ${w}`, s0);
    rec(`header ${w}: no page horizontal overflow`, s0.pageSW <= w, s0.pageSW);
    rec(`header ${w}: tabs on one line`, s0.tops === 1, s0.tops);
    if (w <= 900) rec(`header ${w}: height ≤ 112`, s0.h <= 112, s0.h);
    else rec(`header ${w}: one-row height ≤ 64`, s0.h <= 64, s0.h);
    if (w > 900 && s0.hiddenTabs.length) rec(`header ${w}: tabs clipped on desktop layout without a fade/scroll hint`, false, { hidden: s0.hiddenTabs, mask: s0.mask, navSW: s0.navSW, navCW: s0.navCW });
    // each tab active: inside the strip, page not scrolled
    const bad = [];
    for (const t of TABS) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await tab(page, t);
      await page.waitForTimeout(150);
      const s = await headerState(page);
      if (!s.activeInside || s.scrollY !== 0) bad.push({ t, ...s });
    }
    rec(`header ${w}: every active tab inside the strip, no page scroll`, bad.length === 0, bad.map((b) => `${b.t}: inside=${b.activeInside} sy=${b.scrollY}`).join('; '));
    // keyboard: Tab from the skip link through the header
    await tab(page, 'Trainer');
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('a.skip-link').focus(); });
    const order = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => { const e = document.activeElement; return `${e.tagName}:${(e.textContent || '').trim().slice(0, 14)}${e.closest('header') ? '' : '(out)'}`; }));
    }
    info(`header ${w}: Tab order`, order.join(' | '));
    // focusing the last tab by keyboard: is it scrolled into view inside the strip?
    const lastVisible = await page.evaluate(() => {
      const nav = document.querySelector('header nav'); const b = [...nav.querySelectorAll('button')].pop();
      b.focus(); const n = nav.getBoundingClientRect(), r = b.getBoundingClientRect();
      return { inside: r.left >= n.left - 0.5 && r.right <= n.right + 0.5, fadeCovered: r.right > n.right - 24 && getComputedStyle(nav).maskImage !== 'none' };
    });
    info(`header ${w}: keyboard focus on last tab (no click)`, lastVisible);
    // arrow keys on a tab
    await page.locator('nav button', { hasText: 'Trainer' }).focus();
    await page.keyboard.press('ArrowRight');
    const afterArrow = await page.evaluate(() => document.activeElement.textContent);
    info(`header ${w}: ArrowRight on "Trainer" focuses`, afterArrow);
    // Enter on a focused tab switches
    await page.locator('nav button', { hasText: 'ICM' }).focus();
    await page.keyboard.press('Enter');
    rec(`header ${w}: Enter on a focused tab activates it`, (await page.locator('nav button[aria-current=page]').textContent()) === 'ICM');
    // settings chip truncation
    rec(`header ${w}: settings chip title holds the full summary`, s0.chipTitle.includes(s0.chipText.replace(/^⚙\s*/, '')), `${s0.chipTitle} | trunc=${s0.chipTrunc} w=${s0.chipW}`);
    // save toast: layout shift of header + main
    const pos = () => page.evaluate(() => ({ h: document.querySelector('header').getBoundingClientRect().height, m: document.querySelector('main').getBoundingClientRect().top, nav: document.querySelector('header nav').getBoundingClientRect().top }));
    const before = await pos();
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
    await page.locator('header span.small.ok').waitFor({ timeout: 5000 });
    const after = await pos();
    const toast = await page.locator('header span.small.ok').boundingBox();
    rec(`header ${w}: save toast does not move header / nav / main`, before.h === after.h && before.m === after.m && before.nav === after.nav, { before, after, toast });
    rec(`header ${w}: toast inside viewport`, toast.x >= 0 && toast.x + toast.width <= w, toast);
    rec(`header ${w}: no console/page errors`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
}

async function popover(browser) {
  if (!AUTH) return info('popover', 'skipped (no auth build)');
  for (const [w, touch] of [[390, true], [768, true], [1440, false]]) {
    const { ctx, page, errs } = await newPage(browser, vp(w, 844, touch), AUTH);
    await page.route(/supabase|\.invalid/, (r) => r.abort());
    const b = page.locator('.hdr-auth > button');
    const h0 = await page.evaluate(() => document.querySelector('header').getBoundingClientRect().height);
    await b.click();
    const pop = page.locator('#auth-popover');
    const box = await pop.boundingBox();
    const focusIn = await page.evaluate(() => document.activeElement.id);
    rec(`popover ${w}: opens inside the viewport, focus in email`, box && box.x >= 0 && box.x + box.width <= w && focusIn === 'auth-email', { box, focusIn });
    rec(`popover ${w}: header height unchanged`, h0 === await page.evaluate(() => document.querySelector('header').getBoundingClientRect().height));
    // stacking: does the popover sit above main content?
    const topEl = await page.evaluate(() => { const p = document.querySelector('#auth-popover').getBoundingClientRect(); const e = document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2); return !!e.closest('#auth-popover'); });
    rec(`popover ${w}: on top of the page content`, topEl);
    // Tab out of the popover: does it stay open?
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    const st = await page.evaluate(() => ({ open: !document.querySelector('#auth-popover').hidden, active: document.activeElement.tagName + ':' + (document.activeElement.textContent || '').slice(0, 20), inPop: !!document.activeElement.closest('#auth-popover') }));
    info(`popover ${w}: after 3× Tab from the email field`, st);
    // Esc closes from wherever focus is
    await page.keyboard.press('Escape');
    const esc = await page.evaluate(() => ({ open: !document.querySelector('#auth-popover').hidden, focusBtn: document.activeElement === document.querySelector('.hdr-auth > button') }));
    info(`popover ${w}: Esc after focus left the popover`, esc);
    // reopen, submit with empty email: native validation keeps it open
    await b.click();
    await page.locator('#auth-email').fill('a@b.co');
    await page.locator('#auth-popover button').click();
    await page.waitForTimeout(1500);
    const msg = await page.locator('#auth-popover [role=status]').textContent().catch(() => '');
    const pb = await pop.boundingBox();
    rec(`popover ${w}: a sign-in error message (network aborted) shows inside the viewport`, msg && pb.x >= 0 && pb.x + pb.width <= w + 0.5, { msg, pb });
    // Esc while dialog-closed: tab switch keeps popover?
    await page.keyboard.press('Escape');
    // Esc when popover closed does nothing harmful; open settings drawer, Esc closes drawer only
    rec(`popover ${w}: no page errors`, errs.filter((e) => e.startsWith('pageerror')).length === 0, errs.join(' | '));
    info(`popover ${w}: console errors (network aborted on purpose)`, errs.length);
    await ctx.close();
  }
}

async function ranges(browser) {
  const { ctx, page, errs } = await newPage(browser, vp(1280));
  await tab(page, 'Ranges');
  const ta = page.locator('textarea');
  const imp = page.getByRole('button', { name: 'Text → lưới', exact: true });
  const exp = page.getByRole('button', { name: 'Lưới → text', exact: true });
  const err = () => page.locator('.error').count().then((c) => (c ? page.locator('.error').first().textContent() : ''));
  const pct = () => page.locator('p.muted.small').first().textContent().then((t) => t.split('%')[0]);
  await ta.fill('AA:0.004, KK:0.00004, QQ:0.0049, JJ:0.005, TT:0.25, 99:0.996, 88:0.0001, 77:0.00005');
  await imp.click();
  rec('B-7 UI: tiny frequencies import without error', (await err()) === '', await err());
  await exp.click();
  const out1 = await ta.inputValue();
  info('B-7 UI: export', out1);
  rec('B-7 UI: export strings', out1 === 'AA:0.004, KK:0.0001, QQ:0.0049, JJ:0.01, TT:0.25, 99:1.00, 88:0.0001, 77:0.0001', out1);
  await imp.click();
  await exp.click();
  // [0.995, 0.999) exports as "X:1.00" and re-imports as 1 (pure label): accepted by the B-7 spec (FIX-1 T-5, pinned in
  // tests/fix1.test.ts), so only 99 may change on the second trip; every small frequency must survive it.
  const out2 = await ta.inputValue();
  rec('B-7 UI: second round trip is stable (99:1.00 → 99 by spec)', out2 === out1.replace('99:1.00', '99'), out2);
  await imp.click();
  await exp.click();
  rec('B-7 UI: third round trip is identical', (await ta.inputValue()) === out2, await ta.inputValue());
  info('B-7 UI: range % with tiny freqs', await pct());
  const bad = ['AA:0x1', 'AA:0b1', 'AA:0o1', 'AA:1e0', 'AA:1e-1', 'AA:Infinity', 'AA:+0.5', 'AA:-0', 'AA:0.5.5', 'AA:%', 'AA:50%%', 'AA:1.5', 'AA:101%', 'AA:', 'AA::0.5', 'AA:٠.5', 'AA:０.5', 'AA:0,5'];
  const notRejected = [];
  for (const s of bad) {
    await ta.fill('KK');
    await imp.click();
    await ta.fill(s);
    await imp.click();
    const e = await err();
    if (!/Tần suất không hợp lệ|không hợp lệ|Không/.test(e)) notRejected.push(`${s} → "${e}"`);
  }
  rec('B-8 UI: every bad frequency shows an error', notRejected.length === 0, notRejected.join(' | '));
  const good = ['AA:0.5', 'AA:.5', 'AA:1', 'AA:1.', 'AA:50%', 'AA:12.5%', 'AA:0', 'AA:100%', 'AA:1.%', 'AA:0050%'];
  const rejected = [];
  for (const s of good) { await ta.fill(s); await imp.click(); const e = await err(); if (e) rejected.push(`${s} → ${e}`); }
  rec('B-8 UI: valid frequencies accepted', rejected.length === 0, rejected.join(' | '));
  // error clears after a good import; preset still works after an error
  await ta.fill('AA:0x1'); await imp.click(); await ta.fill('AA'); await imp.click();
  rec('B-8 UI: error clears after a valid import', (await err()) === '');
  rec('ranges: no console errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

/** B-11: the first worker of the page (the compute worker) fires an error on its first postMessage. */
const crashInit = () => {
  const W = window.Worker;
  window.__spawned = 0;
  window.__crashNext = 0;
  window.Worker = class extends W {
    constructor(...a) { super(...a); window.__spawned++; }
    postMessage(m, ...r) {
      if (window.__crashNext > 0) {
        window.__crashNext--;
        setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: 'simulated crash', cancelable: true })), 50);
        return;
      }
      return super.postMessage(m, ...r);
    }
  };
};
async function workerCrash(browser) {
  const { ctx, page, errs } = await newPage(browser, vp(1280), BASE, crashInit);
  await tab(page, 'Equity');
  const btn = page.getByRole('button', { name: /Tính equity|Đang tính/ });
  const spawned0 = await page.evaluate(() => window.__spawned);
  await page.evaluate(() => { window.__crashNext = 1; });
  await btn.click();
  await page.waitForFunction(() => document.querySelector('main .error'), null, { timeout: 15000 }).catch(() => {});
  const e1 = await page.locator('main .error').first().textContent().catch(() => '(no error shown)');
  const busy = await btn.textContent();
  rec('B-11 UI: a crashed worker surfaces an error and the button is usable again', /Worker|lỗi/i.test(e1) && busy === 'Tính equity', `${e1} | button "${busy}"`);
  await btn.click();
  await page.waitForFunction(() => /%/.test(document.querySelector('.eq')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const eq = await page.locator('.eq').allTextContents();
  const spawned1 = await page.evaluate(() => window.__spawned);
  rec('B-11 UI: the next compute spawns a fresh worker and succeeds', eq.every((t) => /%/.test(t)) && spawned1 > spawned0, { eq, spawned0, spawned1, err: await page.locator('main .error').count() });
  // crash twice in a row then recover
  await page.evaluate(() => { window.__crashNext = 1; });
  await btn.click();
  await page.waitForTimeout(800);
  await page.evaluate(() => { window.__crashNext = 1; });
  await btn.click();
  await page.waitForTimeout(800);
  await btn.click();
  await page.waitForFunction(() => !document.querySelector('main .error') && /%/.test(document.querySelector('.eq')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  rec('B-11 UI: recovers after two consecutive crashes', (await page.locator('main .error').count()) === 0, { spawned: await page.evaluate(() => window.__spawned) });
  // Other tabs work after the crash (push/fold uses the same compute worker)
  info('B-11 UI: console errors (simulated crash may log)', errs.join(' | ') || 'none');
  await ctx.close();
}

async function storedShipped(browser) {
  // 1. compute a non-shipped chart (6-max? use defaults n = 8, BB ante 0.5bb) to obtain a valid stored file
  const { ctx, page, errs } = await newPage(browser, vp(1280));
  await tab(page, 'Push/Fold');
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  await page.getByLabel('Số người ở bàn').waitFor({ timeout: 30000 });
  await page.waitForSelector('.nc-grid', { timeout: 30000 });
  const n = await page.getByLabel('Số người ở bàn').inputValue();
  const shipped = await page.locator('.nc-grid .nc-cell').evaluateAll((cs) => cs.slice(0, 30).map((c) => c.querySelector('.nc-val').textContent).join(','));
  const shippedAnte = await page.getByLabel('Ante').inputValue();
  info('B-19: shipped setup', { n, shippedAnte });
  // inject a stored copy of the shipped key with altered values: take a stored on-demand file if we can compute one
  const opts = await page.getByLabel('Ante').locator('option').evaluateAll((o) => o.map((x) => x.value));
  info('B-19: ante options', opts);
  // compute a non-shipped chart via settings ante 0.5bb
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const field = (label) => d.locator('label.field', { hasText: label }).locator('input, select').first();
  await field('Ante').selectOption('bb');
  await field('Mức ante (bb)').fill('0.5');
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
  await page.getByLabel('Ante').selectOption('bb:0.5');
  await page.getByRole('button', { name: /Tính chart/ }).click();
  await page.waitForSelector('.nc-grid', { timeout: 120000 });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('gto.nashCharts.v2') || '[]'));
  info('B-19: stored keys after compute', stored.map((e) => e.key));
  const nonShipped = stored.find((e) => e.key.endsWith('|bb|0.5'));
  const shippedKey = `${n}|${shippedAnte.replace(':', '|')}`;
  await ctx.close();
  if (!nonShipped) return rec('B-19: could not obtain a stored chart file', false);
  // 2. fresh context: localStorage holds the 0.5bb file under the SHIPPED key → the shipped file must still be shown
  // relabel the 0.5bb chart as the shipped setup (storedCharts checks chartKey(decoded) === key)
  const [, aType, aAmt] = shippedKey.split('|');
  const forged = { ...nonShipped.file, chart: { ...nonShipped.file.chart, ante: { type: aType, amount: +aAmt } } };
  const list = JSON.stringify([{ key: shippedKey, file: forged }]);
  const { ctx: c2, page: p2, errs: e2 } = await newPage(browser, vp(1280), BASE, `localStorage.setItem('gto.nashCharts.v2', ${JSON.stringify(list)})`);
  await tab(p2, 'Push/Fold');
  await p2.getByRole('button', { name: 'Nash chart', exact: true }).click();
  await p2.waitForSelector('.nc-grid', { timeout: 30000 });
  await p2.waitForTimeout(500);
  const shown = await p2.locator('.nc-grid .nc-cell').evaluateAll((cs) => cs.slice(0, 30).map((c) => c.querySelector('.nc-val').textContent).join(','));
  const fake = nonShipped.file ? true : false;
  rec(`B-19 UI: a stored file under the shipped key ${shippedKey} does not shadow the shipped chart`, shown === shipped, { shipped: shipped.slice(0, 80), shown: shown.slice(0, 80), fake });
  // 3. after another on-demand compute, the shipped key is pruned from storage
  info('B-19: storage after load (untouched until next write)', (await p2.evaluate(() => JSON.parse(localStorage.getItem('gto.nashCharts.v2') || '[]'))).map((e) => e.key));
  rec('B-19: no console errors', errs.length + e2.length === 0, [...errs, ...e2].join(' | '));
  await c2.close();
}

async function preflopDefaults(browser) {
  const rows = [];
  for (let seat = 1; seat <= 8; seat++) {
    const { ctx, page, errs } = await newPage(browser, vp(1280));
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Ghế của bạn (hero)' }).locator('input').fill(String(seat));
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
    await tab(page, 'Study');
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    const idle = () => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results'), null, { timeout: 120000 });
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
    await idle();
    const row = { seat };
    for (const [k, radio] of [['rfi', null], ['vsRaise', 'Gặp open raise'], ['vsJam', 'Gặp open shove']]) {
      if (radio) {
        await page.getByRole('radio', { name: radio, exact: true }).check();
        const re = k === 'vsRaise' ? ' vs .* open ' : ' vs .* shove';
        await page.waitForFunction((r) => new RegExp(r).test(document.querySelector('h3.pf-title')?.textContent || ''), re, { timeout: 120000 });
        await idle();
        await page.waitForFunction(() => !document.querySelector('.pfs-results .warn'), null, { timeout: 120000 }).catch(() => {});
      }
      const t = (await page.locator('h3.pf-title').textContent()).trim().split(' — ')[0];
      const note = (await page.locator('.pf-hero-note').count()) ? await page.locator('.pf-hero-note').textContent() : '';
      const rare = await page.locator('.st-rare').count();
      row[k] = `${t}${note ? ` [${note}]` : ''}${rare ? ' [rare]' : ''}`;
    }
    row.errs = errs.length;
    rows.push(row);
    info(`B-63 seat ${seat}`, row);
    await ctx.close();
  }
  // expected per BACKLOG AC 13/14 (button seat 1, 8-max: seat 4 = UTG ... 1 = BTN, 2 = SB, 3 = BB)
  const exp = {
    1: ['BTN open', 'BTN vs CO', 'BTN vs CO'], 2: ['SB open', 'SB vs BTN', 'SB vs BTN'], 3: [null, 'BB vs BTN', 'BB vs SB'],
    4: ['UTG open', 'BB vs BTN', 'BB vs SB'],
  };
  for (const [seat, [rfi, vr, vj]] of Object.entries(exp)) {
    const r = rows.find((x) => x.seat === +seat);
    rec(`B-63 seat ${seat}: vsRaise ${vr}, vsJam ${vj}${rfi ? `, RFI ${rfi}` : ''}`, r.vsRaise.startsWith(vr) && r.vsJam.startsWith(vj) && (!rfi || r.rfi.startsWith(rfi)), r);
  }
  rec('B-63: a UTG settings hero shows the note on facing nodes', /UTG không gặp open → BB/.test(rows.find((x) => x.seat === 4).vsRaise));
  rec('B-63: no console errors', rows.every((r) => r.errs === 0));
}

async function emptyStates(browser) {
  for (const w of [390, 1280]) {
    const { ctx, page, errs } = await newPage(browser, vp(w, 844, w < 500));
    await tab(page, 'Equity');
    const st = await page.evaluate(() => ({ eq: [...document.querySelectorAll('.eq')].map((e) => e.textContent), bars: document.querySelectorAll('.eq-bar').length, hint: document.querySelector('.eq-hint')?.textContent, sw: document.documentElement.scrollWidth }));
    rec(`B-74a ${w}: equity empty state`, st.eq.every((t) => t === '—') && st.bars === 0 && /Tính equity/.test(st.hint || '') && st.sw <= w, st);
    // add a player then remove → still "—"?
    const add = page.getByRole('button', { name: /Thêm người chơi|\+ người/ });
    if (await add.count()) {
      await add.first().click();
      const eq3 = await page.locator('.eq').allTextContents();
      rec(`B-74a ${w}: added player row shows "—"`, eq3.length >= 3 && eq3.every((t) => t === '—'), eq3);
    }
    await page.getByRole('button', { name: 'Tính equity' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.eq-bar').length > 0, null, { timeout: 30000 });
    // change an input after a result: stale bars?
    const inputs = page.locator('main input[type=text], main input:not([type])');
    info(`B-74a ${w}: inputs`, await inputs.count());
    if (await inputs.count()) {
      await inputs.first().fill('AA');
      const after = await page.evaluate(() => ({ eq: [...document.querySelectorAll('.eq')].map((e) => e.textContent), bars: document.querySelectorAll('.eq-bar').length, hint: !!document.querySelector('.eq-hint') }));
      info(`B-74a ${w}: after editing player 1 post-result (result kept or cleared?)`, after);
    }
    // error path: invalid card
    if (await inputs.count()) {
      await inputs.first().fill('ZZ');
      await page.getByRole('button', { name: 'Tính equity' }).click();
      await page.waitForTimeout(800);
      const s2 = await page.evaluate(() => ({ eq: [...document.querySelectorAll('.eq')].map((e) => e.textContent), bars: document.querySelectorAll('.eq-bar').length, hint: !!document.querySelector('.eq-hint'), err: document.querySelector('main .error')?.textContent }));
      rec(`B-74a ${w}: invalid input → error shown, hint hidden`, !!s2.err && !s2.hint, s2);
    }
    rec(`B-74a ${w}: no console errors`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
}

async function allTabs(browser) {
  for (const w of [390, 768, 1440]) {
    const { ctx, page, errs } = await newPage(browser, vp(w, 844, w < 1000));
    const over = [];
    for (const t of TABS) {
      await tab(page, t);
      await page.waitForTimeout(1200);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      if (sw > w) over.push(`${t}:${sw}`);
      const eb = await page.locator('text=Đã xảy ra lỗi').count();
      if (eb) over.push(`${t}: error boundary`);
    }
    rec(`all tabs ${w}: no horizontal overflow / error boundary`, over.length === 0, over.join(' | '));
    rec(`all tabs ${w}: no console/page errors`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  const sections = { headerAtWidths, popover, ranges, workerCrash, storedShipped, preflopDefaults, emptyStates, allTabs };
  for (const [k, f] of Object.entries(sections)) {
    if (ONLY.length && !ONLY.includes(k)) continue;
    try { await f(browser); } catch (e) { rec(`${k} crashed`, false, e.stack); }
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
