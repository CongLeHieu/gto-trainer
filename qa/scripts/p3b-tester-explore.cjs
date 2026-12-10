// QA P3-1b tester exploration (B-43 shipped preflop grid). Usage: node qa/scripts/p3b-tester-explore.cjs [baseUrl] [section,...]
// Sections: matrix, offgrid, other, hang, corrupt, offline, rapid, mobile, tabs. Writes nothing under qa/reports.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const STACKS = [15, 20, 25, 30, 40, 50, 60];
const ANTES = [{ tag: 'bb1', type: 'bb', amount: '1' }, { tag: 'cl0.125', type: 'classic', amount: '0.125' }, { tag: 'none', type: 'none' }];

async function open(browser, { viewport = { width: 1280, height: 1000 }, route, ctxOpts = {} } = {}) {
  const ctx = await browser.newContext({ viewport, ...ctxOpts });
  const grid = [];
  const errors = [];
  const warns = [];
  ctx.on('request', (r) => { const m = r.url().match(/\/preflop\/([0-9a-f]+)\/(pf-[^/]+)\.json$/); if (m) grid.push(m[2]); });
  if (route) await ctx.route('**/preflop/**', route);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); if (m.type() === 'warning') warns.push(m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.getByRole('button', { name: 'Preflop 15–60bb (xấp xỉ)' }).click();
  return { ctx, page, grid, errors, warns };
}

const idle = (page, timeout = 120000) => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results')
  && !document.querySelector('.pfs-results .warn'), null, { timeout });
const title = (page) => page.evaluate(() => (document.querySelector('h3.pf-title')?.textContent || '').trim());
const source = (page) => page.evaluate(() => (document.querySelector('.pfs-results .pf-source')?.textContent || '').trim());
const status = (page) => page.evaluate(() => (document.querySelector('.pfs-spot [role=status]')?.textContent || '').trim());
const quick = (page, s) => page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: String(s), exact: true });

async function settings(page, { table, ante, amount, open: o, event, stage }) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  if (table !== undefined) await d.locator('label.field', { hasText: 'Số ghế mỗi bàn' }).locator('select').selectOption(String(table));
  if (event !== undefined) await d.getByLabel('Loại giải').selectOption(event);
  if (stage !== undefined) await d.getByLabel('Giai đoạn').selectOption(stage);
  if (ante !== undefined) await d.locator('label.field', { hasText: /^Ante/ }).locator('select').selectOption(ante);
  if (amount !== undefined) await d.locator('label.field', { hasText: 'Mức ante (bb)' }).locator('input').fill(amount);
  if (o !== undefined) await d.locator('label.field', { hasText: 'Open size (bb)' }).locator('input').fill(o);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}

