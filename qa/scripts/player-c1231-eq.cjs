// Equity tab: fill P1/P2/board, compute, time it
const { chromium } = require('playwright');
(async () => {
  const [port, p1, p2, board] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.setViewportSize({ width: 1280, height: 800 });
  const t = page.locator('main input[type=text], main input:not([type])');
  console.log('inputs', await t.evaluateAll((e) => e.map((x) => x.getAttribute('aria-label') || x.placeholder).join(' | ')));
  await t.nth(0).fill(p1); await t.nth(1).fill(p2); if (board) await t.nth(2).fill(board);
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Tính equity' }).click();
  await page.waitForFunction(() => /P1[^\n]*\d+(\.\d+)?%/.test(document.querySelector('main').innerText) && !document.querySelector('[aria-busy=true]'), null, { timeout: 60000 }).catch(() => console.log('wait timeout'));
  await page.waitForTimeout(500);
  console.log('ms', Date.now() - t0);
  const txt = await page.locator('main').innerText();
  console.log(txt.split('Range của P2')[0].split('Tính equity').slice(1).join('').slice(0, 800));
  await page.screenshot({ path: process.env.OUT || '/tmp/eq.png' });
  await b.close();
})();
