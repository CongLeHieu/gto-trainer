// Browser checks of the shipped preflop grid (B-43, Phase 3 batch 1b; docs/PREFLOP.md §8.4 / §8.5).
// Usage: node qa/scripts/p3b-tester.cjs [baseUrl]   (a `vite preview` of the build, default http://localhost:4177/)
// Covers: grid load (+ prefetch of the family), instant stack switch, "Stack khác" on-demand solve, off-grid settings
// (1a slider + notice), a failed fetch and a stale file (fallback solve + notice), the mobile layout. Writes nothing
// under qa/reports.
const { chromium } = require('playwright');
const { readFileSync } = require('fs');
const { join } = require('path');

const BASE = process.argv[2] || 'http://localhost:4177/';
const GRID_ID = readFileSync(join(__dirname, '../../src/lib/preflopGridId.ts'), 'utf8').match(/PREFLOP_GRID_ID = '([0-9a-f]+)'/)[1];
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

/** A fresh context + page on the preflop Study view; `route` (optional) intercepts the grid files. */
async function open(browser, { viewport = { width: 1280, height: 1000 }, route, allowErrors = false } = {}) {
  const ctx = await browser.newContext({ viewport });
  const grid = [];
  ctx.on('request', (r) => { const m = r.url().match(/\/preflop\/([0-9a-f]+)\/(pf-[^/]+)\.json$/); if (m) grid.push(m[2]); });
  if (route) await ctx.route('**/preflop/**', route);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !allowErrors) errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  return { ctx, page, grid };
}

const idle = (page) => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results')
  && !document.querySelector('.pfs-results .warn'), null, { timeout: 120000 });
