// screenshot the element containing given text, phone session on TABLE_PORT
const { chromium } = require('playwright');
(async () => {
  const [port, text, out] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText(text).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: out });
  await b.close();
})();
