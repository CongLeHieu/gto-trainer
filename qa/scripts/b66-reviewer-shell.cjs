// B-66 reviewer repro: the term popover's loading / failed shell (Glossary chunk blocked).
// Usage: node qa/scripts/b66-reviewer-shell.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4177/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(e.message));
  await ctx.route(/Glossary-.*\.js$/, (r) => r.abort());
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  const term = page.locator('button.term', { hasText: 'EV mất' }).first();
  await term.focus();
  await page.keyboard.press('Enter');
  await page.locator('.term-pop').waitFor();
  await page.waitForTimeout(500);
  console.log('shell text:', await page.locator('.term-pop').textContent());
  console.log('focus after open:', await page.evaluate(() => document.activeElement?.className + ' / ' + document.activeElement?.textContent));
  await page.keyboard.press('Tab');
  console.log('Tab from trigger goes to:', await page.evaluate(() => (document.activeElement?.closest('.term-pop') ? 'shell: ' : 'page: ') + document.activeElement?.textContent?.slice(0, 40)));
  await term.focus();
  await page.keyboard.press('Escape');
  console.log('after Esc, shell count:', await page.locator('.term-pop').count());
  await page.mouse.click(5, 790);
  console.log('after outside click, shell count:', await page.locator('.term-pop').count());
  // "?" header button with the chunk blocked
  await page.locator('.hdr-help').click();
  await page.waitForTimeout(800);
  console.log('dialog open after ? with chunk blocked:', await page.locator('dialog.gl').count());
  console.log('console errors:', errs);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
