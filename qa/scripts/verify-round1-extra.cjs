// Extra regression probes for round-1 verify. Usage: node qa/scripts/verify-round1-extra.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const errors = []; let fails = 0;
const rec = (n, p, d = '') => { if (!p) fails++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  -- ' + d : ''}`); };
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE); await page.waitForSelector('nav button');
  const tab = (n) => page.locator('nav button', { hasText: n }).first().click();
  // Equity: editing an input / the board clears the previous result (back to the "—" placeholder, B-74)
  await tab('Equity');
  const run = async () => { await page.getByRole('button', { name: 'Tính equity' }).click(); await page.waitForFunction(() => !document.querySelector('button.primary')?.disabled); await page.waitForTimeout(50); return page.locator('.eq').allTextContents(); };
  const inputs = () => page.locator('.panel .row input.grow:not([placeholder])');
  let r = await run();
  rec('equity: result shown', r.filter(Boolean).length === 2, r.join(' / '));
  await inputs().nth(0).fill('AsAh');
  r = await page.locator('.eq').allTextContents();
  rec('equity: editing hand clears result', r.every((x) => x === '—'), JSON.stringify(r));
  r = await run();
  await page.locator('input[placeholder="Ah7d2c"]').fill('2c');
  r = await page.locator('.eq').allTextContents();
  rec('equity: editing board clears result', r.every((x) => x === '—'), JSON.stringify(r));
  // fewer than 2 players -> error
  await page.locator('input[placeholder="Ah7d2c"]').fill('');
  await inputs().nth(1).fill('');
  await run();
  const err = (await page.locator('p.error').count()) ? await page.locator('p.error').textContent() : '';
  rec('equity: 1 player -> error', !!err, err);
  // Typing r/f in Equity/Ranges inputs does not break anything; switching back to trainer keys still work
  await inputs().nth(1).fill('rf rf');
  await tab('Ranges');
  await page.locator('textarea').fill('rrr fff');
  await tab('Trainer');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.waitForSelector('.dr-spot', { timeout: 60000 });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('KeyF');
  await page.waitForSelector('.dr-feedback', { timeout: 10000 }).catch(() => {});
  const fb = (await page.locator('.dr-feedback').count()) ? await page.locator('.dr-feedback').textContent() : '';
  rec('trainer: F works after visiting other tabs', /bạn chọn fold/i.test(fb), fb.slice(0, 80));
  // Ranges: textarea typing of 'r' must not answer a drill (trainer unmounted anyway); Ctrl+R not hijacked
  // Mobile viewport renders all tabs without horizontal overflow errors
  await page.setViewportSize({ width: 375, height: 800 });
  for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold']) {
    await tab(t);
    const ow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    rec(`mobile 375px: ${t} no horizontal overflow`, ow <= 1, `overflow ${ow}px`);
  }
  rec('no page/console errors', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'all passed');
})().catch((e) => { console.error(e); process.exit(2); });
