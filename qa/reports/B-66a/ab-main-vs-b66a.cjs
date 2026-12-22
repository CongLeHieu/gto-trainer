// B-66a perf: interleaved A/B, origin/main (a.localhost) vs B-66a (b.localhost), both built WITH dummy Supabase env
// (what Vercel ships). One static server on 4176 picks the dist by Host and gzips JS/CSS/HTML (as a CDN would; Vercel
// serves brotli, slightly smaller). Every request to example.supabase.co is faked by page.route (no network).
// Usage: node ab-main-vs-b66a.cjs <scratch dir holding dist-main-prod/ and dist-b-prod/> [N] [N3g]
// Scenarios per arm, arm order alternating per iteration:
//   anon     first load, no stored session (unthrottled, Fast 4G, Fast 3G)
//   session  first load with a stored sb-example-auth-token session: time until the signed-in header shows the email
//   signin   (Fast 3G, cold chunk) click "Đăng nhập" -> form usable (popover open, email focused); email typed at once
//            and submitted -> "Đã gửi link" status (worst case: zero typing time); and the same after a 250 ms hover.
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const { chromium } = require('playwright');
const S = process.argv[2], N = +process.argv[3] || 10, N3G = +process.argv[4] || 5;
const ROOTS = { a: path.join(S, 'dist-main-prod'), b: path.join(S, 'dist-b-prod') };
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const gzCache = new Map();
const srv = http.createServer((req, res) => {
  const arm = (req.headers.host || '').startsWith('b.') ? 'b' : 'a';
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const root = path.resolve(ROOTS[arm]);
  let f = path.resolve(root, '.' + path.posix.normalize('/' + p));
  if (f !== root && !f.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html');
  const ext = path.extname(f);
  const h = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' };
  if (/\.(js|css|html|json|svg)$/.test(ext) && /gzip/.test(req.headers['accept-encoding'] || '')) {
    if (!gzCache.has(f)) gzCache.set(f, zlib.gzipSync(fs.readFileSync(f), { level: 6 }));
    res.writeHead(200, { ...h, 'content-encoding': 'gzip', 'content-length': gzCache.get(f).length });
    return res.end(gzCache.get(f));
  }
  res.writeHead(200, h); fs.createReadStream(f).pipe(res);
}).listen(4176);
const ORIGIN = (arm) => `http://${arm}.localhost:4176/`;
const SB = 'https://example.supabase.co';
const USER = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'b66a@example.com', user_metadata: {}, app_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
// Lighthouse / DevTools "Fast 3G": 562.5 ms RTT, 1.6 Mbps * 0.9 down, 750 kbps * 0.9 up.
const FAST3G = { offline: false, latency: 562.5, downloadThroughput: (1.6 * 1024 * 1024 / 8) * 0.9, uploadThroughput: (750 * 1024 / 8) * 0.9 };
// DevTools "Fast 4G": 165 ms RTT (latency 60 * 2.75), 9 Mbps * 0.9 down, 1.5 Mbps * 0.9 up.
const FAST4G = { offline: false, latency: 165, downloadThroughput: (9 * 1024 * 1024 / 8) * 0.9, uploadThroughput: (1.5 * 1024 * 1024 / 8) * 0.9 };
const INIT = () => {
  window.__lt = []; window.__m = {};
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: true });
  const mo = new MutationObserver(() => {
    const m = window.__m;
    if (!m.nav && document.querySelector('nav button')) m.nav = performance.now();
    if (!m.authBtn && document.querySelector('.hdr-auth > button')) m.authBtn = performance.now();
    if (!m.user && document.querySelector('.hdr-user')) m.user = performance.now();
  });
  document.addEventListener('DOMContentLoaded', () => mo.observe(document.body, { subtree: true, childList: true }));
};
const R = {}; const add = (k, v) => { if (process.env.DBG) console.error(k, v); (R[k] ||= []).push(v); };

async function ctxFor(browser, { storage = {}, net = null } = {}) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(INIT);
  await ctx.route(`${SB}/**`, (route) => {
    const req = route.request(); const u = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname === '/auth/v1/user') return json(200, USER);
    if (u.pathname === '/auth/v1/otp') return json(200, {});
    if (u.pathname.startsWith('/rest/v1/')) return json(200, req.method() === 'GET' ? [] : null);
    return json(404, {});
  });
  if (Object.keys(storage).length) await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); }, storage);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const chunk = []; page.on('request', (r) => { if (/supabaseClient-/.test(r.url())) chunk.push(r.url()); });
  if (net) { const cdp = await ctx.newCDPSession(page); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', net); }
  return { ctx, page, errs, chunk };
}
const pageStats = (page) => page.evaluate(() => {
  const res = performance.getEntriesByType('resource'); const nav = performance.getEntriesByType('navigation')[0];
  const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
  const bytes = res.reduce((a, r) => a + r.transferSize, nav.transferSize);
  const tbt = window.__lt.reduce((a, e) => a + Math.max(0, e.dur - 50), 0);
  return { fcp, bytes, tbt, ...window.__m };
});

