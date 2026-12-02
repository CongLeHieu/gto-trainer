// QA round B-3 (tester): multiway Push/Fold tab. Usage: node qa/scripts/b3-tester.cjs [baseUrl]
// Expects `npx vite preview --port 4173` to be running.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const TAB = 'Push/Fold 8–9 người';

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
const solveBtn = (page) => page.getByRole('button', { name: /^(Solve|Đang giải…)$/ });
async function solve(page, timeout = 180000) {
  const t = Date.now();
  await page.getByRole('button', { name: 'Solve', exact: true }).click();
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /^(Solve|Đang giải…)$/.test(x.textContent)); return b && b.textContent === 'Solve'; }, null, { timeout });
  await page.waitForTimeout(50);
  return Date.now() - t;
}
const rows = (page) => page.locator('.pf-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
const summary = async (page) => (await page.locator('.pf-summary').count()) ? page.locator('.pf-summary').textContent() : '';
const stale = async (page) => (await page.locator('.pf-results .warn', { hasText: 'Thiết lập đã thay đổi' }).count()) > 0;
const errTexts = (page) => page.locator('.panel p.error').allTextContents();
async function setSlider(page, v) {
  await page.locator('#pf-uniform').evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);
}
/** Opens the settings drawer, runs fn(drawer), saves. */
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field').first().waitFor();
  await fn(d);
  const save = d.getByRole('button', { name: 'Lưu' });
  if (await save.isDisabled()) {
    const errs = await d.locator('.settings-errors li').allTextContents();
    await d.getByRole('button', { name: 'Huỷ' }).click();
    return errs;
  }
  await save.click();
  await d.waitFor({ state: 'detached' });
  return [];
}
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select').first();

