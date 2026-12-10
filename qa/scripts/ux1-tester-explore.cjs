// UX-1 tester exploration (round UX-1): dogfood findings U-5/6/11/13, D-1/2/4/5/6/8/9 at 390 / 768 / 1440px, a
// keyboard-only drill run (start → answer → next → report → Drill lại), action colours on every grid, the stage note,
// the drawer footer, Vietnamese Equity errors and contrast ratios computed from computed styles.
// Usage: node qa/scripts/ux1-tester-explore.cjs [baseUrl] [shotsDir]. Writes screenshots only if shotsDir is given.
const { chromium } = require('playwright');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:4175/';
const SHOTS = process.argv[3] || null;
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: pass === 'info' ? true : !!pass, detail });
  const tag = pass === 'info' ? 'INFO' : pass ? 'PASS' : 'FAIL';
  console.log(`${tag}  ${name}${detail ? '  -- ' + String(detail).slice(0, 300) : ''}`);
};
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold 8–9 người', 'ICM'];
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); };

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('.dr-start');
  return { ctx, page };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')
  && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const session = async (page) => +(await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
const cards = (page) => page.locator('.dr-spot .hand').textContent();
const css = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth);
const active = (page) => page.evaluate(() => {
  const a = document.activeElement;
  if (!a) return null;
  const s = getComputedStyle(a);
  return { tag: a.tagName, cls: String(a.className), text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50), ow: s.outlineWidth, os: s.outlineStyle, oc: s.outlineColor };
});
const inView = (b, w, h) => !!b && b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= w + 0.5 && b.y + b.height <= h + 0.5;

// In-page contrast helpers (WCAG 2.x). bgOf composites ancestor backgrounds; pass an explicit fg/bg to override.
const CONTRAST_FN = `
  window.__parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  window.__over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  window.__lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  window.__ratio = (a, b) => { const x = __lum(a), y = __lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  window.__bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = __parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } } let bg = [15, 20, 25, 1]; for (let i = stack.length - 1; i >= 0; i--) bg = __over(stack[i], bg); return bg; };
  window.__textContrast = (el, under) => { const fg = __parse(getComputedStyle(el).color); let bg; if (under) { const u = __parse(under); const own = __parse(getComputedStyle(el).backgroundColor); bg = own && own[3] > 0 ? __over(own, u) : u; } else bg = __bgOf(el); return __ratio(__over(fg, bg), bg); };
`;
const contrast = (loc, under) => loc.evaluate((el, u) => window.__textContrast(el, u), under || null);

async function forceMistakes(page, n, tapper) {
  let bad = 0;
  for (let i = 0; i < 40 && bad < n; i++) {
    await page.locator(i % 2 === 0 ? '.dr-spot button.dr-play' : '.dr-spot button.dr-act-fold')[tapper]();
    await page.waitForSelector('.dr-feedback');
    const g = (await page.locator('.dr-feedback').getAttribute('class')).match(/dr-g-(\w+)/)[1];
    if (['inaccuracy', 'mistake', 'blunder'].includes(g)) bad++;
    if (bad < n) { await page.getByRole('button', { name: /^Tiếp/ })[tapper](); await spotReady(page); }
  }
  return bad;
}

