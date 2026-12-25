// DRILL-2 Part D (B-24 rest): A/B of the DrillTab modulepreload links, interleaved. Serves two builds that differ only in
// those links (A = dist as built, B = the same dist with the links removed) and measures, per fresh context:
// tti = nav start → header rendered, trainer = nav start → Trainer view ready (.dr-start), and whether the DrillTab
// chunk request started before the React root mounted (both variants: React requests the lazy chunk during the first
// render, before its commit, so this is no discriminator on localhost). Usage: node qa/scripts/drill2-preload-ab.cjs <dirA> <dirB> [runs]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const [dirA, dirB, runsArg] = process.argv.slice(2);
const RUNS = +(runsArg || 15);
const serve = (dir, port) => spawn('npx', ['vite', 'preview', '--outDir', dir, '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore', detached: true });
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
(async () => {
  const servers = [serve(dirA, 4177), serve(dirB, 4178)];
  await new Promise((r) => setTimeout(r, 4000));
  const browser = await chromium.launch();
  const out = { A: { tti: [], trainer: [], pre: 0 }, B: { tti: [], trainer: [], pre: 0 } };
  try {
    for (let i = 0; i < RUNS; i++) {
      for (const [k, port] of i % 2 ? [['B', 4178], ['A', 4177]] : [['A', 4177], ['B', 4178]]) {
        const c = await browser.newContext();
        await c.addInitScript(() => {
          new MutationObserver((_, o) => {
            const r = document.getElementById('root');
            if (r && r.firstChild) { window.__mounted = performance.now(); o.disconnect(); }
          }).observe(document, { childList: true, subtree: true });
        });
        const p = await c.newPage();
        await p.goto(`http://localhost:${port}/`);
        await p.waitForSelector('header');
        const tti = await p.evaluate(() => performance.now());
        await p.waitForSelector('.dr-start');
        const trainer = await p.evaluate(() => performance.now());
        const drillStart = await p.evaluate(() => performance.getEntriesByType('resource').find((e) => /\/DrillTab-/.test(e.name))?.startTime ?? Infinity);
        const mounted = await p.evaluate(() => window.__mounted);
        out[k].tti.push(tti);
        out[k].trainer.push(trainer);
        if (drillStart < mounted) out[k].pre++;
        await c.close();
      }
    }
  } finally {
    await browser.close();
    servers.forEach((s) => { try { process.kill(-s.pid); } catch { /* gone */ } });
  }
  for (const k of ['A', 'B']) {
    console.log(`${k}: header tti median ${median(out[k].tti).toFixed(1)} ms, Trainer ready median ${median(out[k].trainer).toFixed(1)} ms, DrillTab requested before mount ${out[k].pre}/${RUNS}`);
  }
  process.exit(0);
})();
