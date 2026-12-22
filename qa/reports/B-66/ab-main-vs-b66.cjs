// Interleaved A/B: origin/main (a.localhost) vs B-66 (b.localhost), one static server on 4176 picking the dist by Host.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { chromium } = require('/opt/node-tools/node_modules/playwright/index.js');
const S = process.argv[2], N = +process.argv[3] || 10;
const ROOTS = { a: path.join(S, 'dist-main'), b: path.join(S, 'dist-b66') };
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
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
const URL = (arm) => `http://${arm}.localhost:4176/`;
const INIT = () => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: true }); };
const tbt = (page, t0) => page.evaluate((t) => window.__lt.filter((e) => e.start >= t).reduce((a, e) => a + Math.max(0, e.dur - 50), 0), t0);
const now = (p) => p.evaluate(() => performance.now());
const TABS = ['Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM', 'Trainer'];
const R = {}; const add = (k, v) => { if (process.env.DBG) console.error(k, v); (R[k] ||= []).push(v); };
const OFF = JSON.stringify({ on: false, seen: [] });

async function loadAndTabs(browser, arm, mode) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(INIT);
  if (mode === 'off') await ctx.addInitScript((v) => { localStorage.setItem('gto.beginner', v); localStorage.setItem('gto.x', '1'); }, OFF);
  const page = await ctx.newPage();
  const gl = []; page.on('request', (r) => { if (/Glossary|beginnerSync/.test(r.url())) gl.push(r.url()); });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  if (process.env.DBG) console.error('goto', arm, mode); await page.goto(URL(arm)); if (process.env.DBG) console.error('loaded');
  await page.locator('button.settings-btn').waitFor();
  add(`${arm}.${mode}.firstLoad.tti`, await now(page));
  await page.waitForTimeout(300);
  add(`${arm}.${mode}.firstLoad.tbt`, await tbt(page, 0));
  for (const t of TABS) {
    const t0 = await now(page);
    await page.locator('nav button', { hasText: t }).first().click();
    await page.waitForFunction((t) => document.querySelector('nav button.active')?.textContent === t && document.querySelector('main')?.children.length > 0 && !/^Đang tải/.test(document.querySelector('main').innerText.trim()), t);
    add(`${arm}.${mode}.tab.${t}`, (await now(page)) - t0);
    await page.waitForTimeout(150);
    add(`${arm}.${mode}.tab.${t}.tbt`, await tbt(page, t0));
  }
  // Listeners on window / document (CDP) after visiting all tabs.
  const cdp = await ctx.newCDPSession(page);
  const cnt = async (expr) => { const { result } = await cdp.send('Runtime.evaluate', { expression: expr }); const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId }); return listeners.map((l) => l.type).sort().join(','); };
  add(`${arm}.${mode}.listeners.window`, await cnt('window'));
  add(`${arm}.${mode}.listeners.document`, await cnt('document'));
  add(`${arm}.${mode}.glossaryRequests`, gl.length);
  add(`${arm}.${mode}.errors`, errs.length);
  // Drill answer latency (Trainer tab): keydown (capture, document) -> .dr-feedback in the DOM; then Space -> next spot.
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  const ready = () => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 60000 });
  await ready();
  for (let i = 0; i < 4; i++) {
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.evaluate(() => { window.__ans = new Promise((res) => {
      let t0 = 0;
      document.addEventListener('keydown', () => { t0 = performance.now(); }, { capture: true, once: true });
      const mo = new MutationObserver(() => { if (t0 && document.querySelector('.dr-feedback')) { mo.disconnect(); const tc = performance.now() - t0; requestAnimationFrame(() => setTimeout(() => res([tc, performance.now() - t0]), 0)); } });
      mo.observe(document.body, { subtree: true, childList: true });
    }); });
    await page.keyboard.press('KeyF');
    const [commit, paint] = await page.evaluate(() => window.__ans);
    add(`${arm}.${mode}.drill.answer.commit`, commit); add(`${arm}.${mode}.drill.answer.paint`, paint);
    await page.waitForTimeout(400);
    await page.keyboard.press('Space');
    await ready();
  }
  await ctx.close();
}

