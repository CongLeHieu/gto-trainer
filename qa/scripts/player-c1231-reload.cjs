const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.argv[2]}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.reload(); await page.waitForTimeout(1500); await b.close();
})();
