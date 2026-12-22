// B-66 reviewer repro: the drill timebank keeps running while "Thuật ngữ" (or a term popover) is open.
// Usage: node qa/scripts/b66-reviewer-timebank.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4177/';
(async () => {
  const browser = await chromium.launch();
  for (const via of ['dialog', 'popover']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await page.selectOption('select[aria-label="Độ khó"]', 'custom');
    await page.locator('details:has(summary:text-is("Cấu hình")) summary, summary:has-text("Cấu hình")').first().click().catch(() => {});
    await page.getByLabel('Chế độ tốc độ').check();
    await page.selectOption('select[aria-label="Timebank"]', '5');
    await page.locator('button.dr-start').click();
    await page.locator('.dr-timer').waitFor({ timeout: 15000 });
    if (via === 'dialog') {
      await page.locator('.hdr-help').click();
      await page.locator('dialog.gl[open]').waitFor();
    } else {
      await page.locator('button.term', { hasText: 'EV mất' }).first().click();
      await page.locator('.term-pop p').waitFor();
    }
    await page.waitForTimeout(6500);
    if (via === 'dialog') await page.keyboard.press('Escape'); else await page.keyboard.press('Escape');
    const stats = await page.locator('.dr-session').textContent();
    const fb = (await page.locator('.dr-feedback').count()) ? await page.locator('.dr-feedback').first().textContent() : '';
    console.log(`${via}: stats="${stats.slice(0, 80)}" feedback="${fb.slice(0, 120)}"`);
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
