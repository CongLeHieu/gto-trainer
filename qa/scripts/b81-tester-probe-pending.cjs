// B-81 tester probe: Xoá lưới while a confirmation is pending (the confirm stays and reads "range (0.0% combos)"?).
const { chromium } = require('playwright');
const { on, newPage, info, PF } = require('./b81-tester-explore.cjs');
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await newPage(browser, errors);
  const p = on(page);
  await p.tab('Ranges');
  await p.openForm(PF);
  await page.locator('.cell', { hasText: /^72o$/ }).click();
  await p.btn('Nạp vào lưới').click();
  await page.waitForSelector('.ri-confirm');
  await p.clear();
  info('after Xoá lưới with a pending confirm:', await page.locator('.ri-confirm').count(), JSON.stringify(await p.text('.ri-confirm p')));
  info('errors', JSON.stringify(errors));
  await browser.close();
})();
