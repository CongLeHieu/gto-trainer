// time until "Đang giải" text disappears on the open table.cjs page
const { chromium } = require('playwright');
(async () => {
  const port = process.argv[2];
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  const t0 = Date.now();
  await page.waitForFunction(() => !document.body.innerText.includes('Đang giải'), null, { timeout: 120000 }).catch(() => console.log('timeout'));
  console.log('waited ms', Date.now() - t0);
  await b.close();
})();