(async () => {
  const browser = await chromium.launch();
  const { page, errors } = await newPage(browser);
  await tab(page, TAB);
  await page.waitForSelector('#pf-uniform');

  // ---- defaults & HU toggle ----
  rec('view toggle: multi pressed by default', (await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)' }).getAttribute('aria-pressed')) === 'true');
  const perSeat = page.getByRole('radio', { name: /Stack từng ghế/ });
  rec('per-seat radio disabled without settings stacks', await perSeat.isDisabled(), await perSeat.locator('xpath=..').textContent());
  rec('no result panel before first solve', (await page.locator('.pf-results').count()) === 0);

  // ---- stack depth: widening as stack shrinks (UTG shove, BB call vs SB), 8-max BB ante, PKO off ----
  await page.getByLabel('Tính bounty PKO').uncheck();
  const byStack = {};
  for (const bb of [20, 10, 2]) {
    await setSlider(page, bb);
    const ms = await solve(page);
    const r = await rows(page);
    byStack[bb] = { utg: parseFloat(r[0][3]), sb: parseFloat(r[6][3]), bbVsSb: parseFloat(r[6][5]), ms, s: await summary(page) };
  }
  rec('uniform 20/10/2bb: UTG shove widens as stack shrinks', byStack[20].utg < byStack[10].utg && byStack[10].utg < byStack[2].utg, JSON.stringify(Object.fromEntries(Object.entries(byStack).map(([k, v]) => [k, [v.utg, v.sb, v.bbVsSb, v.ms + 'ms']]))));
  rec('uniform 20/10/2bb: BB call vs SB widens as stack shrinks', byStack[20].bbVsSb < byStack[10].bbVsSb && byStack[10].bbVsSb < byStack[2].bbVsSb);
  rec('20bb: no >20bb warning at exactly 20', !/Cảnh báo/.test(await page.locator('.panel').first().textContent()));
  rec('all three converged', Object.values(byStack).every((v) => /đã đạt/.test(v.s)), byStack[2].s.slice(0, 200));

  // ---- stale + cache ----
  await setSlider(page, 12);
  rec('stale note after slider change', await stale(page));
  await setSlider(page, 2);
  rec('stale note disappears when back to solved settings', !(await stale(page)));
  await setSlider(page, 10);
  const msCached = await solve(page);
  rec('re-solve of a cached game is fast (<1.5s)', msCached < 1500, msCached + 'ms');
  const s10 = await rows(page);
  rec('cached 10bb identical to first 10bb', parseFloat(s10[0][3]) === byStack[10].utg);

  // ---- exploitability display ----
  const sm = await summary(page);
  const ex = sm.match(/Exploitability: ([\d.]+) bb\/ván \(mục tiêu ≤ ([\d.]+)/);
  rec('exploitability shown with target, non-negative', !!ex && +ex[1] >= 0 && +ex[2] === 0.002, sm.slice(0, 220));

  // ---- opener / caller selection ----
  const grp = page.getByRole('group', { name: 'Vị trí shove' });
  rec('opener buttons = 7 (no BB)', (await grp.getByRole('button').count()) === 7);
  await grp.getByRole('button', { name: 'CO', exact: true }).click();
  const callerOpts = await page.getByLabel('Người call').locator('option').allTextContents();
  rec('caller options after CO opener = BTN,SB,BB', callerOpts.join(',') === 'BTN,SB,BB', callerOpts.join(','));
  await page.getByLabel('Người call').selectOption({ label: 'BTN' });
  const callH = await page.locator('h3.pf-call').textContent();
  rec('choose BTN caller: heading + note update', (await page.getByLabel('Người call').inputValue()) === '5' && /call vs CO shove/.test(callH) && /giữa CO và BTN/.test(await page.locator('.pf-results').textContent()), callH);
  await grp.getByRole('button', { name: 'SB', exact: true }).click();
  rec('opener SB after caller BTN resets caller to BB', (await page.getByLabel('Người call').inputValue()) === '7' && /BB call vs SB/.test(await page.locator('h3.pf-call').textContent()), await page.locator('h3.pf-call').textContent());
  await page.getByRole('button', { name: 'Xem UTG', exact: true }).click();
  rec('table row button selects opener (hero row)', /UTG shove/.test(await page.locator('h3.pf-shove').textContent()) && (await page.locator('.pf-table tr.hero td').first().textContent()) === 'UTG');
  // BB call column = call grid percentage
  const bbCol = (await rows(page))[0][5];
  await page.getByLabel('Người call').selectOption('7');
  rec('table BB-call % matches call grid heading', (await page.locator('h3.pf-call').textContent()).includes(bbCol.replace('%', '') + '%'), bbCol);
  const reach = (await rows(page)).map((r) => parseFloat(r[4]));
  rec('P(folded to) is 100% for UTG and non-increasing', reach[0] === 100 && reach.every((x, i) => i === 0 || x <= reach[i - 1]), reach.join(' / '));

  // ---- keyboard ----
  await page.locator('#pf-uniform').focus();
  await page.keyboard.press('ArrowRight');
  const after = await page.locator('#pf-uniform').inputValue();
  rec('keyboard: ArrowRight on slider steps 0.5bb', after === '10.5', after);
  await page.keyboard.press('ArrowLeft');
  const solveB = page.getByRole('button', { name: 'Solve', exact: true });
  await solveB.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Solve'));
  rec('keyboard: Enter on Solve works (no stale)', !(await stale(page)));
  await grp.getByRole('button', { name: 'BTN', exact: true }).focus();
  await page.keyboard.press('Space');
  rec('keyboard: Space on opener button selects it', /BTN shove/.test(await page.locator('h3.pf-shove').textContent()));
  await page.getByLabel('Mô hình EV').focus();
  await page.keyboard.press('ArrowDown');
  const modeAfter = await page.getByLabel('Mô hình EV').inputValue();
  rec('keyboard: EV-model select reachable/changeable', modeAfter === 'icm', modeAfter);
  await page.getByLabel('Mô hình EV').selectOption('chipEV');
  // Trainer keys must not leak: press R on this tab, then check trainer counter unchanged.
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('KeyR');

  // ---- tab switch keeps state ----
  await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
  await tab(page, 'Trainer');
  rec('trainer counter untouched by R on push/fold tab', (await page.locator('p.small', { hasText: 'Phiên này' }).textContent()).includes('0/0'));
  await tab(page, TAB);
  rec('HU view kept across tab switch', (await page.getByRole('button', { name: 'Heads-up (HU)' }).getAttribute('aria-pressed')) === 'true' && (await page.locator('label', { hasText: 'Effective stack' }).count()) === 1);
  await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)' }).click();
  rec('multi results kept across tab switch / view toggle', (await page.locator('.pf-results').count()) === 1 && /BTN shove/.test(await page.locator('h3.pf-shove').textContent()));

  // ---- table sizes via settings ----
  for (const [size, label, expectN, first] of [['9', '9-max', 9, 'UTG'], ['6', '6-max', 6, 'UTG'], ['2', 'Heads-up', 2, 'SB']]) {
    await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption(size); });
    rec(`${label}: stale after table-size change`, await stale(page));
    const ms = await solve(page);
    const r = await rows(page);
    rec(`${label}: ${expectN} rows, first ${first}, last BB`, r.length === expectN && r[0][0] === first && r[expectN - 1][0] === 'BB', r.map((x) => x[0]).join(' ') + ` (${ms}ms)`);
    rec(`${label}: opener buttons = ${expectN - 1}`, (await grp.getByRole('button').count()) === expectN - 1);
  }
  // HU: multi N=2 close to HU tab (no ante -> compare at 10bb with ante none)
  await settings(page, async (d) => { await field(d, 'Ante').selectOption('none'); });
  await solve(page);
  const hu2 = await rows(page);
  await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
  await page.getByRole('button', { name: 'Solve', exact: true }).click();
  await page.waitForSelector('h3');
  await page.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Solve'), null, { timeout: 120000 });
  const huH = await page.locator('h3').allTextContents();
  const huPush = parseFloat(huH[0].match(/— ([\d.]+)%/)[1]);
  rec('HU via multi (no ante, 10bb) ≈ HU solver shove % (±1)', Math.abs(parseFloat(hu2[0][3]) - huPush) < 1, `multi ${hu2[0][3]} vs HU ${huPush}%`);
  await page.getByRole('button', { name: 'Nhiều người (theo thiết lập giải)' }).click();

  // ---- ante types (9-max) ----
  await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('9'); });
  const anteRes = {};
  for (const a of ['none', 'bb', 'classic']) {
    await settings(page, async (d) => { await field(d, 'Ante').selectOption(a); });
    const intro = await page.locator('.panel p.muted.small').first().textContent();
    await solve(page);
    const r = await rows(page);
    anteRes[a] = { utg: parseFloat(r[0][3]), intro: intro.match(/9 người ở bàn, [^,]+/)?.[0] };
  }
  rec('ante: none < bb 1 and none < classic 0.125x9 (UTG shove %)', anteRes.none.utg < anteRes.classic.utg && anteRes.none.utg < anteRes.bb.utg, JSON.stringify(anteRes));

  // ---- event type: PKO checkbox visibility ----
  await settings(page, async (d) => { await field(d, 'Loại giải').selectOption('freezeout'); });
  rec('freezeout: bounty checkbox hidden', (await page.getByLabel(/Tính bounty/).count()) === 0);
  await settings(page, async (d) => { await field(d, 'Loại giải').selectOption('ko'); });
  rec('KO: "Tính bounty KO" checkbox shown', (await page.getByLabel('Tính bounty KO').count()) === 1);
  await page.getByLabel('Tính bounty KO').check();
  await solve(page);
  rec('KO + bounty solves, summary says bounty', /\+ bounty/.test(await summary(page)), (await summary(page)).slice(0, 80));

  // ---- per-seat stacks ----
  const errsPS = await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill('8, 30, 12, 6, 15, 10'); });
  rec('settings accept 6 per-seat stacks on 9-max', errsPS.length === 0, errsPS.join(' | '));
  rec('per-seat radio enabled after stacks entered', !(await perSeat.isDisabled()));
  await perSeat.check();
  rec('slider hidden in per-seat mode', (await page.locator('#pf-uniform').count()) === 0);
  rec('>20bb warning shown (30bb seat)', (await page.locator('.panel .warn', { hasText: 'có stack trên 20bb' }).count()) === 1);
  await solve(page);
  let r6 = await rows(page);
  const btnSeat = await page.locator('.panel p.muted.small').first().textContent();
  rec('per-seat: 6 rows, stacks follow seat numbers', r6.length === 6 && r6.every((x) => ['8', '30', '12', '6', '15', '10'][+x[1] - 1] + 'bb' === x[2]), r6.map((x) => `${x[0]}:s${x[1]}:${x[2]}`).join(' ') + ' | ' + btnSeat.match(/button ở ghế \d+/)?.[0]);
  rec('per-seat summary says "stack theo thiết lập giải"', /stack theo thiết lập giải/.test(await summary(page)));
  // Button move rotates seats
  await settings(page, async (d) => { await field(d, 'Ghế button').fill('4'); });
  rec('button seat change -> stale', await stale(page));
  await solve(page);
  r6 = await rows(page);
  rec('button at seat 4: BTN row = seat 4, SB=5, BB=6', r6[3][0] === 'BTN' && r6[3][1] === '4' && r6[4][1] === '5' && r6[5][1] === '6', r6.map((x) => `${x[0]}:${x[1]}`).join(' '));
  // Stack > 100bb: settings allow (≤1000) but solver must refuse with message, Solve disabled
  const errsBig = await settings(page, async (d) => { await field(d, 'Ghế button').fill('1'); await field(d, 'Stack từng ghế').fill('8, 150, 12'); });
  rec('settings accept 150bb seat (settings max 1000)', errsBig.length === 0, errsBig.join(' | '));
  const e150 = await errTexts(page);
  rec('150bb seat: solver error shown + Solve disabled', e150.some((e) => /không quá 100bb/.test(e)) && await page.getByRole('button', { name: 'Solve', exact: true }).isDisabled(), e150.join(' | '));
  // Fewer seats than 3 -> button input
  await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill('0.5, 3, 1'); });
  await solve(page);
  const rTiny = await rows(page);
  rec('tiny stacks (0.5/3/1bb, 3 seats) solve', rTiny.length === 3 && /đã đạt|CHƯA/.test(await summary(page)), rTiny.map((x) => x.join('|')).join(' ; '));
  await page.getByRole('radio', { name: 'Mọi người cùng stack' }).check();
  rec('uniform radio: table size back to 9 rows after solve', (await solve(page)) >= 0 && (await rows(page)).length === 9);

  // ---- ICM ----
  await settings(page, async (d) => { await field(d, 'Loại giải').selectOption('freezeout'); await field(d, 'Giai đoạn').selectOption('bubble'); });
  await page.getByLabel('Mô hình EV').selectOption('icm');
  const icmInfo = await page.locator('.panel p.muted.small', { hasText: 'ICM: còn' }).textContent();
  rec('ICM info line (players left, paid, field groups)', /người ngoài bàn/.test(icmInfo), icmInfo);
  const msIcm = await solve(page, 300000);
  const sIcm = await summary(page);
  rec('ICM bubble 9-max solves; bb-equivalent exploitability', /^ICM/.test(sIcm) && /bb tương đương/.test(sIcm), `${sIcm.slice(0, 200)} (${msIcm}ms)`);
  const icmRows = await rows(page);
  await page.getByLabel('Mô hình EV').selectOption('chipEV');
  await solve(page);
  const chipRows = await rows(page);
  rec('ICM bubble: BB call vs SB tighter than chipEV', parseFloat(icmRows[7][5]) < parseFloat(chipRows[7][5]), `icm ${icmRows[7][5]} vs chip ${chipRows[7][5]}`);
  await page.getByLabel('Mô hình EV').selectOption('icm');
  const errsPL = await settings(page, async (d) => { await field(d, 'Số người còn lại').fill('5'); });
  const ePL = await errTexts(page);
  rec('ICM players left 5 < 9 seats: error + Solve disabled (or settings refuse)', errsPL.length > 0 || (ePL.some((e) => /Số người còn lại/.test(e)) && await page.getByRole('button', { name: 'Solve', exact: true }).isDisabled()), (errsPL.join('|') || ePL.join(' | ')));
  await page.getByLabel('Mô hình EV').selectOption('chipEV');
  rec('chipEV ignores players-left error', !(await page.getByRole('button', { name: 'Solve', exact: true }).isDisabled()));

  // Settle settings back to defaults
  await settings(page, async (d) => { await d.getByRole('button', { name: /Mặc định/ }).click(); });
  rec('no pageerror / console errors (main session)', errors.length === 0, errors.join(' | '));

  // ---- busy state: change settings while solving ----
  {
    await page.getByLabel('Mô hình EV').selectOption('icm');
    await setSlider(page, 7.5);
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    const busyTxt = await solveBtn(page).textContent();
    const disabled = await solveBtn(page).isDisabled();
    await setSlider(page, 8);
    await page.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Solve'), null, { timeout: 300000 });
    rec('busy: button "Đang giải…" disabled; settings change mid-solve -> stale', busyTxt === 'Đang giải…' && disabled && await stale(page), `${busyTxt}, disabled=${disabled}`);
    await page.getByLabel('Mô hình EV').selectOption('chipEV');
  }

  // ---- worker error: block the equity-matrix chunk in a fresh context ----
  {
    const { ctx, page: p2, errors: e2 } = await newPage(browser);
    let blocked = true;
    await ctx.route(/equity-matrix-.*\.js/, (route) => (blocked ? route.abort() : route.continue()));
    await tab(p2, TAB);
    await p2.waitForSelector('#pf-uniform');
    await p2.getByRole('button', { name: 'Solve', exact: true }).click();
    await p2.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Solve'), null, { timeout: 60000 });
    const we = await p2.locator('.panel p.error').allTextContents();
    rec('worker error (matrix chunk blocked): error message, button re-enabled', we.length > 0, we.join(' | '));
    blocked = false;
    await solve(p2);
    rec('worker error: retry after unblocking succeeds and clears error', (await p2.locator('.pf-results').count()) === 1 && (await p2.locator('.panel p.error').count()) === 0, (await p2.locator('.panel p.error').allTextContents()).join('|'));
    const real = e2.filter((x) => !/equity-matrix|Failed to fetch|net::ERR_FAILED|dynamically imported/i.test(x));
    rec('worker error context: no unexpected errors', real.length === 0, e2.join(' | '));
    await ctx.close();
  }

  // ---- mobile 390px ----
  {
    const { ctx, page: p3, errors: e3 } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await tab(p3, TAB);
    await p3.waitForSelector('#pf-uniform');
    await settings(p3, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('9'); });
    await solve(p3);
    const ov = await p3.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
    rec('mobile 390: no page-level horizontal overflow after 9-max solve', ov.doc <= ov.win, JSON.stringify(ov));
    const box = await p3.locator('.pf-results .grid').first().boundingBox();
    rec('mobile 390: shove grid fits viewport', box && box.x >= 0 && box.x + box.width <= 390 + 0.5, JSON.stringify(box));
    const tbl = await p3.locator('.pf-table').evaluate((t) => ({ w: t.scrollWidth, parent: t.parentElement.clientWidth, scroll: getComputedStyle(t.parentElement).overflowX }));
    rec('mobile 390: table is inside horizontal scroller', tbl.scroll === 'auto' || tbl.scroll === 'scroll' || tbl.w <= tbl.parent, JSON.stringify(tbl));
    const btns = await p3.getByRole('group', { name: 'Vị trí shove' }).getByRole('button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.right)]; }));
    rec('mobile 390: opener buttons inside viewport, tap height ≥ 24px', btns.every(([w, h, right]) => right <= 390 && h >= 24), JSON.stringify(btns));
    await p3.getByRole('group', { name: 'Vị trí shove' }).getByRole('button', { name: 'SB', exact: true }).tap();
    rec('mobile 390: tap opener works', /SB shove/.test(await p3.locator('h3.pf-shove').textContent()));
    const toggle = await p3.getByRole('group', { name: 'Chế độ solver' }).boundingBox();
    rec('mobile 390: view toggle within viewport', toggle.x + toggle.width <= 390.5, JSON.stringify(toggle));
    await p3.screenshot({ path: __dirname + '/../reports/B-3/tester-mobile-390.png', fullPage: true });
    rec('mobile 390: no errors', e3.length === 0, e3.join(' | '));
    await ctx.close();
  }

  // ---- regression: other tabs quick pass in a fresh context ----
  {
    const { ctx, page: p4, errors: e4 } = await newPage(browser);
    await p4.getByRole('button', { name: 'Raise (R)' }).click();
    rec('regression trainer: answer works', (await p4.locator('p.ok, p.error').count()) > 0);
    await tab(p4, 'Ranges');
    await p4.getByRole('button', { name: 'BTN RFI' }).click();
    rec('regression ranges: grid present', (await p4.locator('.cell').count()) === 169);
    await tab(p4, 'Equity');
    await p4.getByRole('button', { name: 'Tính equity' }).click();
    await p4.waitForSelector('.eq:not(:empty)', { timeout: 60000 });
    rec('regression equity: computes', (await p4.locator('.eq').allTextContents()).filter(Boolean).length === 2);
    await tab(p4, 'ICM');
    await p4.waitForSelector('.bf-matrix', { timeout: 30000 });
    rec('regression ICM: loads', true);
    await tab(p4, TAB);
    await p4.waitForSelector('#pf-uniform');
    rec('regression: lazy SolverTab chunk loads', true);
    rec('regression: no errors', e4.length === 0, e4.join(' | '));
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  require('fs').writeFileSync(__dirname + '/b3-tester-results.json', JSON.stringify({ results }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
