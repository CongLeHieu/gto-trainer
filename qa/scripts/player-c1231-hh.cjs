// Soi hand: paste a hand history file and analyze
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [port, file] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.locator('main textarea').fill(fs.readFileSync(file, 'utf8'));
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Phân tích' }).click();
  await page.waitForTimeout(4000);
  await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'), null, { timeout: 60000 }).catch(() => {});
  console.log('ms', Date.now() - t0);
  console.log((await page.locator('main').innerText()).slice(0, 2500));
  await page.screenshot({ path: process.env.OUT || '/tmp/hh.png', fullPage: true });
  await b.close();
})();
