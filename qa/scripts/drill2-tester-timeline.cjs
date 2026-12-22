// DRILL-2 tester: request timeline of the interactive worker around Chia lại during the pre-solve (seeded spots).
// Logs, per request: post time, kind / urgent, cancel time, first progress, reply time and type (ms from Chia lại).
// Usage: node qa/scripts/drill2-tester-timeline.cjs url [level=2] [seed=1003]
const { chromium } = require('playwright');
const [URL_, LEVEL = '2', SEED = '1003'] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch();
  const c = await browser.newContext();
  await c.addInitScript((s) => {
    let a = s >>> 0;
    Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const W = window.Worker;
    window.__log = [];
    window.Worker = class extends W {
      constructor(...x) {
        super(...x);
        const w = (window.__wn = (window.__wn || 0) + 1);
        window.__log.push({ t: performance.now(), w, ev: 'new' });
        this.addEventListener('message', (e) => {
          const d = e.data || {};
          window.__log.push({ t: performance.now(), w, id: d.id, ev: d.progress ? 'progress' : d.cancelled ? 'cancelled' : d.error !== undefined ? 'error' : 'result', p: d.progress });
        });
      }
      postMessage(m, ...r) {
        window.__log.push({ t: performance.now(), w: this.__w, id: m.kind === 'cancel' ? m.target : m.id, ev: m.kind === 'cancel' ? 'cancel' : 'post', kind: m.kind, urgent: m.urgent, from: undefined });
        return super.postMessage(m, ...r);
      }
      terminate() { window.__log.push({ t: performance.now(), ev: 'terminate' }); return super.terminate(); }
    };
  }, +SEED);
  const p = await c.newPage();
  await p.goto(URL_);
  await p.locator('.dr-start').waitFor();
  await p.getByLabel('Độ khó').selectOption(LEVEL);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  const spotShown = () => p.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout: 180000 });
  await p.locator('.dr-start').click();
  await spotShown();
  for (let i = 0; i < 3; i++) {
    await p.waitForTimeout(1000);
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('KeyF');
    await p.waitForSelector('.dr-feedback');
    await p.keyboard.press('Space');
    await spotShown();
    await p.waitForTimeout(300);
    const t0 = await p.evaluate(() => { window.__log.push({ t: performance.now(), ev: '--- Chia lại' }); return performance.now(); });
    await p.locator('.dr-start').click();
    await spotShown();
    const t1 = await p.evaluate(() => performance.now());
    const log = await p.evaluate(() => window.__log);
    // Collapse progress: first and last per id.
    const seen = new Map();
    const out = [];
    for (const e of log.filter((e) => e.t >= t0 - 4000)) {
      if (e.ev === 'progress') { const s = seen.get(e.id); if (!s) { seen.set(e.id, e); out.push({ ...e, ev: 'progress(first)' }); } continue; }
      out.push(e);
    }
    console.log(`redeal ${i + 1}: ${Math.round(t1 - t0)} ms`);
    for (const e of out) console.log(`  ${Math.round(e.t - t0).toString().padStart(7)}  ${e.ev}${e.id !== undefined ? ' #' + e.id : ''}${e.kind ? ' ' + e.kind : ''}${e.urgent ? ' urgent' : ''}${e.p ? ' ' + e.p.join('/') : ''}`);
  }
  await browser.close();
})();
