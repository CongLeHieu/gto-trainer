// B-45 perf review: preflop drill in headless Chromium against the build served at :4176.
// node qa/reports/B-45/perf/pfdrill-browser.cjs [case...]   cases: chip icm restart offgrid
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:4176/';
const INIT = () => {
  window.__lt = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: true });
  window.__req = [];
  window.__msg = [];
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (e) => {
        const t0 = performance.now();
        const d = e.data; // deserialization happens on first access
        const dt = performance.now() - t0;
        if (d && d.result && d.result.open) window.__msg.push({ t: t0, deser: dt, src: d.result.source, icm: !!d.result.icm });
      });
    }
    postMessage(m, ...r) { if (m && m.kind === 'preflop') window.__req.push({ t: performance.now(), icm: !!m.icm, opener: m.opener, stack: m.game.stackBb }); return super.postMessage(m, ...r); }
  };
};
const now = (p) => p.evaluate(() => performance.now());
const shown = (p) => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 180000 });
const tbt = (p, t0) => p.evaluate((t) => window.__lt.filter((e) => e.start >= t).reduce((a, e) => a + Math.max(0, e.dur - 50), 0), t0);
const maxLt = (p, t0) => p.evaluate((t) => Math.max(0, ...window.__lt.filter((e) => e.start >= t).map((e) => e.dur)), t0);
const q = (xs, f) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)]; };

async function open(browser, { tracing } = {}) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(INIT);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(BASE);
  await p.locator('nav button', { hasText: 'Trainer' }).first().click();
  await p.locator('button', { hasText: 'Push/fold ≤ 20bb' }).waitFor();
  return { ctx, p, errs };
}
async function settings(p, patch) {
  await p.locator('button.settings-btn').click();
  const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
  for (const [l, v] of Object.entries(patch)) {
    const el = fld(l);
    if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(v); else await el.fill(String(v));
  }
  await d.getByRole('button', { name: 'Lưu', exact: true }).click();
  await d.waitFor({ state: 'detached' });
}
async function toPreflop(p) {
  const t0 = await now(p);
  await p.locator('button', { hasText: 'Preflop 15–60bb' }).click();
  await p.locator('.dr-start').waitFor();
  return (await now(p)) - t0;
}
async function setModel(p, model) {
  if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
  await p.locator('.dr-config input[name=pfd-model]').nth(model === 'icm' ? 1 : 0).check();
}
/** Start, then `hands` hands answered after `think` ms; returns first, waits, main-thread costs. */
async function session(p, hands, think) {
  const t0 = await now(p);
  await p.locator('.dr-start').click();
  await shown(p);
  const first = (await now(p)) - t0;
  const waits = [];
  for (let i = 0; i < hands; i++) {
    await p.waitForTimeout(think);
    await p.locator('.dr-actions button').first().click();
    await p.waitForSelector('.dr-feedback');
    const ti = await now(p);
    await p.keyboard.press('Space');
    await shown(p);
    waits.push((await now(p)) - ti);
  }
  const reqs = await p.evaluate(() => window.__req.length);
  const msgs = await p.evaluate(() => window.__msg);
  return { first, waits, reqs, tbt: await tbt(p, t0), maxLt: await maxLt(p, t0), deser: msgs.map((m) => m.deser) };
}
const fmt = (id, r, hands) => console.log(`${id}: first ${r.first.toFixed(0)} ms; next p50 ${q(r.waits, 0.5).toFixed(0)} p90 ${q(r.waits, 0.9).toFixed(0)} max ${Math.max(...r.waits).toFixed(0)} ms over ${hands}; preflop requests ${r.reqs} for ${hands + 1} hands (+1 prefetched); TBT ${r.tbt.toFixed(0)} ms, longest task ${r.maxLt.toFixed(0)} ms; e.data deserialize p50 ${q(r.deser, 0.5).toFixed(2)} max ${Math.max(...r.deser).toFixed(2)} ms`);

(async () => {
  const cases = process.argv.slice(2).length ? process.argv.slice(2) : ['chip', 'icm', 'restart', 'offgrid'];
  const browser = await chromium.launch();
  try {
    if (cases.includes('chip')) {
      for (const [tbl, think] of [[null, 1000], ['9', 1000], ['9', 0]]) {
        const { ctx, p, errs } = await open(browser);
        if (tbl) await settings(p, { 'Số ghế mỗi bàn': tbl });
        const view = await toPreflop(p);
        const r = await session(p, 20, think);
        console.log(`view switch (chunk cold) ${view.toFixed(0)} ms`);
        fmt(`chipEV grid ${tbl ? tbl + '-max' : 'default 8-max'} think ${think} ms`, r, 20);
        if (errs.length) console.log('errors', errs);
        await ctx.close();
      }
    }
    if (cases.includes('icm')) {
      for (const think of [3000, 1000]) {
        const { ctx, p, errs } = await open(browser);
        await settings(p, { 'Giai đoạn': 'bubble', 'Số ghế mỗi bàn': '9' });
        await toPreflop(p);
        await setModel(p, 'icm');
        const r = await session(p, 10, think);
        fmt(`ICM 9-max bubble think ${think} ms`, r, 10);
        const reqs = await p.evaluate(() => window.__req.map((x) => `${x.stack}/k${x.opener}`).join(' '));
        console.log('  requests', reqs);
        if (errs.length) console.log('errors', errs);
        await ctx.close();
      }
    }
    if (cases.includes('restart')) {
      // ICM: start, wait for the first hand (the prefetch of hand 2 is now running), then "Chia lại" twice quickly.
      for (const model of ['icm', 'chipEV']) {
        const { ctx, p } = await open(browser);
        await settings(p, { 'Giai đoạn': 'bubble', 'Số ghế mỗi bàn': '9' });
        await toPreflop(p);
        await setModel(p, model);
        await p.locator('.dr-start').click();
        await shown(p);
        const before = await p.evaluate(() => window.__req.length);
        const t0 = await now(p);
        await p.locator('.dr-start').click();
        await p.waitForTimeout(100);
        await p.locator('.dr-start').click();
        await shown(p);
        const t = (await now(p)) - t0;
        await p.waitForTimeout(model === 'icm' ? 12000 : 2000);
        const reqs = await p.evaluate((t0) => window.__req.map((x) => `${(x.t - t0).toFixed(0)}:${x.stack}/k${x.opener}`), t0);
        const ans = await p.evaluate((t0) => window.__msg.map((x) => (x.t - t0).toFixed(0)).join(' '), t0);
        const msgs = await p.evaluate((b) => window.__msg.length, 0);
        console.log(`restart ${model}: 2 x Chia lại -> hand in ${t.toFixed(0)} ms; requests (ms from the first Chia lại; negative = before): ${reqs.join(' ')}; answers at ${ans}`);
        await ctx.close();
      }
    }
    if (cases.includes('offgrid')) {
      const { ctx, p, errs } = await open(browser);
      await settings(p, { 'Open size (bb)': '2.3', 'Số ghế mỗi bàn': '9' });
      await toPreflop(p);
      const r = await session(p, 6, 3000);
      fmt('chipEV off-grid 9-max open 2.3bb think 3000 ms', r, 6);
      if (errs.length) console.log('errors', errs);
      await ctx.close();
    }
  } finally { await browser.close(); }
})();
