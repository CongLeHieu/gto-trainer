// QA B-3 fixer: browser checks of the fixes (P-1 note, P-2 bounty info/default, R-2 forced label, R-5 cache label,
// R-6 solve kept across tab / view switches, F-2 progress + cancel, T-1 single error, T-2 worst seat, T-3 message).
// Usage: npx vite preview --port 4173 & node qa/scripts/b3-fixer-ui.cjs <fixtures.json> [baseUrl]
// fixtures.json: { bub, pko, few } = serialized settings envelopes, from qa/scripts/b3-fixer-fixtures.mts.
const { chromium } = require('playwright');
const fx = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const BASE = process.argv[3] || 'http://localhost:4173/';
const TAB = 'Push/Fold';
const results = [];
const rec = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

async function open(browser, settings) {
  const ctx = await browser.newContext();
  if (settings) await ctx.addInitScript((v) => localStorage.setItem('gto.tournamentSettings:anon', v), settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: TAB }).first().click();
  await page.waitForSelector('#pf-uniform, input[name=pf-stack]');
  return { ctx, page, errors };
}
const solveDone = (page, timeout = 120000) => page.waitForFunction(() => [...document.querySelectorAll('button.primary')].some((x) => x.textContent === 'Giải'), null, { timeout });
const summary = (page) => page.locator('.pf-summary').textContent();

(async () => {
  const browser = await chromium.launch();

  // ICM bubble 9-max: field note, progress + cancel, tab switch mid-solve, cache label, worst seat.
  {
    const { ctx, page, errors } = await open(browser, fx.bub);
    await page.getByLabel('Mô hình EV').selectOption('icm');
    const info = await page.locator('.panel p.muted', { hasText: 'ICM: còn' }).textContent();
    rec('P-1: bubble field uses 2 groups, "Field đã đơn giản hoá" note', /mô hình 2 nhóm stack/.test(info) && /Field đã đơn giản hoá/.test(info), info);
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.getByRole('button', { name: 'Huỷ' }).waitFor();
    await page.waitForFunction(() => /Bước \d+\/\d+/.test(document.querySelector('[role=status]')?.textContent || ''), null, { timeout: 30000 });
    rec('F-2: progress shown while solving', true, await page.locator('[role=status]').textContent());
    await page.getByRole('button', { name: 'Huỷ' }).click();
    rec('F-2: cancel re-enables Solve at once, no result, no error', await page.getByRole('button', { name: 'Giải', exact: true }).isEnabled() && (await page.locator('.pf-results').count()) === 0 && (await page.locator('.panel p.error').count()) === 0);
    // R-6: start, switch tab and view, come back: the result arrives.
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.locator('nav button', { hasText: 'Ranges' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('nav button', { hasText: TAB }).first().click();
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    await page.getByRole('button', { name: /Nhiều người/ }).click();
    await solveDone(page);
    await page.locator('.pf-summary').waitFor({ timeout: 120000 });
    const s1 = await summary(page);
    rec('R-6: solve started before a tab + view switch still lands', /^ICM/.test(s1), s1.slice(0, 120));
    rec('T-2: worst per-seat exploitability + labelled total', /tệ nhất: \w+/.test(s1) && /Tổng cộng mọi vị trí/.test(s1), s1.match(/Exploitability.*?ván\./)?.[0]);
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await solveDone(page);
    const s2 = await summary(page);
    rec('R-5: cached re-solve says "(cache)"', /ms \(cache\)/.test(s2) && Date.now() - t0 < 1500, `${Date.now() - t0}ms`);
    rec('no page errors (bubble)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // PKO with per-seat stacks (0.8bb UTG, 1bb seat): PKO default on for settings stacks, bounty info + warning, forced label.
  {
    const { ctx, page, errors } = await open(browser, fx.pko);
    const box = page.getByLabel('Tính bounty PKO');
    rec('P-2: PKO off with uniform stacks', !(await box.isChecked()));
    await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
    rec('P-2: PKO on with the settings stacks', await box.isChecked());
    const b = await page.locator('.pf-bounty').textContent();
    // Copy changed in B-61 / QA B-58 P-5: mean bounty vs mean stack + shortest stack; warning when the ratio is > 1×.
    rec('P-2: "Bounty TB ≈ X bb (…) ≈ Y× stack TB ở bàn, ≈ Z× stack ngắn nhất" shown (per-seat stacks)',
      /^Bounty TB ≈ [\d.]+ bb \([\d.]+× bounty khởi điểm\) ≈ [\d.]+× stack TB ở bàn, ≈ [\d.]+× stack ngắn nhất \([\d.]+bb\)$/.test(b), b);
    rec('P-2: warning when the mean bounty is > the mean stack', (await page.locator('.panel p.warn', { hasText: 'Bounty lớn hơn stack TB ở bàn' }).count()) === 1);
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await solveDone(page);
    const rows = await page.locator('.pf-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
    rec('R-2: forced BB call flagged "(bắt buộc)"', rows.some((r) => /bắt buộc/.test(r[5])), rows.map((r) => `${r[0]} ${r[2]} ${r[5]}`).join(' ; '));
    rec('P-4: summary says "1 người call (đơn giản hoá)"', /1 người call \(đơn giản hoá\)/.test(await summary(page)));
    rec('no page errors (pko)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // T-1: players left < seats in ICM: exactly one error.
  {
    const { ctx, page } = await open(browser, fx.few);
    await page.getByLabel('Mô hình EV').selectOption('icm');
    const errs = await page.locator('.panel p.error').allTextContents();
    rec('T-1: only the players-left error', errs.length === 1 && /Số người còn lại/.test(errs[0]), errs.join(' | '));
    await ctx.close();
  }

  // T-3: matrix chunk blocked -> Vietnamese message with retry hint (multi and HU).
  {
    const ctx = await browser.newContext();
    await ctx.route(/equity-matrix-.*\.js/, (r) => r.abort());
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.locator('nav button', { hasText: TAB }).first().click();
    await page.waitForSelector('#pf-uniform');
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await solveDone(page, 60000);
    const e1 = await page.locator('.panel p.error').allTextContents();
    rec('T-3: multi worker error is Vietnamese with a retry hint', e1.some((e) => /Không tải được.*bấm "/.test(e)), e1.join(' | '));
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await solveDone(page, 60000);
    const e2 = await page.locator('.panel p.error').allTextContents();
    rec('T-3: HU worker error is Vietnamese with a retry hint', e2.some((e) => /Không tải được.*bấm "/.test(e)), e2.join(' | '));
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
