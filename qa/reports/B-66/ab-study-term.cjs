// Focused: (1) Study tab TTI right after first load (300 ms) vs after 2.5 s idle, A vs B-on vs B-off;
// (2) in-page event→commit→paint of a cached term popover open (B-on).
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('/opt/node-tools/node_modules/playwright/index.js');
const S = process.argv[2], N = +process.argv[3] || 12;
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
const R = {}; const add = (k, v) => (R[k] ||= []).push(v);
const OFF = JSON.stringify({ on: false, seen: [] });
async function study(browser, arm, off, wait) {
  const ctx = await browser.newContext();
  if (off) await ctx.addInitScript((v) => { localStorage.setItem('gto.beginner', v); localStorage.setItem('gto.x', '1'); }, OFF);
  const page = await ctx.newPage();
  await page.goto(`http://${arm}.localhost:4176/`);
  await page.locator('button.settings-btn').waitFor();
  await page.waitForTimeout(wait);
  const t0 = await page.evaluate(() => performance.now());
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.waitForFunction(() => document.querySelector('nav button.active')?.textContent === 'Study' && !/^Đang tải/.test(document.querySelector('main').innerText.trim()));
  add(`${arm}${off ? '-off' : arm === 'b' ? '-on' : ''}.study.wait${wait}`, (await page.evaluate(() => performance.now())) - t0);
  await ctx.close();
}
async function termPaint(browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('http://b.localhost:4176/');
  await page.locator('main .intro button.term').waitFor();
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => /Glossary.*\.js/.test(r.name)));
  await page.waitForTimeout(500);
  const term = page.locator('main .intro button.term').first();
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => { window.__m = new Promise((res) => {
      document.addEventListener('click', (e) => {
        const t0 = e.timeStamp;
        const mo = new MutationObserver(() => { if (document.querySelector('#term-pop[aria-labelledby]')) { mo.disconnect(); const c = performance.now() - t0; requestAnimationFrame(() => setTimeout(() => res([c, performance.now() - t0]), 0)); } });
        mo.observe(document.body, { childList: true, subtree: true });
      }, { capture: true, once: true });
    }); });
    await term.click();
    const [c, p] = await page.evaluate(() => window.__m);
    add('b.term.cached.commit', c); add('b.term.cached.paint', p);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#term-pop', { state: 'detached' });
  }
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP *.localhost 127.0.0.1'] });
  for (let i = 0; i < N; i++) {
    const cfg = [['a', false], ['b', false], ['b', true]];
    if (i % 2) cfg.reverse();
    for (const wait of [300, 2500]) for (const [arm, off] of cfg) await study(browser, arm, off, wait);
    await termPaint(browser);
    process.stderr.write(`iter ${i}\n`);
  }
  await browser.close(); srv.close();
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  for (const [k, v] of Object.entries(R)) console.log(k.padEnd(24), 'median', med(v).toFixed(1), 'min', Math.min(...v).toFixed(1), 'max', Math.max(...v).toFixed(1), 'n', v.length);
})();
