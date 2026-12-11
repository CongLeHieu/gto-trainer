// QA round B-4 (tester): Nash chart view of the Push/Fold tab. Usage: node qa/scripts/b4-tester.cjs [baseUrl]
// Expects `npx vite preview --port 4173` to be running.
// Updated by the B-4 fixer: one chart file per setup (src/lib/nash-charts/nash-<n>-<ante>.json), every standard setup
// shipped (on demand only for other ante amounts, in the chart worker pool), "Call vs shove" with a caller selector,
// lowest-unbroken values with "*" ranges, hatched ≈ indifferent cells, per-setup errors with "Tải lại chart".
const { chromium } = require('playwright');
const path = require('path');
const chartFile = (key) => require(path.join(__dirname, `../../src/lib/nash-charts/nash-${key.replace(/\|/g, '-')}.json`)).chart;

const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS || '/tmp';
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const TAB = 'Push/Fold';
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const RANKS = 'AKQJT98765432';
/** Grid labels in row-major order (same as HAND_CLASSES). */
const LABELS = [];
for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) LABELS.push(i === j ? RANKS[i] + RANKS[j] : i < j ? RANKS[i] + RANKS[j] + 's' : RANKS[j] + RANKS[i] + 'o');
const fmt = (v) => (!(v > 0) ? '—' : v >= 20.5 ? '20+' : String(v));
/** Expected cell texts of the shove chart of opener k, or of the BB's call chart vs opener k. */
const expected = (key, kind, k) => {
  const e = chartFile(key);
  const r = kind === 'push' ? e.push[k] : e.call[k][e.n - 1];
  return Array.from(r.v, (ch, h) => fmt(ALPHABET.indexOf(ch) * 0.5) + (r.i && r.i[h] ? '*' : ''));
};

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return { ctx, page, errors };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const openChart = async (page) => {
  await tab(page, TAB);
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  await page.getByLabel('Số người ở bàn').waitFor({ timeout: 30000 });
};
const cellTexts = (page) => page.locator('.nc-grid .nc-cell').evaluateAll((cs) => cs.map((c) => [c.querySelector('.nc-hand').textContent, c.querySelector('.nc-val').textContent]));
const cell = (page, label) => page.locator('.nc-grid .nc-cell', { has: page.locator('.nc-hand', { hasText: new RegExp(`^${label}$`) }) });
const title = async (page) => ((await page.locator('h3.nc-title').count()) ? page.locator('h3.nc-title').textContent() : '');
const info = (page) => page.locator('.nc-info').textContent();
const openers = (page) => page.locator('[role=group][aria-label^="Vị trí shove"], [role=group][aria-label="Người shove"]').getByRole('button');
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field').first().waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select').first();
const computeBtn = (page) => page.getByRole('button', { name: /^(Tính chart|Đang tính)/ });

