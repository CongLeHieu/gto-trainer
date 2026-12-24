// B-45b perf: what re-renders on the Cấp 4 timer ticks, and the cost of an answer with a full (500-record) local history.
// Usage: node qa/reports/B-45b/perf-timer.cjs <rows.json> [url] [cpu throttle]
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const rows = readFileSync(process.argv[2], 'utf8'), url = process.argv[3] ?? 'http://localhost:4176', rate = +(process.argv[4] ?? 1);
(async () => {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript((rows) => {
    if (!localStorage.getItem('gto.pfDrillHistory:anon')) localStorage.setItem('gto.pfDrillHistory:anon', rows);
    window.C = []; window.LT = [];
    // React sets the PerformedWork flag (1) in production too; unchanged subtrees keep the same child pointer.
    const walk = (f, p, out) => {
      if (!f || f === p) return;
      if ([0, 11, 14, 15].includes(f.tag) && (!p || f.flags & 1)) out.push(f.type?.name || f.type?.type?.name || '?');
      if (p && f.child === p.child) return;
      for (let c = f.child; c; c = c.sibling) walk(c, p ? c.alternate : null, out);
    };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberUnmount() {}, onCommitFiberRoot(_, r) { const o = []; walk(r.current, r.current.alternate, o); window.C.push(o); } };
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.LT.push(e.duration))).observe({ entryTypes: ['longtask'] });
    const si = Storage.prototype.setItem; window.SI = [];
    Storage.prototype.setItem = function (k, v) { const t = performance.now(); si.call(this, k, v); if (/pfDrillHistory/.test(k)) window.SI.push([v.length, performance.now() - t]); };
  }, rows);
  const cdp = await page.context().newCDPSession(page);
  await page.goto(url);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForSelector('.dr-history tbody tr');
  await page.getByLabel('Độ khó').selectOption('4');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.locator('.dr-timer').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1000);
  const tick = await page.evaluate(async () => {
    const outside = []; const mo = new MutationObserver((ms) => ms.forEach((m) => { const e = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (!e?.closest('.dr-timer')) outside.push(e?.className); }));
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    window.C.length = 0; window.LT.length = 0;
    await new Promise((r) => setTimeout(r, 3000)); mo.disconnect();
    return { commits: window.C.length, componentsPerCommit: [...new Set(window.C.map((c) => c.join('+')))], outside: outside.length, longTasks: window.LT };
  });
  console.log('3 s of ticks', JSON.stringify(tick));
  const answerCost = async (label) => {
    const xs = [];
    for (let i = 0; i < 5; i++) {
      await page.waitForFunction(() => document.querySelector('.pfd-act:not([disabled])') && !document.querySelector('.dr-feedback, .pfd-busy'), null, { timeout: 60000 });
      xs.push(await page.evaluate(() => { const t = performance.now(); document.querySelector('.pfd-act').click(); return new Promise((r) => setTimeout(() => r(performance.now() - t), 0)); }));
      await page.waitForTimeout(1300);
      await page.keyboard.press('Space');
    }
    console.log(label, 'answer click -> committed ms', xs.map((x) => x.toFixed(1)).join(' '));
  };
  await answerCost('no report');
  const open = await page.evaluate(async () => { const t = performance.now(); document.querySelector('.dr-history button').click(); while (!document.querySelector('.dr-report h3')) await new Promise((r) => requestAnimationFrame(r)); return performance.now() - t; });
  console.log('report open (chunk cold) ms', open.toFixed(1));
  await answerCost('past report open');
  console.log('history setItem [chars, ms]', JSON.stringify((await page.evaluate(() => window.SI)).map(([n, t]) => [n, +t.toFixed(2)])), 'long tasks', JSON.stringify(await page.evaluate(() => window.LT)));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
