// UX-1 tester probe: timebank timeout → the scored action is marked (aria-pressed, dr-chosen, grade outline) and focus
// moves to Tiếp, except from a text-entry field (Stack nhỏ nhất). Usage: node qa/scripts/ux1-tester-timeout-probe.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE);
  await page.getByLabel('Độ khó').selectOption('custom');
  await page.locator('.dr-config summary').click();
  await page.getByLabel('Chế độ tốc độ').check();
  const opts = await page.getByLabel('Timebank').locator('option').evaluateAll((os) => os.map((o) => o.value));
  await page.getByLabel('Timebank').selectOption(opts[0]);
  const ready = () => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout: 90000 });
  for (const where of ['spot', 'checkbox', 'number input']) {
    await page.locator('.dr-start').click();
    await ready();
    if (where !== 'spot' && !(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click();
    if (where === 'checkbox') await page.getByLabel('Chế độ RNG (tay hỗn hợp chơi theo tần suất)').focus();
    if (where === 'number input') await page.getByLabel('Stack nhỏ nhất').focus();
    const before = await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim().slice(0, 30));
    console.log(`  focus before timeout: ${before}`);
    await page.waitForSelector('.dr-feedback', { timeout: 30000 });
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const bs = Array.from(document.querySelectorAll('.dr-spot .dr-actions button'));
      return {
        timeoutText: document.querySelector('.dr-timeout')?.textContent || document.querySelector('.dr-feedback')?.textContent.slice(0, 80),
        buttons: bs.map((b) => ({ t: b.innerText.replace(/\s+/g, ' '), pressed: b.getAttribute('aria-pressed'), cls: b.className, outline: getComputedStyle(b).outlineColor + ' ' + getComputedStyle(b).outlineWidth })),
        focus: document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim().slice(0, 30),
      };
    });
    console.log(`timeout with focus on ${where}:`, JSON.stringify(r));
  }
  console.log('pageerrors:', errs.length);
  await browser.close();
})();