// ---------------------------------------------------------------- per-viewport sweep (390 touch / 768 / 1440)
async function sweep(browser, W, H, touch) {
  const tag = `${W}${touch ? 't' : ''}`;
  const opts = { viewport: { width: W, height: H }, ...(touch ? { isMobile: true, hasTouch: true } : {}) };
  const tapper = touch ? 'tap' : 'click';
  let { ctx, page } = await newPage(browser, opts);
  // D-2 / U-13: landing.
  const sb = await page.locator('.dr-start').boundingBox();
  rec(`${tag} D-2: "Bắt đầu drill" ${W >= 768 ? 'fully above the fold' : 'top < fold'}`, W >= 768 ? inView(sb, W, H) : sb.y < H, JSON.stringify(sb));
  rec(`${tag} D-2: Cấu hình closed and Cách chấm điểm closed on load`, !(await page.locator('details.dr-config').evaluate((d) => d.open)) && !(await page.locator('details.dr-grading').evaluate((d) => d.open)));
  const paras = await page.locator('.drill > .panel').first().evaluate((p) => Array.from(p.querySelectorAll('p')).filter((x) => x.offsetParent && !x.closest('details:not([open])')).length);
  rec(`${tag} U-13: visible paragraphs in the drill panel before a session`, paras <= 2, `visible <p> = ${paras}`);
  rec(`${tag} D-2: 0 decisions shows dashes`, /Accuracy: — · EV mất: —/.test(await page.locator('.dr-session').textContent()));
  await shot(page, `ux1x-${tag}-landing.png`);
  // D-4: page-level overflow on every tab.
  const sw = [];
  for (const t of TABS) {
    await tab(page, t);
    await page.waitForTimeout(t === 'Trainer' ? 300 : 1200);
    if (t === 'ICM') await page.waitForFunction(() => /\d/.test(document.querySelector('.icm-table tr.hero td.eqc')?.textContent || ''), null, { timeout: T });
    sw.push(`${t}=${await overflow(page)}`);
  }
  rec(`${tag} D-4: scrollWidth ≤ ${W} on every tab`, sw.every((x) => +x.split('=')[1] <= W), sw.join(' '));
  // U-6b / D-4: ICM $EV visible.
  await page.locator('.icm-table').evaluate((t) => { t.parentElement.scrollLeft = 0; });
  const th = await page.locator('.icm-table th', { hasText: '$EV (% pool)' }).boundingBox();
  const th2 = await page.locator('.icm-table th', { hasText: '$EV (buy-in)' }).boundingBox();
  const td = await page.locator('.icm-table tr.hero td.eqc').boundingBox();
  rec(`${tag} U-6b: ICM "$EV (% pool)" header + hero $EV inside the viewport`, th.x + th.width <= W && td.x + td.width <= W, `th.right=${(th.x + th.width).toFixed(0)} td.right=${(td.x + td.width).toFixed(0)} $EV(buy-in).right=${(th2.x + th2.width).toFixed(0)}`);
  const hint = await page.locator('.icm-scroll-hint').isVisible();
  const scrolls = await page.locator('.icm-table').evaluate((t) => t.parentElement.scrollWidth > t.parentElement.clientWidth);
  rec(`${tag} D-4: ICM scroll hint shown iff ≤ 560px`, hint === (W <= 560), `hint=${hint} tableScrolls=${scrolls}`);
  if (!hint && scrolls) rec(`${tag} D-4: ICM table scrolls horizontally but no hint is shown`, false, 'table wider than its scroll box above 560px');
  await shot(page, `ux1x-${tag}-icm.png`);
  // D-9: drawer.
  await page.locator('button.settings-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await dialog.getByRole('button', { name: 'Lưu' }).waitFor();
  await page.locator('.drawer').evaluate((d) => { d.scrollTop = 0; });
  const save = await dialog.getByRole('button', { name: 'Lưu' }).boundingBox();
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: save.x + save.width / 2, y: save.y + save.height / 2 });
  const cb = await dialog.getByRole('button', { name: 'Đóng' }).boundingBox();
  rec(`${tag} D-9: Lưu visible at drawer top, ✕ ≥ 40×40`, inView(save, W, H) && hit === 'Lưu' && cb.width >= 40 && cb.height >= 40, `save=${JSON.stringify(save)} close=${cb.width}x${cb.height}`);
  await page.locator('.drawer').evaluate((d) => { d.scrollTop = d.scrollHeight; });
  await page.waitForTimeout(100);
  const gap = await page.evaluate(() => { const d = document.querySelector('.drawer').getBoundingClientRect(); const f = document.querySelector('.drawer-footer').getBoundingClientRect(); return { gap: +(d.bottom - f.bottom).toFixed(1), fb: f.bottom, db: d.bottom }; });
  rec(`${tag} D-9: drawer scrolled to the bottom: footer meets the drawer edge`, Math.abs(gap.gap) <= 1.5, JSON.stringify(gap));
  // Focus not obscured: Tab through the drawer; no focused control may sit under the sticky footer.
  await page.locator('.drawer').evaluate((d) => { d.scrollTop = 0; });
  await dialog.getByRole('button', { name: 'Đóng' }).focus();
  const hidden = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const a = document.activeElement; const f = document.querySelector('.drawer-footer');
      if (!a || f.contains(a)) return null;
      const b = a.getBoundingClientRect(); const fb = f.getBoundingClientRect();
      const s = getComputedStyle(a);
      return { label: a.getAttribute('aria-label') || a.textContent.trim().slice(0, 30) || a.tagName, covered: b.bottom > fb.top + 1 && b.top < fb.bottom, ring: parseFloat(s.outlineWidth) >= 2 && s.outlineStyle !== 'none' };
    });
    if (r && (r.covered || !r.ring)) hidden.push(r);
  }
  rec(`${tag} D-9: tabbing through the drawer: no focused control hidden behind the sticky footer, all have a ring`, hidden.length === 0, JSON.stringify(hidden.slice(0, 5)));
  await page.keyboard.press('Escape');
  await ctx.close();

  // Drill: U-6c/d, D-6, report (D-4 / U-6a).
  ({ ctx, page } = await newPage(browser, opts));
  await page.locator('.dr-start')[tapper]();
  await spotReady(page);
  await page.waitForTimeout(150);
  const sum = await page.locator('.dr-spot .dr-summary').boundingBox();
  const seats = await page.locator('.dr-spot .dr-table').boundingBox();
  const btns = await page.locator('.dr-spot .dr-actions').boundingBox();
  rec(`${tag} U-6c: after start: stage line, seat list top and buttons in view`, inView(sum, W, H) && seats.y >= 0 && inView(btns, W, H), `sum.y=${sum.y.toFixed(0)} seats.y=${seats.y.toFixed(0)} btns.bottom=${(btns.y + btns.height).toFixed(0)} H=${H}`);
  const kbd = await css(page.locator('.dr-spot .kbd').first(), 'display');
  rec(`${tag} U-6d: key hints ${touch ? 'hidden' : 'shown'}`, touch ? kbd === 'none' : kbd !== 'none', kbd);
  await shot(page, `ux1x-${tag}-hand.png`);
  // D-6: answer the worse action on purpose when possible: fold first.
  await page.locator('.dr-spot button.dr-act-fold')[tapper]();
  await page.waitForSelector('.dr-feedback');
  const marks = await page.locator('.dr-spot .dr-actions button').evaluateAll((bs) => bs.map((b) => ({ t: b.innerText.trim().replace(/\s+/g, ' '), p: b.getAttribute('aria-pressed'), c: b.className, o: getComputedStyle(b).opacity, ow: getComputedStyle(b).outlineWidth, oc: getComputedStyle(b).outlineColor })));
  const fold = marks.find((m) => /dr-act-fold/.test(m.c));
  const best = marks.filter((m) => /tốt nhất/.test(m.t));
  rec(`${tag} D-6: chosen Fold pressed, outlined, opaque; one "✓ tốt nhất"; Tiếp primary`, fold.p === 'true' && /dr-chosen/.test(fold.c) && fold.o === '1' && fold.ow === '2px' && best.length === 1
    && marks.some((m) => /^Tiếp/.test(m.t) && /primary/.test(m.c)), JSON.stringify(marks));
  await shot(page, `ux1x-${tag}-answered.png`);
  await page.getByRole('button', { name: /^Tiếp/ })[tapper]();
  await spotReady(page);
  const bad = await forceMistakes(page, 3, tapper);
  rec(`${tag} setup: ≥ 3 mistakes`, bad >= 3, `bad=${bad}`);
  await page.getByRole('button', { name: 'Báo cáo phiên' })[tapper]();
  await page.waitForSelector('.dr-report .dr-worst');
  await page.waitForTimeout(200);
  const wt = await page.locator('.dr-worst').evaluate((t) => ({ sw: t.scrollWidth, cw: t.clientWidth, psw: t.parentElement.scrollWidth, pcw: t.parentElement.clientWidth, disp: getComputedStyle(t.querySelector('tbody tr')).display }));
  rec(`${tag} D-4 / U-6a: report open: page scrollWidth ≤ ${W}`, (await overflow(page)) <= W, `sw=${await overflow(page)} worst=${JSON.stringify(wt)}`);
  rec(`${tag} D-4: worst table ${W <= 560 ? 'stacked cards' : 'normal table'}, no horizontal scroll inside`, (W <= 560 ? wt.disp === 'block' : wt.disp === 'table-row') && wt.psw <= wt.pcw, JSON.stringify(wt));
  if (W <= 560) {
    // Every stacked block keeps the 9 fields and line 1 does not wrap into more than 2 visual lines.
    const lines = await page.locator('.dr-worst tbody tr').evaluateAll((trs) => trs.map((tr) => { const tds = Array.from(tr.children); const tops = new Set(tds.map((t) => Math.round(t.getBoundingClientRect().top))); return { n: tds.length, rows: tops.size, h: Math.round(tr.getBoundingClientRect().height), text: tr.innerText.replace(/\n/g, ' ⏎ ') }; }));
    rec(`${tag} D-4: stacked mistake cards`, 'info', JSON.stringify(lines.slice(0, 2)));
  }
  await shot(page, `ux1x-${tag}-report.png`);
  await page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ })[tapper]();
  await spotReady(page);
  await page.waitForTimeout(150);
  const sum2 = await page.locator('.dr-spot .dr-summary').boundingBox();
  const btn2 = await page.locator('.dr-spot .dr-actions').boundingBox();
  rec(`${tag} U-6c: Drill lại: stage line + buttons in view`, inView(sum2, W, H) && inView(btn2, W, H), `sum.y=${sum2.y.toFixed(0)} btns.bottom=${(btn2.y + btn2.height).toFixed(0)}`);
  rec(`${tag} D-4: page scrollWidth after Drill lại`, (await overflow(page)) <= W, `sw=${await overflow(page)}`);
  await ctx.close();

  // U-11: Equity errors.
  ({ ctx, page } = await newPage(browser, opts));
  await tab(page, 'Equity');
  const inputs = page.locator('.panel .row input.grow:not([placeholder])');
  const board = page.locator('input[placeholder="Ah7d2c"]');
  const run = async () => {
    await page.getByRole('button', { name: 'Tính equity' }).click();
    await page.waitForFunction(() => !document.querySelector('.narrow button.primary')?.disabled, null, { timeout: T });
    return (await page.locator('p.error').count()) ? (await page.locator('p.error').textContent()) : '';
  };
  const cases = [
    ['foo', 'QQ+', '', /^Không đọc được: foo$/],
    ['AsKs', 'AsQd', '', /^P1 và P2 cùng có As$/],
    ['AsKs', 'QQ+', 'Ah7d2', /^Lá bài không hợp lệ: Ah7d2$/],
    ['AsKs', 'QQ+', 'Xx7d2c', /^Lá bài không hợp lệ: Xx$/],
    ['AsKs', 'QQ+', 'Ah7d2c3s4s5s', /^Board tối đa 5 lá$/],
    ['AsKs', 'QQ+', 'AhAh', /^Lá bài bị trùng: Ah$/],
    ['AsKs', 'AA:2', '', /^Tần suất không hợp lệ trong AA:2/],
    ['AsKs', 'AA:0', '', /^Mỗi người chơi cần bài hoặc một range không rỗng$/],
    ['AsKs', 'KAs', '', /^Viết lá cao trước: KAs$/],
    ['AsKs', 'AKs-QJs', '', /^Range không hợp lệ: AKs-QJs$/],
    ['AsKs', 'ZZ', '', /^Không đọc được: ZZ$/],
    ['AsKs', '', '', /^Cần ít nhất 2 người chơi$/],
  ];
  const bad11 = [];
  for (const [a, b, bd, re] of cases) {
    await inputs.nth(0).fill(a); await inputs.nth(1).fill(b); await board.fill(bd);
    const e = await run();
    if (!re.test(e)) bad11.push(`${a}|${b}|${bd} → "${e}"`);
  }
  rec(`${tag} U-11: ${cases.length} Equity error cases are Vietnamese and name the token`, bad11.length === 0, bad11.join(' ; '));
  await ctx.close();
}