async function anon(browser, arm, tag, net) {
  const s = await ctxFor(browser, { net });
  await s.page.goto(ORIGIN(arm));
  await s.page.waitForSelector('.hdr-auth > button');
  await s.page.waitForTimeout(net ? 2500 : 1000);
  const st = await pageStats(s.page);
  add(`${arm}.anon.${tag}.fcp`, st.fcp); add(`${arm}.anon.${tag}.render`, st.authBtn); add(`${arm}.anon.${tag}.tbt`, st.tbt);
  add(`${arm}.anon.${tag}.kbTransferred`, st.bytes / 1024); add(`${arm}.anon.${tag}.chunkRequests`, s.chunk.length); add(`${arm}.anon.${tag}.errors`, s.errs.length);
  await s.ctx.close();
}

async function session(browser, arm, tag, net) {
  const now = Math.floor(Date.now() / 1000);
  const sess = { access_token: 'fake.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: USER };
  const s = await ctxFor(browser, { storage: { 'sb-example-auth-token': JSON.stringify(sess) }, net });
  await s.page.goto(ORIGIN(arm));
  await s.page.waitForSelector('.hdr-user', { timeout: 30000 });
  await s.page.waitForTimeout(net ? 2500 : 1000);
  const st = await pageStats(s.page);
  add(`${arm}.session.${tag}.render`, st.nav); add(`${arm}.session.${tag}.signedInHeader`, st.user); add(`${arm}.session.${tag}.tbt`, st.tbt);
  add(`${arm}.session.${tag}.kbTransferred`, st.bytes / 1024); add(`${arm}.session.${tag}.errors`, s.errs.length);
  await s.ctx.close();
}

async function signin(browser, arm, hoverMs) {
  const s = await ctxFor(browser, { net: FAST3G });
  await s.page.goto(ORIGIN(arm));
  const btn = s.page.locator('.hdr-auth > button');
  await btn.waitFor();
  await s.page.waitForTimeout(3000); // page settled (lazy tab chunks fetched) before the user reaches for the button
  if (hoverMs) { await btn.hover(); await s.page.waitForTimeout(hoverMs); }
  // In-page timestamps: click -> popover visible with the email focused (form usable); then type + submit at once.
  await s.page.evaluate(() => {
    window.__si = {};
    const b = document.querySelector('.hdr-auth > button');
    b.addEventListener('click', () => { window.__si.click = performance.now(); }, { capture: true, once: true });
    const pop = document.getElementById('auth-popover');
    const mo = new MutationObserver(() => {
      if (!window.__si.usable && !pop.hidden && document.activeElement?.id === 'auth-email') window.__si.usable = performance.now();
      if (!window.__si.status && /Đã gửi link/.test(pop.textContent)) { window.__si.status = performance.now(); mo.disconnect(); }
    });
    mo.observe(pop, { subtree: true, childList: true, attributes: true, characterData: true });
    document.addEventListener('focusin', () => { if (!window.__si.usable && !pop.hidden && document.activeElement?.id === 'auth-email') window.__si.usable = performance.now(); });
  });
  await btn.click();
  await s.page.fill('#auth-email', 'b66a@example.com');
  await s.page.locator('#auth-popover button', { hasText: 'Đăng nhập' }).click();
  await s.page.waitForFunction(() => window.__si.status, null, { timeout: 30000 });
  const r = await s.page.evaluate(() => {
    const c = performance.getEntriesByType('resource').find((e) => /supabaseClient-/.test(e.name));
    return { ...window.__si, chunkEnd: c?.responseEnd, chunkStart: c?.startTime };
  });
  const tag = hoverMs ? `hover${hoverMs}` : 'cold';
  add(`${arm}.signin.${tag}.usable`, r.usable - r.click);
  add(`${arm}.signin.${tag}.submitToStatus`, r.status - r.click);
  if (r.chunkEnd != null) add(`${arm}.signin.${tag}.chunkReadyAfterClick`, r.chunkEnd - r.click);
  add(`${arm}.signin.${tag}.errors`, s.errs.length);
  await s.ctx.close();
}

const stat = (xs) => { const s = [...xs].sort((a, b) => a - b); const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; return { n: s.length, median: +med.toFixed(2), min: +s[0].toFixed(2), max: +s[s.length - 1].toFixed(2) }; };

(async () => {
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < N; i++) for (const arm of i % 2 ? ['b', 'a'] : ['a', 'b']) { await anon(browser, arm, 'nothrottle', null); await session(browser, arm, 'nothrottle', null); }
    for (let i = 0; i < N3G; i++) for (const arm of i % 2 ? ['b', 'a'] : ['a', 'b']) { await anon(browser, arm, 'fast4g', FAST4G); await session(browser, arm, 'fast4g', FAST4G); }
    for (let i = 0; i < N3G; i++) for (const arm of i % 2 ? ['b', 'a'] : ['a', 'b']) {
      await anon(browser, arm, 'fast3g', FAST3G); await session(browser, arm, 'fast3g', FAST3G);
      await signin(browser, arm, 0); await signin(browser, arm, 250);
    }
  } finally { await browser.close(); srv.close(); }
  const out = {}; for (const [k, v] of Object.entries(R)) out[k] = stat(v);
  fs.writeFileSync(path.join(__dirname, 'ab-main-vs-b66a.json'), JSON.stringify({ when: new Date().toISOString(), N, N3G, raw: R, stats: out }, null, 1));
  for (const [k, v] of Object.entries(out)) console.log(k.padEnd(44), JSON.stringify(v));
})().catch((e) => { console.error(e); process.exit(1); });
