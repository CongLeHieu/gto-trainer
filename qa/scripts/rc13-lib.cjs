const { chromium } = require('playwright');
module.exports = async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT ?? 9333}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  page.setDefaultTimeout(60000); await page.setViewportSize({ width: 1280, height: 800 });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  return { page, errs };
};
