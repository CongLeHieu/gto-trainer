// B-45 tester: ICM asked with off-grid settings (open 2.3bb) — what the drill says.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  const s = { tableSize: 8, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'bubble', startingStackBb: 100, heroSeat: 1, buttonSeat: 1, site: 'gg', open: { openBb: 2.3, sb: 'limpRaise' }, playersLeft: 165, avgStackBb: 40 };
  await ctx.addInitScript((e) => { localStorage.setItem('gto.tournamentSettings:anon', e); localStorage.setItem('gto.trainerView', 'preflop'); localStorage.setItem('gto.beginner', '{"on":false,"seen":[]}');
    localStorage.setItem('gto.pfDrillConfig', JSON.stringify({ kinds: ['rfi'], stacks: [25], model: 'icm', hardShare: 0.6 })); }, JSON.stringify({ v: 2, updatedAt: 1, settings: s }));
  await p.goto(process.argv[2] || 'http://localhost:4173/');
  await p.waitForSelector('text=Drill preflop 15–60bb');
  console.log('BEFORE START:', (await p.locator('.drill .panel').first().innerText()).slice(0, 900));
  await p.locator('.dr-start').click();
  await p.locator('.pfd-act').first().waitFor({ timeout: 60000 });
  console.log('SPOT:', await p.locator('.dr-summary').innerText(), '\n', await p.locator('.dr-spot > p.muted.small').allInnerTexts());
  await b.close();
})();
