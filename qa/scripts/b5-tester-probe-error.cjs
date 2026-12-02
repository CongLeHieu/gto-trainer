// B-5 tester probe: a worker load error in Study, then recovery with Solve once the network is back.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext()).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const reqs = [];
  page.on('request', (r) => reqs.push(r.url()));
  await page.route(/equity-ties|equity-matrix|matrices/i, (r) => r.abort());
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.waitForFunction(() => document.querySelector('.study-spot p.error') || document.querySelector('.st-grid'), null, { timeout: 60000 });
  console.log('error:', await page.locator('.study-spot p.error').allTextContents());
  console.log('solve btn:', await page.getByRole('button', { name: 'Solve', exact: true }).count());
  await page.waitForTimeout(1500);
  console.log('auto-retry loop? status count:', await page.locator('.study-spot [role=status]').count());
  await page.unroute(/equity-ties|equity-matrix|matrices/i);
  await page.getByRole('button', { name: 'Solve', exact: true }).click();
  await page.waitForSelector('.st-grid', { timeout: 60000 });
  console.log('recovered:', (await page.locator('h3.st-title').textContent()).trim(), 'error left:', await page.locator('.study-spot p.error').count());
  console.log('blocked urls:', reqs.filter((u) => /equity|matri/.test(u)).map((u) => u.split('/').pop()));
  console.log('pageerrors', errs);
  await b.close();
})();
