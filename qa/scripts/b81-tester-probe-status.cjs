// B-81 tester probe: the status line "Đã nạp …" after Xoá lưới / paint (caption hides; does the status?).
const { chromium } = require('playwright');
const { on, newPage, info, PF } = require('./b81-tester-explore.cjs');
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await newPage(browser, errors);
  const p = on(page);
  await p.tab('Ranges');
  await p.openForm(PF);
  await p.importNow();
  const s0 = await p.text('.ri-status');
  await p.clear();
  info('after import:', JSON.stringify(s0), '| after Xoá lưới: status', JSON.stringify(await p.text('.ri-status')), 'caption', await page.locator('.ri-loaded').count(), 'pct', await p.pct());
  await page.getByRole('radio', { name: 'Open (RFI)' }).check();
  await page.getByLabel('Hành động').selectOption({ label: 'All-in' });
  await p.importNow();
  info('RFI All-in 40bb import:', await p.pct(), '%', JSON.stringify(await p.text('.ri-status')), JSON.stringify(await p.text('.ri-loaded')));
  await page.locator('.cell', { hasText: /^72o$/ }).click();
  await p.btn('Nạp vào lưới').click();
  await page.waitForSelector('.ri-confirm');
  info('confirm for a 0% import over a painted grid:', JSON.stringify(await p.text('.ri-confirm p')));
  info('errors', JSON.stringify(errors));
  await browser.close();
})();