// ---------------------------------------------------------------- keyboard-only drill (1280×800)
async function keyboardOnly(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  const log = [];
  // Reach "Bắt đầu drill" with Tab only.
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => document.activeElement?.classList.contains('dr-start')); }
  const tabsTo = reached ? 'ok' : 'not reached';
  let a = await active(page);
  rec('KB: Tab reaches "Bắt đầu drill" and it shows a 2px ring', reached && parseFloat(a.ow) >= 2 && a.os !== 'none', `${tabsTo} ${JSON.stringify(a)}`);
  await page.keyboard.press('Enter');
  await spotReady(page);
  const c0 = await cards(page);
  a = await active(page);
  log.push(`after start focus=${a.cls}`);
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  rec('KB: Space right after start does not re-deal', (await cards(page)) === c0 && (await session(page)) === 0, JSON.stringify(a));
  // Answer with keys, next with Space; 6 hands.
  let ok = true;
  for (let i = 0; i < 6; i++) {
    const w = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
    await page.keyboard.press(i % 2 ? 'KeyF' : (/^Shove/.test(w) ? 'KeyS' : 'KeyC'));
    await page.waitForSelector('.dr-feedback');
    a = await active(page);
    if (!/^Tiếp/.test(a.text) || parseFloat(a.ow) < 2) { ok = false; log.push(`hand ${i}: focus ${JSON.stringify(a)}`); }
    await page.keyboard.press('Space');
    await spotReady(page);
  }
  rec('KB: 6 hands answered with S/C/F + Space; Tiếp focused with a visible ring each time', ok && (await session(page)) === 6, log.join(' | '));
  // Report via keyboard: Tab from the spot to "Báo cáo phiên".
  let found = false;
  for (let i = 0; i < 60 && !found; i++) { await page.keyboard.press('Tab'); found = (await active(page)).text === 'Báo cáo phiên'; }
  a = await active(page);
  rec('KB: Tab reaches "Báo cáo phiên" with a ring', found && parseFloat(a.ow) >= 2, JSON.stringify(a));
  await page.keyboard.press('Enter');
  await page.waitForSelector('.dr-report');
  await page.waitForTimeout(200);
  a = await active(page);
  rec('KB: report opens, focus on its heading', a.tag === 'H3', JSON.stringify(a));
  const replay = page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
  if (await replay.count()) {
    let f2 = false;
    for (let i = 0; i < 40 && !f2; i++) { await page.keyboard.press('Tab'); f2 = /^Drill lại \d+ lỗi này$/.test((await active(page)).text); }
    rec('KB: Tab reaches "Drill lại N lỗi này"', f2);
    await page.keyboard.press('Enter');
    await spotReady(page);
    await page.waitForTimeout(300);
    a = await active(page);
    const c1 = await cards(page);
    const n1 = await session(page);
    await page.keyboard.press('Space');
    await page.waitForTimeout(800);
    const reportStill = await page.locator('.dr-report').count();
    rec('KB: after Drill lại the replay hand has focus; Space before answering does nothing', (await cards(page)) === c1 && (await page.locator('.dr-feedback').count()) === 0 && (await session(page)) === n1,
      `focus=${JSON.stringify(a)} report=${reportStill}`);
    const w = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
    await page.keyboard.press(/^Shove/.test(w) ? 'KeyS' : 'KeyC');
    await page.waitForSelector('.dr-feedback');
    a = await active(page);
    rec('KB: replay answered with a key, focus on Tiếp', /^Tiếp/.test(a.text), JSON.stringify(a));
  } else rec('KB: no mistakes to replay', 'info');
  await ctx.close();
}

