// QA P4-1 verify: under `npm run dev` (React StrictMode) the river picker opens an unloaded river (alive-ref fix),
// an opened river still opens after an aborted re-solve, and river grid aria-labels are street-relative.
// Usage: node qa/scripts/p4-1-verify-dev.cjs http://localhost:4173/
const { chromium } = require('playwright');
(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  let fails = 0;
  const log = (ok, name, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -- ' + extra : ''}`); };
  const h3 = async () => page.locator('h3').first().innerText();
  const alerts = async () => (await page.locator('[role=alert]').allInnerTexts()).join(' | ');
  const act = (t) => page.locator('button.pfl-act').filter({ hasText: new RegExp('^\\s*' + t) }).first();
  const waitIdle = () => page.waitForFunction(() => !document.querySelector('[role=status]')?.textContent?.includes('Đang giải'), null, { timeout: 180000 });
  try {
    await page.goto(new URL('?lab=postflop', base).href);
    await page.getByRole('button', { name: 'Mẫu turn' }).click();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.waitForTimeout(200); await waitIdle();
    await act('Check').click(); await act('Check').click();
    log(/Chọn lá river/.test(await h3()), 'dev: check-check shows the river picker', await h3());
    await page.locator('.pfl-rivers button').nth(3).click();
    const opened = await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 15000 }).then(() => true, () => false);
    log(opened && (await alerts()) === '', 'dev (StrictMode): unloaded river opens', `${await h3()} | alerts "${await alerts()}"`);
    const focused = await page.evaluate(() => document.activeElement?.tagName);
    log(focused === 'H3', 'dev: focus on heading after opening river', focused);
    // river grid aria-labels at a bet node after turn check/bet/call
    await page.getByRole('button', { name: 'Gốc' }).click();
    await act('Check').click(); await act('Bet').click(); await act('Call').click();
    await page.locator('.pfl-rivers button').nth(7).click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 15000 });
    const riverCrumb = await page.locator('[aria-current=step]').first().evaluate((el) => el.parentElement.innerText.replace(/\s+/g, ' '));
    const labels = await page.locator('.pfl-grid .cell:not(.pfl-out)').evaluateAll((es) => es.slice(0, 3).map((e) => e.getAttribute('aria-label') || e.title));
    log(labels.length > 0 && labels.every((l) => !/All-in 30 bb|Bet[^·]*· 1[3-9]/.test(l || '')), 'river grid aria-labels street-relative (no turn chips)', `${riverCrumb} | ${labels.join(' || ')}`);
    // the river opened above (nth 7, already loaded) still opens after an aborted re-solve
    await page.getByRole('button', { name: 'Gốc' }).click();
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Dừng' }).click();
    await waitIdle();
    await act('Check').click(); await act('Bet').click(); await act('Call').click();
    const seen = page.locator('.pfl-rivers button.pfl-seen, .pfl-rivers .pfl-seen').first();
    const nSeen = await page.locator('.pfl-rivers .pfl-seen').count();
    const disabled = await page.locator('.pfl-rivers button[disabled]').count();
    await seen.click();
    const ok = await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 }).then(() => true, () => false);
    log(nSeen >= 1 && disabled > 40 && ok && (await alerts()) === '', 'after abort: an opened river still opens, others disabled', `seen ${nSeen}, disabled ${disabled}, h3 "${await h3()}", alerts "${await alerts()}"`);
    log(errors.length === 0, 'dev: no pageerror / console errors', errors.join(' | '));
  } catch (e) {
    log(false, 'probe crashed', String(e));
  } finally {
    await browser.close();
    process.exitCode = fails ? 1 : 0;
  }
})();
