// B-117: leaving Tra cứu → Lời giải frees the shared worker, coming back solves again. node qa/scripts/study-leave.cjs <url>
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { const post = Worker.prototype.postMessage; window.__sent = []; Worker.prototype.postMessage = function (m, ...a) { window.__sent.push(`${Math.round(performance.now())} ${m?.kind ?? JSON.stringify(m)?.slice(0, 60)}`); return post.call(this, m, ...a); }; });
  await p.goto(process.argv[2]);
  const skip = p.getByRole('button', { name: 'Bỏ qua' }); if (await skip.count()) await skip.first().click();
  const nav = (t) => p.locator('.main-nav button', { hasText: t }).click(), sent = () => p.evaluate(() => window.__sent.splice(0).filter((x) => !/warm/.test(x)));
  await nav('Tra cứu'); await p.waitForTimeout(1500); await p.getByRole('button', { name: /^Push\/fold/ }).first().click().catch(() => {});
  await p.waitForFunction(() => !document.querySelector('.study-spot progress'), null, { timeout: 30000 }); console.log('opened', await sent());
  await nav('Hôm nay'); await p.waitForTimeout(300); await sent();
  for (const ms of [100, 500]) { await p.reload(); await p.waitForTimeout(800); await sent(); await nav('Tra cứu'); await p.waitForTimeout(ms); await nav('Hôm nay'); await p.waitForTimeout(600); console.log(`left after ${ms} ms`, await sent()); }
  await nav('Tra cứu'); await p.waitForTimeout(6000); console.log('back', await sent(), 'grids', await p.locator('.study-spot ~ .panel').count(), (await p.locator('main').innerText()).slice(0, 200).replace(/\n/g, ' | '));
  console.log('errors', errors); await b.close();
})();
