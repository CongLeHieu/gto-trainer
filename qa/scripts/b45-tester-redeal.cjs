// B-45 tester: latency of a hand after rapid "Chia lại" clicks with off-grid settings (solves are not aborted).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const s = { tableSize: 9, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'mid', startingStackBb: 100, heroSeat: 1, buttonSeat: 1, site: 'gg', open: { openBb: 3, sb: 'limpRaise' }, playersLeft: 500, avgStackBb: 40 };
  for (const clicks of [1, 1, 6]) {
    const ctx = await b.newContext(); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await ctx.addInitScript((e) => { localStorage.setItem('gto.tournamentSettings:anon', e); localStorage.setItem('gto.trainerView', 'preflop'); localStorage.setItem('gto.beginner', '{"on":false,"seen":[]}');
      localStorage.setItem('gto.pfDrillConfig', JSON.stringify({ kinds: ['rfi', 'vsRaise', 'vs3bet'], stacks: [60], model: 'chipEV', hardShare: 0.6 })); }, JSON.stringify({ v: 2, updatedAt: 1, settings: s }));
    await p.goto(process.argv[2] || 'http://localhost:4173/');
    await p.waitForSelector('text=Drill preflop 15–60bb');
    const t0 = Date.now();
    for (let i = 0; i < clicks; i++) { await p.locator('.dr-start').click(); await p.waitForTimeout(100); }
    await p.locator('.pfd-act').first().waitFor({ timeout: 120000 });
    console.log(`${clicks} click(s): first hand after ${((Date.now() - t0) / 1000).toFixed(1)}s; title ${await p.locator('.dr-summary').innerText()}; errors ${errs.length}`);
    await ctx.close();
  }
  await b.close();
})();
