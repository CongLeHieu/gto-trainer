// Browser check of the postflop solver prototype page (/?lab=postflop): the WASM loads in the worker, the default turn
// spot solves, the tree can be walked through a river card (strategies loaded from the worker), and the river sample
// spot still solves. Usage: node qa/scripts/postflop-smoke.cjs http://localhost:4173/
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
  const summary = page.locator('p', { hasText: 'exploitability' });
  /** Solves the form as it is and returns [exploitability % pot, summary text]. */
  async function solve() {
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.getByRole('button', { name: 'Giải', exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.querySelector('[role=status]')?.textContent?.includes('Đang giải'), null, { timeout: 90000 });
    await summary.waitFor({ timeout: 90000 });
    const text = await summary.innerText();
    return [Number(/([\d.]+)% pot/.exec(text)?.[1]), text];
  }
  try {
    await page.goto(new URL('?lab=postflop', base).href);
    const [expl, text] = await solve();
    if (!(expl >= 0 && expl <= 0.3)) fail(`turn exploitability ${expl} (${text})`);
    // the turn sample's OOP root mixes (QA P4-1 P-2): more than one action above 0%
    const rootPcts = await page.locator('.pfl-act b').allInnerTexts();
    if (rootPcts.filter((p) => p !== '0%').length < 2) fail(`OOP root is not mixed: ${rootPcts.join(' ')}`);
    if ((await page.locator('.pfl-grid .cell').count()) !== 169) fail('grid is not 13x13');
    if ((await page.locator('.pfl-board .card').count()) !== 4) fail('turn board shows 4 cards');
    await page.locator('button.pfl-act').first().click(); // OOP check -> IP node
    if (!/Lượt IP/.test(await page.locator('h3').innerText())) fail('IP node after OOP check');
    await page.locator('button.pfl-act').first().click(); // IP checks behind -> river card picker
    if (!/Chọn lá river/.test(await page.locator('h3').innerText())) fail('river picker after check-check');
    const rivers = page.locator('.pfl-rivers button');
    if ((await rivers.count()) !== 48) fail(`48 river cards, got ${await rivers.count()}`);
    await rivers.first().click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 });
    if ((await page.locator('.pfl-board .card').count()) !== 5) fail('river board shows 5 cards');
    if ((await page.locator('.pfl-grid .cell:not(.pfl-out)').count()) === 0) fail('no hand reaches the river node');
    // QA P4-1: the current crumb is plain text, "Đổi lá river" goes back to the (rank x suit) picker, focus follows
    if ((await page.locator('.pfl-path [aria-current=step]').count()) !== 1) fail('current crumb marked aria-current');
    await page.getByRole('button', { name: 'Đổi lá river' }).click();
    if (!/Chọn lá river/.test(await page.locator('h3').innerText())) fail('Đổi lá river reopens the picker');
    if ((await page.locator('.pfl-rivers .pfl-river').count()) !== 52) fail('picker keeps 52 slots (board cards blank)');
    if (!(await page.evaluate(() => document.activeElement?.tagName === 'H3'))) fail('focus on the node heading after navigation');
    // river sample spot
    await page.getByRole('button', { name: 'Mẫu river' }).click();
    const [rexpl, rtext] = await solve();
    if (!(rexpl >= 0 && rexpl <= 0.1)) fail(`river exploitability ${rexpl} (${rtext})`);
    if ((await page.locator('.pfl-board .card').count()) !== 5) fail('river board');
    if (errors.length) fail(`console errors: ${errors.join(' | ')}`);
    if (!process.exitCode) console.log('postflop smoke OK:', text, '|', rtext);
  } catch (e) {
    fail(String(e));
  } finally {
    await browser.close();
  }
})();
