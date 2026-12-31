// read the selected values in the tournament setup dialog
const { chromium } = require('playwright');
(async () => {
  const [port, stage] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.locator('button', { hasText: 'Thiết lập giải' }).first().click();
  await page.waitForTimeout(300);
  const vals = await page.locator('dialog select, [role=dialog] select').evaluateAll((els) => els.map((e) => (e.labels?.[0]?.innerText || e.id) + ' = ' + e.options[e.selectedIndex]?.text));
  console.log(vals.join('\n'));
  if (stage) {
    const sel = page.locator('dialog select, [role=dialog] select').filter({ has: page.locator('option', { hasText: 'Bubble bàn cuối' }) });
    await sel.selectOption({ label: stage });
    await page.waitForTimeout(300);
    console.log('after:', await sel.evaluate((e) => e.options[e.selectedIndex].text));
    const nums = await page.locator('dialog input, [role=dialog] input').evaluateAll((els) => els.map((e) => (e.labels?.[0]?.innerText || e.name) + ' = ' + e.value));
    console.log(nums.join('\n'));
    await page.getByRole('button', { name: 'Lưu' }).click();
  } else await page.getByRole('button', { name: 'Huỷ' }).click();
  await b.close();
})();