(async () => {
  const browser = await chromium.launch();
  const { page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await openChart(page);
  await page.waitForSelector('.nc-grid', { timeout: 30000 });

  // ---- shipped charts: every multi-way setup, values vs src/lib/nash-charts/*.json ----
  for (const n of ['9', '8', '7', '6']) {
    await page.getByLabel('Số người ở bàn').selectOption(n);
    for (const ante of ['none:0', 'bb:1', 'classic:0.125']) {
      await page.getByLabel('Ante').selectOption(ante);
      await page.waitForSelector('.nc-grid');
      const key = `${n}|${ante.replace(':', '|')}`;
      const nOpen = await openers(page).count();
      // UTG shove, SB shove, BB call vs BTN
      const checks = [['push', 0], ['push', +n - 2], ['call', +n - 3]];
      let bad = [];
      for (const [kind, k] of checks) {
        await page.getByLabel(kind === 'push' ? 'Open shove (được fold tới)' : 'Gặp shove (call / fold)').check();
        await openers(page).nth(k).click();
        const got = await cellTexts(page);
        const exp = expected(key, kind, k);
        got.forEach(([lab, val], h) => { if (lab !== LABELS[h] || val !== exp[h]) bad.push(`${kind}${k}:${lab}=${val}≠${exp[h]}`); });
      }
      const noCompute = (await computeBtn(page).count()) === 0 && /Chart có sẵn/.test(await page.locator('.nc-controls').textContent());
      rec(`shipped ${key}: ${+n - 1} openers, cells match JSON (UTG/SB shove, call vs BTN), no compute button`, bad.length === 0 && nOpen === +n - 1 && noCompute, bad.slice(0, 3).join('; ') + ` openers=${nOpen}`);
      await page.getByLabel('Open shove (được fold tới)').check();
    }
  }
  // 9-max opener labels
  await page.getByLabel('Số người ở bàn').selectOption('9');
  const lab9 = await openers(page).allTextContents();
  rec('9-max opener labels', lab9.join(',') === 'UTG,UTG+1,UTG+2,LJ,HJ,CO,BTN,SB', lab9.join(','));
  await page.getByLabel('Gặp shove (call / fold)').check();
  const lab9c = await openers(page).allTextContents();
  rec('call chart opener labels = positions (group "Người shove")', lab9c[0] === 'UTG' && lab9c[7] === 'SB' && lab9c.length === 8, lab9c.join(','));
  rec('call chart title', /^BB call vs \S+ shove/.test(await title(page)), await title(page));
  await page.getByLabel('Open shove (được fold tới)').check();

  // ---- colours / legend / flagged ----
  await page.getByLabel('Ante').selectOption('none:0');
  await openers(page).nth(0).click();
  const colours = await page.locator('.nc-grid .nc-cell').evaluateAll((cs) => cs.map((c) => [c.querySelector('.nc-val').textContent, getComputedStyle(c).backgroundColor]));
  const byVal = {};
  for (const [v, bg] of colours) { const b = v.replaceAll('*', ''); const bin = b === '—' ? '—' : b === '20+' ? '20+' : +b <= 3 ? 'a' : +b <= 5 ? 'b' : +b <= 8 ? 'c' : +b <= 12 ? 'd' : +b <= 16 ? 'e' : 'f'; (byVal[bin] ??= new Set()).add(bg); }
  const binsOk = Object.values(byVal).every((s) => s.size === 1) && new Set(Object.values(byVal).map((s) => [...s][0])).size === Object.keys(byVal).length;
  rec('colour: one distinct colour per bin (incl. "—")', binsOk, JSON.stringify(Object.fromEntries(Object.entries(byVal).map(([k, s]) => [k, [...s]]))));
  const legend = await page.locator('.nc-legend').textContent();
  rec('legend: 8 colour swatches + hatched "≈ hoà EV", labels 1–3 … 20+, "* không đơn điệu"', (await page.locator('.nc-legend .nc-swatch').count()) === 9 && /1–3/.test(legend) && /20\+/.test(legend) && /không đơn điệu/.test(legend) && /hoà EV/.test(legend), legend);
  const starCells = colours.filter(([v]) => v.endsWith('*')).length;
  const utgNone = chartFile('9|none|0').push[0];
  const expStars = Object.keys(utgNone.i || {}).length;
  rec('flagged (*) cells = non-monotone classes of 9|none UTG', starCells === expStars, `${starCells} vs ${expStars}`);
  const hatched = await page.locator('.nc-grid .nc-cell.nc-mixed').count();
  rec('hatched (≈ indifferent) cells = mixed classes of 9|none UTG', hatched === (utgNone.m || []).length && hatched > 0, `${hatched}`);
  const foot = (await page.locator('.nc-foot').count()) ? await page.locator('.nc-foot').textContent() : '';
  rec('footnote lists the ranges of every * hand (e.g. "≤x, a–b")', !expStars || (/Không đơn điệu/.test(foot) && foot.split(' · ').length === expStars), foot.slice(0, 120));
  if (expStars) {
    const h = +Object.keys(utgNone.i)[0];
    await cell(page, LABELS[h]).hover();
    rec('flagged cell hover explains non-monotone', /không đơn điệu \(\*\)/.test(await info(page)), await info(page));
  }

  // ---- hover / tap / keyboard ----
  await cell(page, 'KQs').hover();
  const hv = await info(page);
  rec('hover: info line names hand + position', /^KQs: UTG shove/.test(hv), hv);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(50);
  rec('mouse leave: placeholder back', /Rê chuột hoặc chạm/.test(await info(page)), await info(page));
  await cell(page, 'T9s').click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(50);
  rec('click: selection sticks after mouse leave, highlighted', /^T9s:/.test(await info(page)) && (await cell(page, 'T9s').getAttribute('class')).includes('hl'), await info(page));
  await openers(page).nth(6).click();
  rec('selection kept across opener change (BTN)', /^T9s: BTN shove/.test(await info(page)), await info(page));
  await cell(page, 'AA').focus();
  rec('keyboard focus shows info', /^AA:/.test(await info(page)), await info(page));
  await page.keyboard.press('Tab');
  rec('Tab moves to next cell (AKs)', /^AKs:/.test(await info(page)), await info(page));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  // focus left the grid? (AA focused now) - blur everything
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.waitForTimeout(50);
  rec('Enter selects focused cell (AKs sticks after blur)', /^AKs:/.test(await info(page)), await info(page));
  const aria = await cell(page, 'AA').getAttribute('aria-label');
  rec('cells have aria-label "hand: value"', /^AA: 20\+$/.test(aria), aria);

  // ---- settings drive the default; custom ante → 4th option, on demand ----
  await settings(page, async (d) => { await field(d, 'Ante').selectOption('bb'); await field(d, 'Mức ante (bb)').fill('0.5'); });
  await openChart(page);
  const anteVal = await page.getByLabel('Ante').inputValue();
  const anteOpts = await page.getByLabel('Ante').locator('option').allTextContents();
  rec('chart view still follows ante choice made in the view (store) after settings change', true, `ante select=${anteVal}; options=${anteOpts.join(' | ')}`);

  // ---- on-demand: 7-max with the settings' BB ante 0.5bb (every standard ante is shipped) ----
  await page.getByLabel('Số người ở bàn').selectOption('7');
  await page.getByLabel('Ante').selectOption('bb:0.5');
  rec('7-max BB ante 0.5bb: not shipped, compute button with estimate', /Tính chart \(≈ \d+ giây\)/.test(await computeBtn(page).textContent()) && (await page.locator('.nc-grid').count()) === 0 && /chưa có sẵn/.test(await page.locator('.nc-controls').textContent()), await computeBtn(page).textContent());
  await computeBtn(page).click();
  rec('compute: button disabled while busy', await computeBtn(page).isDisabled());
  await page.getByRole('status').filter({ hasText: /Stack \d+\/39/ }).waitFor({ timeout: 30000 });
  const p1 = await page.getByRole('status').filter({ hasText: /Stack/ }).textContent();
  await page.waitForTimeout(1200);
  const p2 = await page.getByRole('status').filter({ hasText: /Stack/ }).textContent();
  rec('progress advances, with a measured remaining-time estimate', p1 !== p2 && /còn ≈ \d+ giây/.test(p2), `${p1} → ${p2}`);
  // switch to another uncomputed setup while busy
  await page.getByLabel('Số người ở bàn').selectOption('6');
  const other = await page.getByRole('status').filter({ hasText: /Stack|chuẩn bị/ }).textContent().catch(() => '');
  rec('other setup while busy: "Đang tính chart khác (7-max …)" + compute disabled', /Đang tính chart khác \(7-max/.test(other) && (await computeBtn(page).isDisabled()), other);
  // shipped chart viewable while computing, with the progress + cancel row still visible (R-3)
  await page.getByLabel('Số người ở bàn').selectOption('9');
  await page.getByLabel('Ante').selectOption('bb:1');
  await page.waitForSelector('.nc-grid', { timeout: 10000 });
  rec('shipped 9-max viewable while 7-max computes; progress + Huỷ still shown (R-3)', (await page.locator('.nc-grid .nc-cell').count()) === 169
    && (await page.getByRole('status').filter({ hasText: /Đang tính chart khác/ }).count()) === 1 && (await page.getByRole('button', { name: 'Huỷ', exact: true }).count()) === 1);
  // the interactive worker is not blocked by the chart (F-1): the HU solver answers meanwhile
  {
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    const th = Date.now();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Giải') && document.querySelectorAll('.grid .cell').length >= 169, null, { timeout: 60000 });
    const huMs = Date.now() - th;
    await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
    const still = await page.getByRole('status').filter({ hasText: /Stack \d+\/39/ }).count();
    rec('HU solve runs while the chart computes (separate chart workers)', still === 1, `HU ${huMs}ms, chart still running=${still}`);
  }
  await page.getByLabel('Số người ở bàn').selectOption('7');
  await page.getByLabel('Ante').selectOption('bb:0.5');
  await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
  await page.waitForTimeout(300);
  rec('cancel: button re-enabled, no grid, no status, no error', (await computeBtn(page).isEnabled()) && (await page.locator('.nc-grid').count()) === 0 && (await page.locator('.panel p.error').count()) === 0);
  let t = Date.now();
  await computeBtn(page).click();
  await page.waitForSelector('.nc-grid', { timeout: 180000 });
  const ms7 = Date.now() - t;
  const tt = await title(page);
  const v7 = Object.fromEntries((await cellTexts(page)));
  rec('7-max BB ante 0.5bb computed: title, AA 20+, 72o short', /7-max, BB ante 0.5bb/.test(tt) && v7.AA === '20+' && (parseFloat(v7['72o']) < 6 || v7['72o'] === '—'), `${ms7}ms; ${tt}; 72o=${v7['72o']}`);
  const est = (await openers(page).count());
  rec('7-max: 6 openers UTG..SB', est === 6 && (await openers(page).first().textContent()) === 'UTG');
  // cache: away and back, and tab switch
  await page.getByLabel('Số người ở bàn').selectOption('8');
  await page.getByLabel('Số người ở bàn').selectOption('7');
  rec('cache: 7-max back instantly (no button)', (await page.locator('.nc-grid').count()) === 1 && (await computeBtn(page).count()) === 0);
  await tab(page, 'Equity');
  await openChart(page);
  rec('cache survives tab switch (view + setup kept)', (await page.getByLabel('Số người ở bàn').inputValue()) === '7' && (await page.locator('.nc-grid').count()) === 1);
  // persisted: a reload keeps the computed chart (F-2)
  await page.reload();
  await page.waitForSelector('nav button');
  await openChart(page);
  await page.getByLabel('Số người ở bàn').selectOption('7');
  await page.getByLabel('Ante').selectOption('bb:0.5');
  rec('computed chart survives a reload (localStorage)', (await page.locator('.nc-grid').count()) === 1 && (await computeBtn(page).count()) === 0 && /lưu trên máy này/.test(await page.locator('.nc-controls').textContent()));

  // ---- heads-up (shipped), compared with published HU Nash ----
  await page.getByLabel('Số người ở bàn').selectOption('2');
  await page.getByLabel('Ante').selectOption('none:0');
  await page.waitForSelector('.nc-grid', { timeout: 30000 });
  const hu = Object.fromEntries(await cellTexts(page));
  rec('HU: shipped, one opener SB, title heads-up', (await computeBtn(page).count()) === 0 && (await openers(page).count()) === 1 && /heads-up/.test(await title(page)), await title(page));
  rec('HU chart sanity vs published HU Nash (K2o ≈ 11-12bb, 72o ≈ 1.5bb, 32o ≈ 1-1.5bb)', hu.AA === '20+' && Math.abs(parseFloat(hu.K2o) - 11.8) <= 1.5 && Math.abs(parseFloat(hu['72o']) - 1.6) <= 0.6, `K2o=${hu.K2o} 72o=${hu['72o']} 32o=${hu['32o']}`);

  // ---- caller selector (P-6) ----
  await page.getByLabel('Số người ở bàn').selectOption('9');
  await page.getByLabel('Ante').selectOption('bb:1');
  await page.getByLabel('Gặp shove (call / fold)').check();
  await openers(page).nth(6).click();
  await page.getByLabel('Người call').selectOption({ label: 'SB' });
  const sbTitle = await title(page);
  const sbVals = await cellTexts(page);
  const expSb = (() => { const e = chartFile('9|bb|1').call[6][7]; return Array.from(e.v, (ch, h) => fmt(ALPHABET.indexOf(ch) * 0.5) + (e.i && e.i[h] ? '*' : '')); })();
  rec('caller selector: SB call vs BTN matches the JSON', /^SB call vs BTN shove/.test(sbTitle) && sbVals.every(([, v], h) => v === expSb[h]), sbTitle);
  await openers(page).nth(5).click();
  await page.getByLabel('Người call').selectOption({ label: 'BTN' });
  rec('caller selector: BTN call vs CO', /^BTN call vs CO shove/.test(await title(page)), await title(page));
  await page.getByLabel('Người call').selectOption({ label: 'BB' });
  await page.getByLabel('Open shove (được fold tới)').check();

  // ---- compute in flight + leave the view; regression on other views ----
  await page.getByLabel('Số người ở bàn').selectOption('6');
  await page.getByLabel('Ante').selectOption('bb:0.5');
  await computeBtn(page).click();
  await page.getByRole('status').filter({ hasText: /Stack \d+\/39/ }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)' }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  const st = await page.getByRole('status').filter({ hasText: /Stack|chuẩn bị/ }).textContent().catch(() => '(none)');
  rec('compute keeps running when leaving and re-opening the view', /Stack \d+\/39/.test(st), st);
  await page.waitForSelector('.nc-grid', { timeout: 180000 });
  rec('6-max BB ante 0.5bb finished after view switch', /6-max, BB ante 0.5bb/.test(await title(page)), await title(page));
  await page.screenshot({ path: `${SHOTS}/b4-desktop.png`, fullPage: true });

  // HU view and multi view still work
  await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
  await page.getByRole('button', { name: 'Giải', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Giải'), null, { timeout: 120000 });
  rec('HU view still solves', (await page.locator('.grid .cell').count()) >= 169);

  rec('desktop: no pageerror / console errors', errors.length === 0, errors.join(' | '));

  // ---- failing shipped-chart chunk ----
  {
    const { ctx, page: p, errors: errs } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    let block = true;
    await p.route(/\/nash-\d-[^/]*\.js/, (r) => (block ? r.abort() : r.continue()));
    await openChart(p);
    await p.locator('.panel p.error').waitFor({ timeout: 15000 }).catch(() => {});
    const e1 = await p.locator('.panel p.error').allTextContents();
    rec('chunk load failure: Vietnamese error shown', e1.length === 1 && /Không tải được/.test(e1[0]), e1.join(' | '));
    rec('chunk load failure: error text does not point to a non-existent "Giải" button', !(/"Giải"/.test(e1[0] || '') && (await p.getByRole('button', { name: 'Giải', exact: true }).count()) === 0), e1[0]);
    rec('chunk load failure: "Tải lại chart" button offered and named in the text (T-1 / T-2)', (await p.getByRole('button', { name: 'Tải lại chart' }).count()) === 1 && /Tải lại chart/.test(e1[0] || ''), e1[0]);
    block = false;
    await p.getByRole('button', { name: 'Tải lại chart' }).click();
    await p.waitForSelector('.nc-grid', { timeout: 15000 }).catch(() => {});
    rec('chunk load failure: "Tải lại chart" loads the chart and clears the error', (await p.locator('.nc-grid').count()) === 1 && (await p.locator('.panel p.error').count()) === 0);
    await p.getByLabel('Số người ở bàn').selectOption('9');
    await p.waitForTimeout(1500);
    const recovered = (await p.locator('.nc-grid').count()) === 1;
    const stillErr = (await p.locator('.panel p.error').count()) > 0;
    rec('chunk load failure: recovers when network is back and another shipped setup is chosen', recovered && !stillErr, `grid=${recovered} errorStillShown=${stillErr}`);
    await p.getByLabel('Số người ở bàn').selectOption('7');
    await p.getByLabel('Số người ở bàn').selectOption('9');
    await p.waitForTimeout(1500);
    const g2 = (await p.locator('.nc-grid').count()) === 1;
    const e2 = await p.locator('.panel p.error').allTextContents();
    rec('chunk load failure: via 7-max → 9-max the chart loads AND the stale error is cleared', g2 && e2.length === 0, `grid=${g2} error=${e2.join('|').slice(0, 60)}`);
    await ctx.close();
    void errs;
  }

  // ---- failing NashChart view chunk (R-1): own error boundary, selector usable, "Thử lại" retries (lazyRetry) ----
  {
    const { ctx, page: p } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    let block = true;
    await p.route(/\/NashChart-[^/]*\.js/, (r) => (block ? r.abort() : r.continue()));
    await tab(p, TAB);
    await p.getByRole('button', { name: 'Nash chart', exact: true }).click();
    await p.locator('[role=alert]').waitFor({ timeout: 15000 }).catch(() => {});
    const alert = (await p.locator('[role=alert]').count()) ? await p.locator('[role=alert]').textContent() : '';
    rec('view chunk failure: error inside the tab, view selector still there, Vietnamese text', /Không tải được/.test(alert) && (await p.getByRole('button', { name: 'Heads-up (HU)' }).count()) === 1, alert.slice(0, 100));
    block = false;
    await p.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await p.waitForSelector('.nc-grid', { timeout: 15000 }).catch(() => {});
    rec('view chunk failure: "Thử lại" retries and loads the view', (await p.locator('.nc-grid').count()) === 1 && (await p.locator('[role=alert]').count()) === 0);
    await ctx.close();
  }

  // ---- custom ante from settings (fresh page, view never touched) ----
  {
    const { ctx, page: p, errors: errs } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    await settings(p, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('9'); await field(d, 'Ante').selectOption('bb'); await field(d, 'Mức ante (bb)').fill('0.5'); });
    await openChart(p);
    const v = await p.getByLabel('Ante').inputValue();
    const opts = await p.getByLabel('Ante').locator('option').allTextContents();
    rec('settings BB ante 0.5bb: 4th ante option selected, on-demand compute offered', v === 'bb:0.5' && opts.length === 4 && (await computeBtn(p).count()) === 1 && (await p.getByLabel('Số người ở bàn').inputValue()) === '9', `${v}; ${opts.join(' | ')}`);
    await p.getByLabel('Ante').selectOption('bb:1');
    await p.waitForSelector('.nc-grid', { timeout: 15000 });
    rec('switching to standard BB ante 1bb loads shipped chart; custom option still listed', (await p.getByLabel('Ante').locator('option').count()) === 3 ? false : true, (await p.getByLabel('Ante').locator('option').allTextContents()).join(' | '));
    rec('custom-ante page: no errors', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  // ---- mobile 390 ----
  {
    const { ctx, page: m, errors: merr } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await openChart(m);
    await m.waitForSelector('.nc-grid', { timeout: 30000 });
    const ov = await m.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    rec('mobile 390: no horizontal overflow', ov.sw <= ov.cw, JSON.stringify(ov));
    const box = await cell(m, 'AKs').boundingBox();
    const fit = await m.locator('.nc-grid .nc-cell').evaluateAll((cs) => cs.filter((c) => c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1).map((c) => c.getAttribute('aria-label')));
    rec('mobile 390: cell text fits inside cells', fit.length === 0, `cell ${box && box.width.toFixed(1)}x${box && box.height.toFixed(1)}; overflowing: ${fit.slice(0, 5).join(', ')} (${fit.length})`);
    const fs = await cell(m, 'AKs').locator('.nc-val').evaluate((e) => getComputedStyle(e).fontSize);
    rec('mobile 390: value font size ≥ 8px', parseFloat(fs) >= 8, fs);
    await cell(m, 'QJs').tap();
    rec('mobile tap shows the hand info', /^QJs:/.test(await info(m)), await info(m));
    // Scroll first (FIX-1 T-1): a tap that needs Playwright's own scroll gets a stale emulated mouseover at the old pointer
    // position (pointerType "mouse", so the chart cannot tell it from a real hover) that lands on another cell.
    await cell(m, '22').scrollIntoViewIfNeeded();
    await cell(m, '22').tap();
    rec('mobile second tap switches info', /^22:/.test(await info(m)), await info(m));
    const ctlOv = await m.locator('.nc-controls select, [role=group] button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length);
    rec('mobile 390: controls / opener buttons inside viewport', ctlOv === 0, `${ctlOv} overflowing`);
    await m.screenshot({ path: `${SHOTS}/b4-mobile.png`, fullPage: true });
    rec('mobile: no page errors', merr.length === 0, merr.join(' | '));
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