async function b66Only(browser) {
  // Cold popover: idle prefetch disabled so the Glossary chunk is not cached.
  const ctx = await browser.newContext();
  await ctx.addInitScript(INIT);
  await ctx.addInitScript(() => { window.requestIdleCallback = () => 0; window.cancelIdleCallback = () => {}; });
  const page = await ctx.newPage();
  await page.goto(URL('b'));
  await page.locator('button.term').first().waitFor();
  await page.waitForTimeout(300);
  const openTerm = async (loc) => {
    const t0 = await now(page);
    await loc.click();
    await page.waitForSelector('#term-pop[aria-labelledby]');
    const d = (await now(page)) - t0; await page.waitForTimeout(150); return [d, await tbt(page, t0)];
  };
  const [cold, coldTbt] = await openTerm(page.locator('main button.term').first());
  add('b.term.firstOpen.cold', cold); add('b.term.firstOpen.cold.tbt', coldTbt);
  await page.keyboard.press('Escape'); await page.waitForSelector('#term-pop', { state: 'detached' });
  const [warm] = await openTerm(page.locator('main button.term').first());
  add('b.term.open.cached', warm);
  await page.keyboard.press('Escape'); await page.waitForSelector('#term-pop', { state: 'detached' });
  // Glossary dialog with the chunk cached (popover already loaded it)
  let t0 = await now(page);
  await page.locator('.hdr-help').click();
  await page.locator('dialog.gl h2').waitFor();
  add('b.glossary.open.cached', (await now(page)) - t0);
  // search typing TBT
  t0 = await now(page);
  await page.locator('dialog.gl input[type=search]').pressSequentially('ap luc', { delay: 30 });
  await page.waitForTimeout(150);
  add('b.glossary.search.tbt', await tbt(page, t0));
  await ctx.close();
  // Cold Glossary dialog: fresh context, no idle prefetch.
  const c2 = await browser.newContext();
  await c2.addInitScript(INIT);
  await c2.addInitScript(() => { window.requestIdleCallback = () => 0; window.cancelIdleCallback = () => {}; });
  const p2 = await c2.newPage();
  await p2.goto(URL('b'));
  await p2.locator('button.settings-btn').waitFor();
  await p2.waitForTimeout(300);
  t0 = await p2.evaluate(() => performance.now());
  await p2.locator('.hdr-help').click();
  await p2.locator('dialog.gl h2').waitFor();
  add('b.glossary.open.cold', (await p2.evaluate(() => performance.now())) - t0);
  await p2.waitForTimeout(150);
  add('b.glossary.open.cold.tbt', await tbt(p2, t0));
  await c2.close();
}

(async () => {
  if (process.env.DBG) console.error('start'); const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP *.localhost 127.0.0.1'] });
  const load = [];
  for (let i = 0; i < N; i++) {
    load.push(os.loadavg()[0]);
    const order = process.env.ORDER ? process.env.ORDER.split(',') : i % 2 ? ['b', 'a'] : ['a', 'b'];
    for (const arm of order) { await loadAndTabs(browser, arm, 'on'); await loadAndTabs(browser, arm, 'off'); }
    await b66Only(browser);
    process.stderr.write(`iter ${i} done load ${os.loadavg()[0].toFixed(2)}\n`);
  }
  await browser.close(); srv.close();
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const out = {};
  for (const [k, v] of Object.entries(R)) out[k] = typeof v[0] === 'number' ? { median: +med(v).toFixed(1), min: +Math.min(...v).toFixed(1), max: +Math.max(...v).toFixed(1), n: v.length } : [...new Set(v)];
  out.loadavg = load;
  fs.writeFileSync(path.join(S, 'ab.json'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); srv.close(); process.exit(1); });
