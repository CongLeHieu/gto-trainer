// Satellite drill next-hand A/B (same steps as bench/app.bench.mjs, B-58 perf F-7), all 6 per-hand times kept.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('/opt/node-tools/node_modules/playwright/index.js');
const S = process.argv[2], N = +process.argv[3] || 4;
const ROOTS = { a: path.join(S, 'dist-main'), b: path.join(S, 'dist-b66') };
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const arm = (req.headers.host || '').startsWith('b.') ? 'b' : 'a';
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const root = path.resolve(ROOTS[arm]);
  let f = path.resolve(root, '.' + path.posix.normalize('/' + p));
  if (f !== root && !f.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html');
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}).listen(4176);
async function sat(browser, arm) {
  const sctx = await browser.newContext();
  const sp = await sctx.newPage();
  await sp.goto(`http://${arm}.localhost:4176/`);
  await sp.locator('button.settings-btn').click();
  const d = sp.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
  await d.getByRole('button', { name: 'Lưu', exact: true }).waitFor();
  await fld('Loại giải').selectOption('satellite');
  await fld('Số người chơi').selectOption('100');
  await fld('Giai đoạn').selectOption('bubble');
  await d.getByRole('button', { name: 'Lưu', exact: true }).click();
  await d.waitFor({ state: 'detached' });
  await sp.locator('nav button', { hasText: 'Trainer' }).click();
  await sp.getByLabel('Độ khó').selectOption('custom');
  if (!(await sp.locator('.dr-config').evaluate((el) => el.open))) await sp.locator('.dr-config summary').click();
  await sp.getByLabel('Mô hình EV').selectOption('icm');
  const ready = () => sp.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
  const ts = await sp.evaluate(() => performance.now());
  await sp.locator('.dr-start').click();
  await ready();
  const first = (await sp.evaluate(() => performance.now())) - ts;
  const per = [];
  for (let i = 0; i < 6; i++) {
    await sp.locator('body').click({ position: { x: 5, y: 5 } });
    await sp.keyboard.press('KeyF');
    await sp.waitForSelector('.dr-feedback');
    await sp.waitForTimeout(3000);
    const ti = await sp.evaluate(() => performance.now());
    await sp.keyboard.press('Space');
    await ready();
    per.push(Math.round((await sp.evaluate(() => performance.now())) - ti));
  }
  await sctx.close();
  return { first: Math.round(first), per, worst: Math.max(...per) };
}
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP *.localhost 127.0.0.1'] });
  for (let i = 0; i < N; i++) for (const arm of i % 2 ? ['b', 'a'] : ['a', 'b']) console.log(arm, JSON.stringify(await sat(browser, arm)), require('os').loadavg()[0].toFixed(2));
  await browser.close(); srv.close();
})();