const title = async (page) => (await page.locator('h3.pf-title').textContent()).trim();
const source = async (page) => (await page.locator('.pfs-results .pf-source').textContent()).trim();
/** Runs fn while watching for a "Đang giải" status; true when none appeared. */
async function noSolveStatus(page, fn) {
  await page.evaluate(() => {
    window.__solving = false;
    window.__obs = new MutationObserver(() => { if (/Đang giải/.test(document.querySelector('.pf-status')?.textContent || '')) window.__solving = true; });
    window.__obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await fn();
  return !(await page.evaluate(() => { window.__obs.disconnect(); return window.__solving; }));
}

(async () => {
  const browser = await chromium.launch();

  // --- Grid load, prefetch, instant stack switch, Stack khác
  {
    const { ctx, page, grid } = await open(browser);
    const t0 = Date.now();
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 10000 });
    await idle(page);
    rec('grid load: default spot in < 3 s from the shipped file, badge "Dữ liệu tính sẵn"', (await source(page)) === 'Dữ liệu tính sẵn' && Date.now() - t0 < 3000,
      `${Date.now() - t0} ms, ${await source(page)}`);
    rec('grid load: the file of the family is fetched from /preflop/<gridId>/', grid[0] === 'pf-bb1-ring-o2-s25', grid.join(', '));
    const tip = await page.locator('.pfs-results .pf-source').getAttribute('title');
    rec('badge tooltip: same solver and model, rounded 0.5%, "độ chính xác ngang giải trực tiếp" (QA P3-1b P-6)', /cùng solver và cùng mô hình xấp xỉ/.test(tip) && /0\.5%/.test(tip) && /độ chính xác ngang giải trực tiếp/.test(tip), tip);
    rec('footer: decoded exploitability (sau làm tròn) and build iterations', /^Dữ liệu tính sẵn · exploitability 0\.00\d\d bb \/ khi fold tới BTN \(sau làm tròn\) · giải trước \d+ vòng lặp$/.test((await page.locator('.pf-footer').textContent()).trim()));
    await page.waitForTimeout(1500);
    const fam = [15, 20, 25, 30, 40, 50, 60].map((s) => `pf-bb1-ring-o2-s${s}`);
    rec('prefetch: the other 6 stacks of the family were fetched', fam.every((f) => grid.includes(f)), grid.join(', '));
    // Slider: 7 positions with "N bb" values.
    const slider = page.locator('#pfs-stack');
    rec('slider: snaps to the 7 grid stacks (0..6, aria-valuetext "25 bb")', (await slider.getAttribute('min')) === '0' && (await slider.getAttribute('max')) === '6'
      && (await slider.getAttribute('aria-valuetext')) === '25 bb');
    let ms = 0;
    const quiet = await noSolveStatus(page, async () => {
      const t = Date.now();
      await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '40', exact: true }).click();
      await page.waitForFunction(() => /^BTN open \(RFI\) — 40bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 10000 });
      ms = Date.now() - t;
    });
    rec('instant stack switch: 25 → 40bb in < 500 ms without "Đang giải"', quiet && ms < 500 && (await source(page)) === 'Dữ liệu tính sẵn', `${ms} ms`);
    const quiet2 = await noSolveStatus(page, async () => {
      await slider.fill('1'); // 20bb
      await page.waitForFunction(() => /— 20bb —/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 10000 });
    });
    rec('slider drag to position 1 → 20bb, no solve', quiet2 && (await slider.getAttribute('aria-valuetext')) === '20 bb', await title(page));
    // Facing node via ring for another table size: 6-max is not needed here; switch hero within the grid instead.
    await page.getByRole('radio', { name: 'Gặp open raise' }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
    await page.getByLabel('Người open').selectOption({ label: 'UTG' });
    await idle(page);
    rec('facing node from the grid: BB vs UTG open 2bb — 20bb, badge grid', /^BB vs UTG open 2bb — 20bb/.test(await title(page)) && (await source(page)) === 'Dữ liệu tính sẵn', await title(page));
    // Stack khác: disabled for empty / out of range / grid stacks; 33 solves on demand.
    const other = page.getByLabel('Stack khác (bb)');
    const giai = page.locator('.pf-other button');
    const states = [];
    for (const v of ['', '14', '61', '30', '27.5']) { await other.fill(v); states.push(await giai.isDisabled()); }
    rec('"Giải {S}bb" disabled for empty, 14, 61, a grid stack (30), 27.5', states.every(Boolean), states.join(','));
    await other.fill('33');
    rec('"Giải 33bb" enabled for 33', !(await giai.isDisabled()) && (await giai.textContent()) === 'Giải 33bb');
    await giai.click();
    await page.getByRole('status').waitFor({ timeout: 10000 });
    const st = await page.getByRole('status').textContent();
    rec('on-demand: "Đang giải…" with Huỷ', /Đang giải…/.test(st) && (await page.getByRole('button', { name: 'Huỷ' }).count()) === 1, st);
    await idle(page);
    rec('on-demand: 33bb solved, badge "Giải trực tiếp", label "(giải trực tiếp)", 1a footer', /— 33bb —/.test(await title(page)) && (await source(page)) === 'Giải trực tiếp'
      && /33 bb \(giải trực tiếp\)/.test(await page.locator('label[for=pfs-stack]').textContent())
      && /^Exploitability 0\.00\d+ bb \/ khi fold tới UTG · \d+ vòng lặp · /.test((await page.locator('.pf-footer').textContent()).trim()), `${await title(page)} | ${await source(page)}`);
    // QA P3-1b R-7: the thumb sits at the nearest grid stack (30), aria-valuetext announces the real stack.
    rec('on-demand: the slider thumb sits at the nearest grid stack (30), aria-valuetext "33 bb (giải trực tiếp)"', (await slider.inputValue()) === '3'
      && (await slider.getAttribute('aria-valuetext')) === '33 bb (giải trực tiếp)', await slider.getAttribute('aria-valuetext'));
    await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '60', exact: true }).click();
    await idle(page);
    rec('back to a grid stack (60) → badge "Dữ liệu tính sẵn"', /— 60bb —/.test(await title(page)) && (await source(page)) === 'Dữ liệu tính sẵn', await title(page));
    // Table change: 6-max is served from the same ring files (canonical sub-games).
    await page.locator('button.settings-btn').click();
    {
      const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      await d.locator('label.field', { hasText: 'Số ghế mỗi bàn' }).locator('select').selectOption('6');
      await d.getByRole('button', { name: 'Lưu' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await idle(page);
    rec('6-max: served from the ring file, badge grid, 169 cells', /^BB vs /.test(await title(page)) && (await source(page)) === 'Dữ liệu tính sẵn'
      && grid.filter((f) => /^pf-bb1-ring-o2-/.test(f)).length >= 7 && !grid.some((f) => /6max/.test(f)), `${await title(page)} | ${grid.length} files`);
    await ctx.close();
  }

  // --- Off-grid settings: open 2.3bb
  {
    const { ctx, page } = await open(browser);
    await idle(page);
    await page.locator('button.settings-btn').click();
    {
      const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      await d.locator('label.field', { hasText: 'Open size (bb)' }).locator('input').fill('2.3');
      await d.getByRole('button', { name: 'Lưu' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await idle(page);
    const notice = await page.locator('.pf-offgrid').textContent().catch(() => '');
    rec('off grid (open 2.3): "không có dữ liệu tính sẵn" notice listing the grid', notice === 'Thiết lập này không có dữ liệu tính sẵn (có sẵn: open 2 / 2.2 / 2.5bb; BB ante 1bb, ante cổ điển 12.5% hoặc không ante; stack 15/20/25/30/40/50/60bb) — mỗi stack được giải khi chọn (vài giây).', notice);
    const slider = page.locator('#pfs-stack');
    rec('off grid: 1a slider 15–60 step 1, no "Stack khác"', (await slider.getAttribute('min')) === '15' && (await slider.getAttribute('max')) === '60'
      && (await page.getByLabel('Stack khác (bb)').count()) === 0);
    rec('off grid: badge "Giải trực tiếp", title open 2.3bb spot', (await source(page)) === 'Giải trực tiếp' && /— 25bb —/.test(await title(page)), await title(page));
    await slider.fill('31');
    // Scoped: the header's save status (B-70 toast) is also a role=status for 6 s after the settings save above.
    await page.locator('.pfs-spot').getByRole('status').waitFor({ timeout: 10000 });
    rec('off grid: moving the slider solves on demand ("Đang giải")', /Đang giải/.test(await page.locator('.pfs-spot').getByRole('status').textContent()));
    await idle(page);
    rec('off grid: 31bb solved', /— 31bb —/.test(await title(page)) && (await source(page)) === 'Giải trực tiếp', await title(page));
    await ctx.close();
  }

  // --- Failed fetch → on-demand solve with the "fetch" notice
  {
    const { ctx, page, grid } = await open(browser, { route: (r) => r.abort(), allowErrors: true });
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 60000 });
    await idle(page);
    const note = await page.locator('.pf-gridnote').textContent().catch(() => '');
    rec('failed fetch: solved on demand, notice "Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp."', note === 'Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp.'
      && (await source(page)) === 'Giải trực tiếp', `${note} | ${await source(page)}`);
    const before = grid.length;
    await page.getByLabel('Vị trí hero').selectOption({ label: 'CO' });
    await idle(page);
    rec('failed fetch is not cached: the next opener of the same file fetches again', grid.length > before, `${before} → ${grid.length}`);
    await ctx.close();
  }

  // --- Stale file (another gridId in the header) → on-demand solve with the "stale" notice
  {
    const route = async (r) => {
      const resp = await r.fetch();
      const json = await resp.json();
      json.gridId = 'ffffffffff';
      await r.fulfill({ response: resp, body: JSON.stringify(json) });
    };
    const { ctx, page } = await open(browser, { route });
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 60000 });
    await idle(page);
    const note = await page.locator('.pf-gridnote').textContent().catch(() => '');
    rec('stale file: solved on demand, notice "Dữ liệu tính sẵn không đọc được hoặc không khớp phiên bản solver — đã giải trực tiếp."', note === 'Dữ liệu tính sẵn không đọc được hoặc không khớp phiên bản solver — đã giải trực tiếp.'
      && (await source(page)) === 'Giải trực tiếp', `${note} | ${await source(page)}`);
    await ctx.close();
  }

  // --- Mobile: "Stack khác" wraps below the quick buttons, no horizontal overflow
  {
    const { ctx, page } = await open(browser, { viewport: { width: 380, height: 800 } });
    await idle(page);
    const q = await page.getByRole('group', { name: 'Stack nhanh' }).boundingBox();
    const o = await page.locator('.pf-other').boundingBox();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    rec('mobile 380px: "Stack khác" row below the quick buttons, no horizontal overflow', o.y >= q.y + q.height - 1 && !overflow, `quick y ${q.y}+${q.height}, other y ${o.y}, overflow ${overflow}`);
    const b = await page.locator('.pfs-results .pf-source').boundingBox();
    rec('mobile: badge visible', b && b.width > 0);
    await ctx.close();
  }

  rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed (grid ${GRID_ID})`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
