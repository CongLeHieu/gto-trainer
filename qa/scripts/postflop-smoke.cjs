// Browser check of the postflop solver prototype page (/?lab=postflop): the WASM loads in the worker, a default river
// spot solves, and the tree can be walked. Usage: node qa/scripts/postflop-smoke.cjs http://localhost:4173/
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
  try {
    await page.goto(new URL('?lab=postflop', base).href);
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    const summary = page.locator('p', { hasText: 'exploitability' });
    await summary.waitFor({ timeout: 60000 });
    const text = await summary.innerText();
    const expl = Number(/([\d.]+)% pot/.exec(text)?.[1]);
    if (!(expl >= 0 && expl <= 0.1)) fail(`exploitability ${expl} (${text})`);
    if ((await page.locator('.pfl-grid .cell').count()) !== 169) fail('grid is not 13x13');
    await page.locator('button.pfl-act').first().click(); // OOP check -> IP node
    if (!/IP hành động/.test(await page.locator('h3').innerText())) fail('IP node after OOP check');
    if (errors.length) fail(`console errors: ${errors.join(' | ')}`);
    if (!process.exitCode) console.log('postflop smoke OK:', text);
  } catch (e) {
    fail(String(e));
  } finally {
    await browser.close();
  }
})();
