// B-133: how long the player waits for the next hand in the preflop drill with ICM on the bubble, answering at once (1 s a hand). node qa/scripts/b133-wait.cjs [url] [hands]
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 900 } }), errs = []; global.P = p;
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(process.argv[2] || 'http://localhost:4173');
  await p.evaluate(() => { localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify({ v: 2, updatedAt: 1, settings: { tableSize: 9, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'bubble', startingStackBb: 100, heroSeat: 1, buttonSeat: 1, site: 'gg', open: { openBb: 2, sb: 'limpRaise' }, playersLeft: 155, avgStackBb: 40 } })); localStorage.setItem('gto.beginner', JSON.stringify({ on: false, seen: [] })); localStorage.setItem('gto.trainerView', 'preflop'); localStorage.setItem('gto.pfDrillConfig', JSON.stringify({ model: 'icm', v: 2 })); localStorage.setItem('gto.pfDrillLevel:anon', JSON.stringify({ v: 1, level: null, auto: false, window: [] })); });
  await p.reload();
  await p.locator('.main-nav button', { hasText: 'Luyện tập' }).click(); await p.getByRole('button', { name: /Preflop 15–60bb/ }).first().click();
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click().catch(async () => console.log((await p.locator('main').innerText()).slice(0, 800)));
  for (let i = 0; i < +(process.argv[3] || 8); i++) {
    const t = Date.now();
    await p.waitForFunction(() => document.querySelector('.pfd-act:not([disabled])') && !document.querySelector('.dr-feedback, .pfd-busy'), null, { timeout: 40000 });
    console.log(i, Date.now() - t, 'ms', (await p.locator('.dr-prompt').first().innerText()).replace(/\s+/g, ' ').slice(0, 110));
    await p.waitForTimeout(500); await p.locator('.pfd-act').first().click(); await p.locator('.dr-feedback').waitFor(); await p.waitForTimeout(500); await p.keyboard.press('Space');
  }
  console.log('errors', errs.length, errs.slice(0, 2)); await b.close();
})().catch(async (e) => { if (global.P) console.log((await global.P.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 1500)); console.log(e.message.slice(0, 400)); process.exit(1); });
