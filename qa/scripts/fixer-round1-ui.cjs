// Browser checks for round-1 UI fixes. Usage: node qa/scripts/fixer-round1-ui.cjs [baseUrl]
// Expects `npx vite preview --port 4173` to be running.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
let fails = 0;
const rec = (name, pass, detail = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const counter = async (page) => (await page.locator('p.small', { hasText: 'Phiên này' }).innerText()).match(/(\d+)\/(\d+)/)[2];
// Poll until the session total equals n (React renders asynchronously after a key press).
const totalIs = async (page, n, ms = 1500) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(50)) if ((await counter(page)) === n) return true;
  return false;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.locator('p.small', { hasText: 'Phiên này' }).waitFor(); // React mounted, key listener attached

  // Trainer keys
  const next = () => page.keyboard.press('Space');
  await page.keyboard.press('Shift+R');
  rec('T-5 Shift+R answers', await totalIs(page, '1'));
  await next();
  await page.locator('label', { hasText: 'UTG' }).locator('input').click();
  await page.keyboard.press('f');
  rec('T-6 key works after clicking a checkbox', await totalIs(page, '2'));
  await next();
  await page.keyboard.press('Control+f');
  await page.keyboard.press('Alt+r');
  await page.waitForTimeout(300);
  rec('R-4 Ctrl+F / Alt+R ignored', (await counter(page)) === '2');
  const h2 = await page.locator('h2').innerText();
  rec('P-11 prompt wording', /first in|fold tới bạn/.test(h2), h2);
  rec('P-7 open size shown', /open (2\.5bb|3bb)/.test(await page.locator('p.muted.small').first().innerText()));

  // Equity: empty middle row and stale results
  await tab(page, 'Equity');
  await page.locator('button', { hasText: '+ Người chơi' }).click();
  const inputs = page.locator('.panel input.grow');
  await inputs.nth(0).fill('AsKs');
  await inputs.nth(1).fill('');
  await inputs.nth(2).fill('QhQd');
  await page.locator('button.primary').click();
  await page.locator('span.eq', { hasText: '%' }).first().waitFor();
  let eqs = await page.locator('span.eq').allInnerTexts();
  rec('T-3 result on the right row, empty row blank', eqs[1] === '' && /%/.test(eqs[0]) && /%/.test(eqs[2]), JSON.stringify(eqs));
  rec('P-11 one decimal', /^\d+\.\d%$/.test(eqs[0]), eqs[0]);
  await page.locator('.panel .row button.danger').nth(1).click();
  eqs = await page.locator('span.eq').allInnerTexts();
  rec('T-4 result cleared after removing a row', eqs.every((e) => e === ''), JSON.stringify(eqs));

  // Solver
  await tab(page, 'Push/Fold');
  rec('P-6 slider max 20', (await page.locator('input[type=range]').getAttribute('max')) === '20');
  const t = Date.now();
  await page.locator('button.primary', { hasText: 'Solve' }).click();
  await page.locator('h3', { hasText: 'SB shove' }).waitFor({ timeout: 30000 });
  rec('Solver 10bb', true, `${await page.locator('h3').first().innerText()} / ${await page.locator('h3').nth(1).innerText()} in ${Date.now() - t}ms`);

  // Ranges dash import
  await tab(page, 'Ranges');
  await page.locator('textarea').fill('A5s - A2s; KTo-K7o, AA:50%');
  await page.locator('button', { hasText: 'Import' }).click();
  await page.locator('button', { hasText: 'Export' }).click();
  rec('T-1 dash import', (await page.locator('textarea').inputValue()) === 'AA:0.50, A5s, A4s, A3s, A2s, KTo, K9o, K8o, K7o', await page.locator('textarea').inputValue());
  await page.locator('textarea').fill('AA:2');
  await page.locator('button', { hasText: 'Import' }).click();
  rec('T-2 AA:2 rejected', await page.locator('p.error').isVisible());

  rec('no page/console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
