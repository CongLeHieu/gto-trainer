// ICM tab: list inputs, set seat stacks, read $EV column
const { chromium } = require('playwright');
(async () => {
  const [port, ...stacks] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.setViewportSize({ width: 1280, height: 800 });
  const ins = page.locator('main table input');
  console.log('inputs', await ins.count(), await ins.evaluateAll((e) => e.map((x) => (x.getAttribute('aria-label') || '') + '=' + x.value).slice(0, 6).join(' | ')));
  for (let i = 0; i < stacks.length; i++) { const f = page.getByLabel('Stack ghế ' + (i + 1), { exact: true }); await f.fill(stacks[i]); }
  await page.waitForTimeout(1500);
  const rows = await page.locator('main table').first().locator('tr').evaluateAll((r) => r.map((x) => [...x.querySelectorAll('td,th')].map((c) => c.querySelector('input')?.value ?? c.innerText.trim()).join(' | ')));
  console.log(rows.join('\n'));
  await page.locator('main table').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: process.env.OUT || '/tmp/icm.png' });
  await b.close();
})();