// ---------------------------------------------------------------- action colours on every grid (1280×800)
async function colours(browser) {
  const ALLIN = 'rgb(204, 121, 167)', CALL = 'rgb(0, 158, 115)', RAISE = 'rgb(230, 159, 0)', FOLD = 'rgb(43, 54, 66)';
  const fills = (page, sel) => page.locator(sel).evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).backgroundColor))]);
  let { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  // Drill: open node mini grid + seat label. Then a call node.
  await page.locator('.dr-start').click();
  await spotReady(page);
  const w = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
  const playBg = await css(page.locator('.dr-spot button.dr-play'), 'backgroundColor');
  rec(`COL: drill ${w} button background`, playBg === (/^Shove/.test(w) ? ALLIN : CALL), playBg);
  await page.keyboard.press('KeyF');
  await page.waitForSelector('.dr-grid .grid');
  const mg = await fills(page, '.dr-grid .grid .fill');
  rec(`COL: drill mini grid (${w}) fill`, mg.length === 1 && mg[0] === (/^Shove/.test(w) ? ALLIN : CALL), mg.join());
  // Call node: switch to Tự chọn with call only.
  await page.getByLabel('Độ khó').selectOption('custom');
  await page.locator('.dr-config summary').click();
  const callBox = page.getByLabel(/call vs shove/i).first();
  const openBox = page.getByLabel(/open shove/i).first();
  if (await callBox.count() && await openBox.count()) {
    if (!(await callBox.isChecked())) await callBox.check();
    if (await openBox.isChecked()) await openBox.uncheck();
    await page.locator('.dr-start').click();
    await spotReady(page);
    const seatShove = page.locator('.dr-seat.dr-shove');
    if (await seatShove.count()) {
      rec('COL: .dr-seat.dr-shove border + label = --act-allin', (await css(seatShove.first(), 'borderTopColor')) === ALLIN && (await css(seatShove.first().locator('.dr-act'), 'color')) === ALLIN);
    }
    const cb = await css(page.locator('.dr-spot button.dr-play'), 'backgroundColor');
    rec('COL: drill Call button = --act-call', cb === CALL, cb);
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-grid .grid');
    const cg = await fills(page, '.dr-grid .grid .fill');
    rec('COL: drill mini grid (call node) fill = --act-call', cg.length === 1 && cg[0] === CALL, cg.join());
  } else rec('COL: call-node checkbox labels not found', false, 'getByLabel(/call vs shove/) / (/open shove/)');
  await ctx.close();
  // Old RFI trainer.
  ({ ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } }));
  await page.getByRole('button', { name: 'Preflop RFI (cash, cũ)' }).click();
  await page.getByRole('button', { name: 'Fold (F)', exact: true }).click();
  await page.waitForSelector('.grid .fill');
  const rf = await fills(page, '.grid .fill');
  rec('COL: old RFI trainer grid = --act-raise', rf.length === 1 && rf[0] === RAISE, rf.join());
  const rbtn = await css(page.getByRole('button', { name: 'Raise (R)' }), 'backgroundColor');
  rec('COL: RFI Raise button background (still --accent primary, not --act-raise)', 'info', rbtn);
  // Ranges.
  await tab(page, 'Ranges');
  await page.waitForSelector('.grid .fill');
  const rg = await fills(page, '.grid .fill');
  rec('COL: Ranges grid = --act-raise', rg.length === 1 && rg[0] === RAISE, rg.join());
  // Study push/fold: open then call, villain grids.
  await tab(page, 'Study');
  const pfBtn = page.getByRole('button', { name: 'Push/fold ≤ 20bb', exact: true });
  if (await pfBtn.count()) await pfBtn.click();
  const solve = async () => {
    const s = page.getByRole('button', { name: 'Solve', exact: true });
    await page.waitForTimeout(300);
    if (await s.count()) await s.click({ timeout: 3000 }).catch(() => {});
    await page.waitForSelector('.st-grid .st-cell', { timeout: T });
    await page.waitForTimeout(300);
  };
  await solve();
  let sg = await fills(page, '.st-grid:not(.st-diff) .st-cell');
  rec('COL: Study open-shove grid uses only --act-allin / --act-fold', sg.every((c) => c === ALLIN || c === FOLD) && sg.includes(ALLIN), sg.join(' '));
  await page.locator('details.st-villain summary').first().click();
  await page.waitForSelector('.st-villain .grid .fill');
  let vg = await fills(page, '.st-villain .grid .fill');
  rec('COL: Study villain grid (open node → villain calls) = --act-call', vg.length === 1 && vg[0] === CALL, vg.join());
  await page.getByText('Facing shove (call / fold)').click();
  await solve();
  sg = await fills(page, '.st-grid:not(.st-diff) .st-cell');
  rec('COL: Study call grid uses only --act-call / --act-fold', sg.every((c) => c === CALL || c === FOLD) && sg.includes(CALL), sg.join(' '));
  if (!(await page.locator('details.st-villain').first().evaluate((d) => d.open))) await page.locator('details.st-villain summary').first().click();
  await page.waitForSelector('.st-villain .grid .fill');
  vg = await fills(page, '.st-villain .grid .fill');
  rec('COL: Study villain grid (call node → villain shoves) = --act-allin', vg.length === 1 && vg[0] === ALLIN, vg.join());
  const tie = await page.locator('.st-tie').first().count() ? await css(page.locator('.st-tie').first(), 'backgroundImage') : 'none';
  rec('COL: .st-tie hatch uses --act-fold', /rgb\(43, 54, 66\)/.test(tie) || tie === 'none', tie.slice(0, 120));
  // Push/Fold multi + HU.
  await tab(page, 'Push/Fold 8–9 người');
  await page.getByRole('button', { name: 'Solve', exact: true }).click();
  await page.waitForSelector('.pf-shove + .grid .fill', { timeout: T });
  const ms = await fills(page, '.pf-shove + .grid .fill');
  const mc = await fills(page, '.pf-call + .grid .fill');
  rec('COL: Push/Fold multi shove = --act-allin, call = --act-call', ms.length === 1 && ms[0] === ALLIN && mc.length === 1 && mc[0] === CALL, `${ms} / ${mc}`);
  await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
  await page.getByRole('button', { name: 'Solve', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.grid').length >= 2, null, { timeout: T });
  const hu = await page.locator('.grid').evaluateAll((gs) => gs.map((g) => [...new Set(Array.from(g.querySelectorAll('.fill')).map((f) => getComputedStyle(f).backgroundColor))].join()));
  rec('COL: HU push = --act-allin, call = --act-call', hu[0] === ALLIN && hu[1] === CALL, hu.join(' / '));
  // Legend presence (D-10, not in UX-1 scope): info only.
  rec('COL: legends next to the Push/Fold grids (D-10, out of UX-1 scope)', 'info', `legend elements: ${await page.locator('.st-legend, .nc-legend, .legend').count()}`);
  await ctx.close();
}

// ---------------------------------------------------------------- stage note + reset link (1280×800)
async function stageNote(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  const setStage = async (s) => {
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.getByLabel('Giai đoạn').selectOption(s);
    await d.getByRole('button', { name: 'Lưu' }).click();
    await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  };
  const opts = await page.evaluate(() => 0);
  const summary = () => page.locator('.dr-config summary').textContent();
  await setStage('ftBubble');
  const s1 = await summary();
  rec('STAGE: settings ftBubble → summary suffix "(gần nhất với thiết lập giải: …)" while closed', /gần nhất với thiết lập giải/.test(s1), s1);
  await page.locator('.dr-config summary').click();
  const n1 = await page.locator('.dr-config p.dr-stage-note').textContent().catch(() => '');
  rec('STAGE: ftBubble → nearest note names Bàn cuối', /dùng gần nhất: /.test(n1) && (await page.getByLabel('Giai đoạn').inputValue()) === 'finalTable', `${n1} value=${await page.getByLabel('Giai đoạn').inputValue()}`);
  // Override then reset with the keyboard only.
  await page.getByLabel('Giai đoạn').selectOption('early');
  const link = page.getByRole('button', { name: 'Theo thiết lập giải' });
  await link.focus();
  const ring = await active(page);
  await page.keyboard.press('Enter');
  rec('STAGE: reset link reachable, focus ring ≥ 2px, Enter resets to finalTable', parseFloat(ring.ow) >= 2 && (await page.getByLabel('Giai đoạn').inputValue()) === 'finalTable', JSON.stringify(ring));
  const after = await active(page);
  rec('STAGE: focus after the reset link disappears', 'info', JSON.stringify(after));
  // Link contrast on panel.
  await page.getByLabel('Giai đoạn').selectOption('bubble');
  await page.addScriptTag({ content: CONTRAST_FN });
  const lc = await contrast(page.getByRole('button', { name: 'Theo thiết lập giải' }));
  rec('STAGE: reset link text contrast ≥ 4.5', lc >= 4.5, lc.toFixed(2));
  // Active drill + override: the start button reads "Áp dụng & chia lại".
  await page.getByRole('button', { name: 'Theo thiết lập giải' }).click();
  await page.locator('.dr-start').click();
  await spotReady(page);
  await page.locator('.dr-config summary').click();
  await page.getByLabel('Giai đoạn').selectOption('itm');
  rec('STAGE: override during a run → "Áp dụng & chia lại" + note', /Áp dụng/.test(await page.locator('.dr-start').textContent()) && (await page.locator('span.dr-stage-note').count()) === 1);
  await setStage('early');
  rec('STAGE: settings back to early with draft itm → override note says Đầu giải', /khác thiết lập giải: Đầu giải/.test(await summary()), await summary());
  await ctx.close();
}

// ---------------------------------------------------------------- contrast spot checks (1280×800)
async function contrasts(browser) {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  await page.addScriptTag({ content: CONTRAST_FN });
  const out = [];
  const check = async (name, loc, min, under) => {
    if (!(await loc.count())) { out.push(`${name}: n/a`); return; }
    const r = await contrast(loc.first(), under);
    rec(`CONTRAST: ${name} ≥ ${min}`, r >= min, r.toFixed(2));
  };
  // Borders (non-text, ≥ 3) against the panel.
  const borderRatio = (loc) => loc.evaluate((el) => __ratio(__parse(getComputedStyle(el).borderTopColor), __bgOf(el.parentElement)));
  const br = await borderRatio(page.getByLabel('Độ khó'));
  rec('CONTRAST: select border vs panel ≥ 3', br >= 3, br.toFixed(2));
  await check('muted intro text on panel', page.locator('.drill > .panel > p.muted').first(), 4.5);
  await check('"Bắt đầu drill" text on accent', page.locator('.dr-start'), 4.5);
  await page.locator('.dr-start').click();
  await spotReady(page);
  await check('Shove/Call text on action fill', page.locator('.dr-spot button.dr-play'), 4.5);
  await check('Fold button text', page.locator('.dr-spot button.dr-act-fold'), 4.5);
  await page.addScriptTag({ content: CONTRAST_FN });
  // Force a blunder-ish answer to get red chips.
  let gotBad = false;
  for (let i = 0; i < 20 && !gotBad; i++) {
    await page.keyboard.press(i % 2 ? 'KeyF' : ((await page.locator('.dr-spot button.dr-play').textContent()).startsWith('Shove') ? 'KeyS' : 'KeyC'));
    await page.waitForSelector('.dr-feedback');
    const g = (await page.locator('.dr-feedback').getAttribute('class')).match(/dr-g-(\w+)/)[1];
    if (g === 'mistake' || g === 'blunder') { gotBad = true; break; }
    await page.keyboard.press('Space'); await spotReady(page);
  }
  await check('Mistake/Blunder chip on its cell bg', page.locator('.dr-feedback .dr-grade'), 4.5);
  await check('negative EV cell (.error)', page.locator('.dr-feedback td.error'), 4.5);
  await check('"✓ tốt nhất" badge on its button', page.locator('.dr-best'), 4.5);
  await check('"Tiếp (Space)" text on accent', page.getByRole('button', { name: /^Tiếp/ }), 4.5);
  await check('mini grid .cell-label on pill over the fill', page.locator('.dr-grid .grid .cell').filter({ has: page.locator('.fill[style*="width: 100%"]') }).locator('.cell-label'), 4.5,
    await page.locator('.dr-grid .grid .fill').first().evaluate((f) => getComputedStyle(f).backgroundColor));
  const chosen = page.locator('.dr-spot button.dr-chosen');
  const oc = await chosen.evaluate((b) => __ratio(__parse(getComputedStyle(b).outlineColor), __bgOf(b.parentElement)));
  rec('CONTRAST: chosen-button grade outline vs panel ≥ 3', oc >= 3, oc.toFixed(2));
  // Ranges: label pill over the raise fill and over an empty cell; danger "×" in Equity; error text.
  await tab(page, 'Ranges');
  await page.waitForSelector('.grid .cell-label');
  await check('Ranges .cell-label on pill over --act-raise', page.locator('.grid .cell').filter({ has: page.locator('.fill[style*="width: 100%"]') }).locator('.cell-label'), 4.5, 'rgb(230, 159, 0)');
  await check('Ranges .cell-label on an empty cell', page.locator('.grid .cell').filter({ has: page.locator('.fill[style*="width: 0%"]') }).locator('.cell-label'), 4.5);
  await tab(page, 'Equity');
  await page.getByRole('button', { name: '+ Người chơi' }).click();
  await check('Equity remove "×" (button.link.danger)', page.locator('button.danger'), 4.5);
  await page.locator('.panel .row input.grow:not([placeholder])').first().fill('foo');
  await page.getByRole('button', { name: 'Tính equity' }).click();
  await page.waitForSelector('p.error');
  await check('Equity .error text on panel', page.locator('p.error'), 4.5);
  const ib = await borderRatio(page.locator('.panel .row input.grow').first());
  rec('CONTRAST: Equity input border vs panel ≥ 3', ib >= 3, ib.toFixed(2));
  // Study: st-hand / st-freq on their pill over the fills.
  await tab(page, 'Study');
  const s = page.getByRole('button', { name: 'Solve', exact: true });
  if (await s.count()) await s.click();
  await page.waitForSelector('.st-grid .st-cell', { timeout: T });
  const st = await page.locator('.st-grid .st-cell .st-hand').evaluateAll((els) => {
    let min = 99, at = '';
    for (const e of els) { const r = window.__textContrast(e, getComputedStyle(e.parentElement).backgroundColor); if (r < min) { min = r; at = e.textContent; } }
    return [min, at];
  });
  rec('CONTRAST: Study .st-hand worst cell ≥ 4.5', st[0] >= 4.5, `${st[0].toFixed(2)} at ${st[1]}`);
  const sf = await page.locator('.st-grid .st-cell .st-freq').evaluateAll((els) => els.length ? Math.min(...els.map((e) => window.__textContrast(e, getComputedStyle(e.parentElement).backgroundColor))) : 99);
  rec('CONTRAST: Study .st-freq worst cell ≥ 4.5', sf >= 4.5, sf.toFixed(2));
  // Disabled buttons: legibility (informational, WCAG exempts disabled controls).
  await tab(page, 'Trainer');
  await page.waitForSelector('.dr-start');
  await ctx.close();
}

// ---------------------------------------------------------------- regressions in other tabs (1280 + 390)
async function regressions(browser) {
  for (const [W, H, touch] of [[1280, 800, false], [390, 844, true]]) {
    const { ctx, page } = await newPage(browser, { viewport: { width: W, height: H }, ...(touch ? { isMobile: true, hasTouch: true } : {}) });
    // Header focus order: skip link first; Tab through the header: every focused element has a ring.
    if (!touch) {
      const bad = [];
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        const a = await active(page);
        if (parseFloat(a.ow) < 2 || a.os === 'none') bad.push(a);
      }
      rec(`REG ${W}: header Tab order has rings`, bad.length === 0, JSON.stringify(bad.slice(0, 3)));
    }
    // Ranges import/export round trip and invalid input.
    await tab(page, 'Ranges');
    const ta = page.locator('textarea');
    await ta.fill('QQ+, AKs, A5s:0.5');
    await page.getByRole('button', { name: 'Import' }).click();
    await page.getByRole('button', { name: 'Export' }).click();
    const exp = await ta.inputValue();
    await ta.fill('AKx');
    await page.getByRole('button', { name: 'Import' }).click();
    const err = await page.locator('p.error').textContent().catch(() => '');
    rec(`REG ${W}: Ranges import/export round trip + Vietnamese error`, /\bQQ\b/.test(exp) && /\bKK\b/.test(exp) && /A5s:0\.50?\b/.test(exp) && /^Không đọc được: AKx$/.test(err), `${exp} | ${err}`);
    // ICM hero switch via the merged radio.
    await tab(page, 'ICM');
    await page.waitForSelector('.icm-table td.eqc');
    await page.getByLabel('Ghế 3 là bạn').check();
    rec(`REG ${W}: ICM hero switch through the merged seat cell`, (await page.locator('.icm-table tr.hero td').first().textContent()).trim() === '3');
    const labelClick = await page.locator('.icm-table tbody tr').nth(1).locator('label.icm-seat').evaluate((l) => l.tagName);
    rec(`REG ${W}: ICM field-group rows align with the header`, await page.locator('.icm-table').evaluate((t) => {
      const head = Array.from(t.querySelectorAll('thead th')).reduce((s, th) => s + (th.colSpan || 1), 0);
      const muted = t.querySelector('tbody tr.muted');
      const hero = t.querySelector('tbody tr.hero');
      const span = (tr) => Array.from(tr.children).reduce((s, td) => s + (td.colSpan || 1), 0);
      return !muted || (span(muted) <= head && span(hero) === head);
    }), labelClick);
    // Old RFI trainer keys.
    await tab(page, 'Trainer');
    await page.getByRole('button', { name: 'Preflop RFI (cash, cũ)' }).click();
    const rb = page.locator('.panel button.primary').first();
    const rn = (await rb.innerText()).trim();
    rec(`REG ${W}: RFI Raise button text ${touch ? 'without' : 'with'} the (R) hint`, touch ? rn === 'Raise' : rn === 'Raise (R)', rn);
    if (!touch) {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('KeyR');
      await page.waitForSelector('p.ok, .panel p.error');
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);
      rec(`REG ${W}: RFI R + Space still work`, (await page.locator('.panel p.ok, .panel p.error').count()) === 0);
    }
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const run = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try { await fn(); } catch (e) { rec(`${name}: crashed`, false, e.message.split('\n').slice(0, 8).join(' / ')); }
  };
  try {
    await run('sweep390', () => sweep(browser, 390, 844, true));
    await run('sweep768', () => sweep(browser, 768, 1024, false));
    await run('sweep1440', () => sweep(browser, 1440, 900, false));
    await run('keyboard', () => keyboardOnly(browser));
    await run('colours', () => colours(browser));
    await run('stage', () => stageNote(browser));
    await run('contrast', () => contrasts(browser));
    await run('regressions', () => regressions(browser));
  } finally {
    rec('no page errors / console errors', errors.length === 0, errors.join(' | '));
    await browser.close();
    const f = results.filter((r) => !r.pass);
    console.log(`\n${results.length - f.length}/${results.length} passed`);
    process.exit(f.length ? 1 : 0);
  }
})();
