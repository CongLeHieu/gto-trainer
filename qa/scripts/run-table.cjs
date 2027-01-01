// Plays hands of "Chơi cả giải" with small raises in the browser (R-3): node qa/scripts/run-table.cjs [base] [hands] [phone] [start] [avgBb] [seconds he thinks]
const { chromium, devices } = require('playwright');
const [base = 'http://localhost:4173', hands = '6', phone = '', start = 'mid', avg = '30', think = '0'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(phone === 'phone' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click();
  await page.getByText('Chơi cả giải', { exact: true }).first().click();
  await page.locator('.tr-run-config select').first().selectOption(start);
  await page.locator('.tr-run-config select').nth(1).selectOption(avg);
  await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  let shots = 0, asked = 0;
  for (let h = 0; h < +hands;) {
    const t0 = Date.now();
    await page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.rt-table .dr-actions button') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled) || document.querySelector('.dr-actions button:not([disabled])') || document.querySelector('[role=alert]'), null, { timeout: 120000 });
    const wait = ((Date.now() - t0) / 1000).toFixed(1);
    if (await page.locator('[role=alert]').count()) { console.log('ALERT', await page.locator('[role=alert]').allTextContents()); break; }
    if (await page.locator('.tr-finish').count()) { console.log('finish', await page.locator('.tr-finish-title').textContent()); break; }
    const nextB = page.getByRole('button', { name: /^Ván tiếp/ });
    if (await nextB.count()) {
      console.log(`  (${wait}s) => ${await page.locator('.tr-result').textContent()}`);
      if (shots < 8) await page.screenshot({ path: `/tmp/rt-${phone || 'desk'}-${shots++}.png`, fullPage: phone !== 'phone' });
      h++; await nextB.click(); await page.waitForTimeout(60); continue;
    }
    const opts = (await page.locator('.dr-actions button').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim());
    console.log(`(${wait}s) ${(await page.locator('.dr-prompt').first().textContent()).trim()} [${opts.join(' | ')}]`);
    if (shots < 8 && asked % 2 === 0) await page.screenshot({ path: `/tmp/rt-${phone || 'desk'}-${shots++}.png` });
    asked++;
    await page.waitForTimeout(1000 * +think);
    const i = opts.findIndex((x) => /^(Check|Call)/.test(x)), r = Math.random();
    const up = opts.findIndex((x) => /^(Raise|Bet)/.test(x));
    await page.locator('.dr-actions button').nth(r < 0.35 && up >= 0 ? up : i >= 0 ? i : 0).click();
    await page.waitForTimeout(60);
  }
  console.log('errors', errors); await b.close();
})();