/** Watches for any status text while fn runs; returns the set of statuses seen. */
async function watchStatus(page, fn) {
  await page.evaluate(() => {
    window.__st = [];
    window.__obs = new MutationObserver(() => { const t = document.querySelector('.pfs-spot [role=status]')?.textContent; if (t && !window.__st.includes(t)) window.__st.push(t); });
    window.__obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await fn();
  return page.evaluate(() => { window.__obs.disconnect(); return window.__st; });
}

const want = (s) => !ONLY || ONLY.includes(s);

(async () => {
  const browser = await chromium.launch();

  // ---- A. Every grid combination: table × ante × open, 7 stacks each
  if (want('matrix')) {
    const { ctx, page, grid, errors } = await open(browser);
    await idle(page);
    const slow = [];
    const bad = [];
    const statuses = new Set();
    const times = [];
    for (const table of [9, 8, 7, 6, 2]) for (const a of ANTES) for (const o of ['2', '2.2', '2.5']) {
      await settings(page, { table, ante: a.type, amount: a.amount, open: o });
      await quick(page, 25).click();
      await idle(page);
      const tag = `${table}/${a.tag}/o${o}`;
      if ((await source(page)) !== 'Dữ liệu tính sẵn') bad.push(`${tag} 25bb: ${await source(page)}`);
      const fam = table === 2 ? 'hu' : a.type === 'classic' ? `${table}max` : 'ring';
      const expect = `pf-${a.tag}-${fam}-o${o}-s25`;
      if (!grid.includes(expect)) bad.push(`${tag}: ${expect} not requested`);
      if ((await page.locator('.pf-offgrid').count()) !== 0) bad.push(`${tag}: off-grid notice shown`);
      await page.waitForTimeout(800); // prefetch
      for (const s of STACKS) {
        if (s === 25) continue;
        const t0 = Date.now();
        const seen = await watchStatus(page, async () => {
          await quick(page, s).click();
          await page.waitForFunction((s) => new RegExp(`— ${s}bb`).test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), s, { timeout: 60000 });
        });
        const ms = Date.now() - t0;
        times.push(ms);
        seen.forEach((x) => statuses.add(x));
        if (ms > 400) slow.push(`${tag} ${s}bb ${ms}ms`);
        const src = await source(page);
        if (src !== 'Dữ liệu tính sẵn') bad.push(`${tag} ${s}bb: badge ${src}`);
        if (seen.some((x) => /Đang giải/.test(x))) bad.push(`${tag} ${s}bb: solve status`);
        const cells = await page.locator('.pf-grid .pf-cell').count();
        if (cells !== 169) bad.push(`${tag} ${s}bb: ${cells} cells (rare node?) title ${await title(page)}`);
      }
    }
    times.sort((x, y) => x - y);
    rec('matrix: all 45 combos load from the grid with badge "Dữ liệu tính sẵn" and right file name', bad.length === 0, bad.slice(0, 20).join(' | '));
    rec('matrix: 270 stack switches after prefetch, all < 400 ms, no "Đang giải"', slow.length === 0, `median ${times[times.length >> 1]} ms, p95 ${times[Math.floor(times.length * 0.95)]} ms, max ${times[times.length - 1]} ms; slow: ${slow.slice(0, 10).join(', ')}; statuses seen: ${[...statuses].join(' / ')}`);
    rec('matrix: no 6max/7max/8max/9max file for bb1/none; no ring file for classic', !grid.some((f) => /^pf-(bb1|none)-\dmax/.test(f) || /^pf-cl0\.125-ring/.test(f)), '');
    rec('matrix: total distinct files fetched', true, `${new Set(grid).size} distinct / ${grid.length} requests (expect 189 distinct, requests == distinct)`);
    rec('matrix: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- B. Off-grid settings and notices
  if (want('offgrid')) {
    const { ctx, page, grid, errors } = await open(browser);
    await idle(page);
    const pko = await page.locator('.pfs-spot .warn.pf-notice').textContent().catch(() => '');
    rec('default GG PKO: chipEV notice shown, grid still used', /PKO/.test(pko) && /chipEV/.test(pko) && (await source(page)) === 'Dữ liệu tính sẵn', pko);
    const cases = [
      { name: 'open 2.3', s: { open: '2.3' } },
      { name: 'open 3', s: { open: '3' } },
      { name: 'BB ante 1.2', s: { open: '2', ante: 'bb', amount: '1.2' } },
      { name: 'BB ante 0.5', s: { ante: 'bb', amount: '0.5' } },
      { name: 'classic 0.1', s: { ante: 'classic', amount: '0.1' } },
      { name: 'classic 0.15', s: { ante: 'classic', amount: '0.15' } },
      { name: 'classic 0.125 after typing 0.12500', s: { ante: 'classic', amount: '0.12500' }, grid: true },
      { name: 'BB ante 1.0', s: { ante: 'bb', amount: '1.0' }, grid: true },
    ];
    for (const c of cases) {
      // The previous family's prefetch may still be running (legitimate): count only fetches after it settled
      // (no new grid request for 1 s).
      for (let n = -1; n !== grid.length;) { n = grid.length; await page.waitForTimeout(1000); }
      const before = grid.length;
      await settings(page, c.s);
      await quick(page, 20).click();
      await idle(page);
      const notice = await page.locator('.pf-offgrid').count();
      const slider = page.locator('#pfs-stack');
      const mn = await slider.getAttribute('min');
      const other = await page.getByLabel('Stack khác (bb)').count();
      const src = await source(page);
      if (c.grid) rec(`off-grid check: ${c.name} is ON the grid`, notice === 0 && src === 'Dữ liệu tính sẵn' && mn === '0', `notice ${notice} src ${src} min ${mn}`);
      else rec(`off grid: ${c.name} → notice, 1a slider, no "Stack khác", badge "Giải trực tiếp", no grid fetch`, notice === 1 && mn === '15' && other === 0 && src === 'Giải trực tiếp' && grid.length === before,
        `notice ${notice} min ${mn} other ${other} src ${src} fetched ${grid.slice(before).join(',')}`);
    }
    // ICM stage + freezeout
    await settings(page, { ante: 'bb', amount: '1', open: '2', event: 'freezeout', stage: 'bubble' });
    await idle(page);
    const icm = await page.locator('.pfs-spot .warn.pf-notice').textContent().catch(() => '');
    rec('ICM stage bubble: chipEV notice, grid still served', /chipEV/.test(icm) && (await source(page)) === 'Dữ liệu tính sẵn', icm);
    await settings(page, { stage: 'early' });
    await idle(page);
    rec('freezeout early: no ICM/bounty notice', (await page.locator('.pfs-spot .warn.pf-notice').count()) === 0);
    rec('offgrid: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- C. "Stack khác"
  if (want('other')) {
    const { ctx, page, errors } = await open(browser);
    await idle(page);
    const other = page.getByLabel('Stack khác (bb)');
    const btn = page.locator('.pf-other button');
    const rows = [];
    for (const v of ['15', '25', '60', '14', '61', '0', '-27', '27.5', '27', '27.0', '2.7e1', ' 27', '1e3', 'abc', '16', '59']) {
      await other.fill(v).catch(() => {});
      const actual = await other.inputValue();
      rows.push(`${JSON.stringify(v)}→${JSON.stringify(actual)}:${(await btn.isDisabled()) ? 'dis' : 'EN'}:"${(await btn.textContent()).trim()}"`);
    }
    rec('Stack khác: enabled/disabled matrix (info)', true, rows.join(' ; '));
    const okDisabled = async (v) => { await other.fill(v); return btn.isDisabled(); };
    rec('Stack khác: grid stacks 15/25/60 disabled, 14/61/27.5 disabled', (await okDisabled('15')) && (await okDisabled('25')) && (await okDisabled('60')) && (await okDisabled('14')) && (await okDisabled('61')) && (await okDisabled('27.5')));
    // Enter key
    await other.fill('27');
    await other.press('Enter');
    await page.getByRole('status').waitFor({ timeout: 10000 });
    const st = await status(page);
    rec('Stack khác: Enter on 27 starts an on-demand solve with Huỷ', /Đang giải/.test(st) && (await page.getByRole('button', { name: 'Huỷ' }).count()) === 1, st);
    await idle(page);
    const label = await page.locator('label[for=pfs-stack]').textContent();
    // QA P3-1b R-7: the thumb sits at 25, aria-valuetext announces the real stack.
    rec('27bb: label "27 bb (giải trực tiếp)", badge "Giải trực tiếp", thumb at 25', /27 bb \(giải trực tiếp\)/.test(label) && (await source(page)) === 'Giải trực tiếp'
      && (await page.locator('#pfs-stack').inputValue()) === '2' && (await page.locator('#pfs-stack').getAttribute('aria-valuetext')) === '27 bb (giải trực tiếp)', `${label} | ${await source(page)} | ${await page.locator('#pfs-stack').getAttribute('aria-valuetext')}`);
    rec('27bb: no quick button pressed', (await page.locator('[aria-label="Stack nhanh"] button[aria-pressed=true]').count()) === 0);
    // Slider back to the thumb's own position (25): does it return to a grid stack?
    await page.locator('#pfs-stack').fill('2');
    await page.waitForTimeout(300);
    const after = await page.locator('label[for=pfs-stack]').textContent();
    rec('27bb: slider set to its current thumb position (25) returns to 25bb', /25 bb/.test(after) && !/giải trực tiếp/.test(after), after);
    // Keyboard on the slider
    await page.locator('#pfs-stack').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    const k1 = await page.locator('label[for=pfs-stack]').textContent();
    rec('slider keyboard ArrowRight from thumb moves to a neighbouring grid stack', /(30|25) bb/.test(k1), k1);
    await idle(page);
    // Back to 27 (cached on main thread): instant?
    await other.fill('27');
    const t0 = Date.now();
    const seen = await watchStatus(page, async () => {
      await btn.click();
      await page.waitForFunction(() => /— 27bb/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 60000 });
    });
    rec('27bb again: served from cache without a solve', !seen.some((x) => /Đang giải/.test(x)), `${Date.now() - t0} ms, statuses ${seen.join('/')}`);
    // Huỷ on an on-demand solve, then back to grid
    await other.fill('33');
    await btn.click();
    await page.getByRole('button', { name: 'Huỷ' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await page.waitForTimeout(300);
    const afterCancel = { solveBtn: await page.getByRole('button', { name: 'Solve', exact: true }).count(), st: await status(page) };
    rec('Huỷ on 33bb: status cleared and a Solve button offered', afterCancel.solveBtn === 1 && afterCancel.st === '', JSON.stringify(afterCancel));
    await quick(page, 40).click();
    await idle(page);
    rec('after Huỷ (worker restarted): 40bb loads from the grid again', /— 40bb/.test(await title(page)) && (await source(page)) === 'Dữ liệu tính sẵn', await title(page));
    // Stack khác with an off-grid stack, then switch table: label + state?
    await other.fill('45');
    await btn.click();
    await idle(page);
    await settings(page, { table: 6 });
    await idle(page);
    rec('45bb then table 6-max: still 45bb on demand (ring canonical), label (giải trực tiếp)', /— 45bb/.test(await title(page)) && /45 bb \(giải trực tiếp\)/.test(await page.locator('label[for=pfs-stack]').textContent()), await title(page));
    // Off-grid settings while at 45 then back on grid
    await settings(page, { open: '2.3' });
    await idle(page);
    const lbl = await page.locator('label[for=pfs-stack]').textContent();
    rec('45bb on off-grid open 2.3: label has no "(giải trực tiếp)" suffix, 1a slider at 45', !/giải trực tiếp/.test(lbl) && (await page.locator('#pfs-stack').inputValue()) === '45', lbl);
    await settings(page, { open: '2' });
    await idle(page);
    rec('stack khác: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- D. A grid fetch that never answers
  if (want('hang')) {
    let hang = true;
    const route = async (r) => { if (hang && /s25\.json$/.test(r.request().url())) return; /* never answers */ await r.continue(); };
    const { ctx, page } = await open(browser, { route });
    await page.waitForTimeout(8000);
    const st = await status(page);
    rec('hanging fetch (8 s): status and cancel control', true, `status "${st}", Huỷ buttons ${await page.getByRole('button', { name: 'Huỷ' }).count()}, Solve buttons ${await page.getByRole('button', { name: 'Solve', exact: true }).count()}, results ${await page.locator('.pfs-results').count()}`);
    await quick(page, 40).click();
    await page.waitForTimeout(5000);
    rec('hanging fetch: switching to 40bb (another file) loads within 5 s', /— 40bb/.test(await title(page)) && (await status(page)) === '', `title "${await title(page)}", status "${await status(page)}"`);
    await settings(page, { open: '2.3' }); // off grid: on-demand solve
    await page.waitForTimeout(10000);
    rec('hanging fetch: an off-grid setting (open 2.3) solves within 10 s', /2\.3bb|— 40bb/.test(await title(page)) && (await status(page)) === '', `title "${await title(page)}", status "${await status(page)}", Huỷ ${await page.getByRole('button', { name: 'Huỷ' }).count()}`);
    await page.locator('nav button', { hasText: 'Equity' }).click();
    await page.locator('nav button', { hasText: 'Study' }).click();
    await page.waitForTimeout(2000);
    rec('hanging fetch: leaving and re-entering the view does not unblock', true, `status "${await status(page)}"`);
    await ctx.close();
  }

  // ---- E. Corrupted files
  if (want('corrupt')) {
    const variants = {
      'invalid JSON (truncated body)': (txt) => txt.slice(0, txt.length >> 1),
      'data base64 truncated by 8 chars': (txt) => { const j = JSON.parse(txt); j.openers = j.openers.map((o) => ({ ...o, data: o.data.slice(0, -8) })); return JSON.stringify(j); },
      // The current format is 2 (QA P3-1b R-5: checksum); another format is stale.
      'format 99': (txt) => { const j = JSON.parse(txt); j.format = 99; return JSON.stringify(j); },
      'file of another stack (s40 content)': null,
      'bytes flipped (one row value 255)': (txt) => { const j = JSON.parse(txt); j.openers = j.openers.map((o) => { const b = Buffer.from(o.data, 'base64'); b[0] = 255; return { ...o, data: b.toString('base64') }; }); return JSON.stringify(j); },
      'bytes tweaked (still valid units)': (txt) => { const j = JSON.parse(txt); j.openers = j.openers.map((o) => { const b = Buffer.from(o.data, 'base64'); for (let i = 0; i < 169; i++) b[i] = 0; return { ...o, data: b.toString('base64') }; }); return JSON.stringify(j); },
      'HTML 200 (SPA fallback)': () => '<!doctype html><html></html>',
      'empty openers array': (txt) => { const j = JSON.parse(txt); j.openers = []; return JSON.stringify(j); },
      'invalid base64 chars': (txt) => { const j = JSON.parse(txt); j.openers = j.openers.map((o) => ({ ...o, data: '@@@' + o.data })); return JSON.stringify(j); },
      'game.n = 100': (txt) => { const j = JSON.parse(txt); j.game.n = 100; return JSON.stringify(j); },
    };
    for (const [name, fn] of Object.entries(variants)) {
      const route = async (r) => {
        const url = r.request().url();
        if (!/pf-bb1-ring-o2-s25\.json$/.test(url)) return r.continue();
        const resp = await r.fetch(fn === null ? { url: url.replace('s25', 's40') } : undefined);
        const txt = await resp.text();
        await r.fulfill({ response: resp, body: fn === null ? txt : fn(txt) });
      };
      const { ctx, page, errors, warns } = await open(browser, { route });
      try { await idle(page, 60000); } catch { /* reported below */ }
      const note = await page.locator('.pf-gridnote').textContent().catch(() => '');
      rec(`corrupt: ${name}`, true, `badge "${await source(page)}", note "${note}", title "${await title(page)}", errors ${errors.length}, warn "${warns.filter((w) => /preflop grid/.test(w)).join(' / ').slice(0, 160)}"`);
      await ctx.close();
    }
  }

  // ---- F. Offline after the first load
  if (want('offline')) {
    const { ctx, page, grid, errors, warns } = await open(browser);
    await idle(page);
    await page.waitForTimeout(1500);
    await settings(page, {}); // load the settings drawer chunk while online (it is lazy)
    await ctx.setOffline(true);
    const seen = [];
    for (const s of [15, 60, 40]) {
      const st = await watchStatus(page, async () => { await quick(page, s).click(); await idle(page); });
      seen.push(`${s}:${await source(page)}:${st.join('/')}`);
    }
    rec('offline: prefetched stacks of the family still load from the grid', seen.every((x) => /Dữ liệu tính sẵn/.test(x) && !/Đang giải/.test(x)), seen.join(' ; '));
    await settings(page, { ante: 'none' });
    await idle(page);
    const note = await page.locator('.pf-gridnote').textContent().catch(() => '');
    rec('offline: another family → fallback solve with the "fetch" note', /Không tải được dữ liệu tính sẵn/.test(note) && (await source(page)) === 'Giải trực tiếp', `${note} | ${await source(page)}`);
    await ctx.setOffline(false);
    // Back online: same spot again (another stack, then back)
    await quick(page, 15).click();
    await idle(page);
    const s15 = await source(page);
    await quick(page, 40).click();
    await idle(page);
    const back = { src: await source(page), note: await page.locator('.pf-gridnote').count() };
    rec('back online: a new stack of that family loads from the grid', s15 === 'Dữ liệu tính sẵn', s15);
    rec('back online: the spot solved offline (none 40bb BTN) — what is shown', true, JSON.stringify(back));
    // Reload while offline? (the SPA itself is not offline-capable: just record)
    rec('offline: console errors (fetch failures)', true, `${errors.length} errors: ${errors.slice(0, 3).join(' | ')}; warns: ${warns.filter((w) => /preflop/.test(w)).length}`);
    await ctx.close();
  }

  // ---- G. Rapid stack switching during loads
  if (want('rapid')) {
    const { ctx, page, errors } = await open(browser);
    // Immediately, before the first load / prefetch finished
    for (const s of [40, 15, 60, 20, 50, 30, 25, 60, 15, 40]) await quick(page, s).click();
    await idle(page);
    rec('rapid: 10 clicks during the first load → last (40bb) shown, grid badge', /— 40bb/.test(await title(page)) && (await source(page)) === 'Dữ liệu tính sẵn', await title(page));
    // Rapid slider sweep on a cold family
    await settings(page, { table: 9, ante: 'classic', amount: '0.125', open: '2.5' });
    const slider = page.locator('#pfs-stack');
    for (const v of ['0', '1', '2', '3', '4', '5', '6', '5', '4', '3', '2', '1', '0', '6']) await slider.fill(v);
    await idle(page);
    rec('rapid slider sweep (cold family) → 60bb shown', /— 60bb/.test(await title(page)) && (await source(page)) === 'Dữ liệu tính sẵn', await title(page));
    // Opener switching rapidly
    await page.getByRole('radio', { name: 'Gặp open raise' }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
    for (const l of ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'UTG']) await page.getByLabel('Người open').selectOption({ label: l }).catch(() => {});
    await idle(page);
    rec('rapid opener switching → UTG shown', /^BB vs UTG /.test(await title(page)), await title(page));
    // On-demand solve then immediately a grid stack
    await page.getByRole('radio', { name: 'Open (RFI)' }).check();
    await settings(page, { table: 8, ante: 'bb', amount: '1', open: '2' });
    await idle(page);
    await page.getByLabel('Stack khác (bb)').fill('37');
    await page.locator('.pf-other button').click();
    await page.waitForTimeout(150);
    const t0 = Date.now();
    const seen = await watchStatus(page, async () => {
      await quick(page, 50).click();
      await page.waitForFunction(() => /— 50bb/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 60000 });
    });
    const huy = await page.getByRole('button', { name: 'Huỷ' }).count();
    rec('Giải 37bb then 50bb at once: wait + status shown', true, `${Date.now() - t0} ms until 50bb, statuses: ${seen.join(' / ')}`);
    rec('rapid: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- H. Mobile 390px
  if (want('mobile')) {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 390, height: 844 }, ctxOpts: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
    await idle(page);
    const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
    const q = await page.getByRole('group', { name: 'Stack nhanh' }).boundingBox();
    const o = await page.locator('.pf-other').boundingBox();
    const s = await page.locator('#pfs-stack').boundingBox();
    const g = await page.locator('.pf-grid').boundingBox();
    const btn = await page.locator('.pf-other button').boundingBox();
    const inp = await page.getByLabel('Stack khác (bb)').boundingBox();
    rec('mobile 390: no horizontal overflow', overflow.sw <= overflow.w + 1, JSON.stringify(overflow));
    rec('mobile 390: Stack khác below quick buttons, within viewport', o.y >= q.y + q.height - 1 && o.x + o.width <= 391, `quick ${JSON.stringify(q)} other ${JSON.stringify(o)}`);
    rec('mobile 390: slider/grid/input/button inside viewport', s.x + s.width <= 391 && g.x + g.width <= 391 && btn.x + btn.width <= 391 && inp.width >= 40, `slider ${JSON.stringify(s)} grid ${JSON.stringify(g)} btn ${JSON.stringify(btn)} inp ${JSON.stringify(inp)}`);
    const sizes = await page.locator('[aria-label="Stack nhanh"] button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
    rec('mobile 390: quick stack button sizes (info)', true, sizes.join(' '));
    // Badge width shift between texts
    const b1 = await page.locator('.pfs-results .pf-source').boundingBox();
    await page.getByLabel('Stack khác (bb)').fill('27');
    await page.locator('.pf-other button').tap();
    await idle(page);
    const b2 = await page.locator('.pfs-results .pf-source').boundingBox();
    rec('mobile: badge width stable between "Dữ liệu tính sẵn" and "Giải trực tiếp" (no layout shift)', Math.abs(b1.width - b2.width) < 1, `${b1.width} vs ${b2.width}`);
    await quick(page, 40).tap();
    await idle(page);
    await page.locator('.pf-grid .pf-cell').first().tap();
    rec('mobile: tap a cell shows the detail table', (await page.locator('.pf-detail table').count()) === 1);
    rec('mobile: no console errors', errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: require('path').join(__dirname, '..', 'reports', 'P3-1b', 'tester-mobile-390.png'), fullPage: true });
    await ctx.close();
  }

  // ---- I. Other tabs unaffected
  if (want('tabs')) {
    const { ctx, page, grid, errors } = await open(browser);
    await idle(page);
    const n0 = grid.length;
    await page.waitForTimeout(1500);
    const afterPrefetch = grid.length;
    for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold 8–9 người', 'ICM', 'Study']) {
      await page.locator('nav button', { hasText: t }).first().click();
      await page.waitForTimeout(700);
    }
    await page.getByRole('button', { name: /Push\/fold/i }).first().click().catch(() => {});
    await page.waitForTimeout(1500);
    rec('other tabs: no extra grid fetches when visiting other tabs', grid.length === afterPrefetch, `${n0} → ${afterPrefetch} → ${grid.length}`);
    // Fresh context: other tabs never fetch grid files
    const c2 = await browser.newContext();
    const g2 = [];
    c2.on('request', (r) => { if (/\/preflop\//.test(r.url())) g2.push(r.url()); });
    const p2 = await c2.newPage();
    const e2 = [];
    p2.on('pageerror', (e) => e2.push(e.message));
    p2.on('console', (m) => { if (m.type() === 'error') e2.push(m.text()); });
    await p2.goto(BASE);
    for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold 8–9 người', 'ICM']) { await p2.locator('nav button', { hasText: t }).first().click(); await p2.waitForTimeout(700); }
    await p2.locator('nav button', { hasText: 'Study' }).click();
    await p2.waitForTimeout(2000);
    rec('fresh load: no /preflop/ fetch before opening Preflop Study', g2.length === 0, g2.join(', '));
    rec('tabs: no console errors', errors.length === 0 && e2.length === 0, [...errors, ...e2].join(' | '));
    await c2.close();
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
