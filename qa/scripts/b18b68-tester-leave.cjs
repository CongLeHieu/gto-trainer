// Traces Study state after cancelling a 9-max FGS solve, then leaving / re-entering the tab. arg1: base, arg2: 'nocancel' skips the cancel, arg3 'stay' does not leave
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const E = [];
  p.on('pageerror', (e) => E.push(e.message)); p.on('console', (m) => m.type() === 'error' && E.push(m.text()));
  await p.addInitScript(() => localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify({ v: 2, updatedAt: Date.now(), settings: { tableSize: 9, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'bubble', startingStackBb: 100, heroSeat: 1, buttonSeat: 1, site: 'gg', open: { openBb: 2, sb: 'limpRaise' }, playersLeft: 151, avgStackBb: 25 } })));
  await p.goto(process.argv[2]); const tab = (n) => p.locator('nav button', { hasText: n }).first().click(); const btn = (n) => p.getByRole('button', { name: n, exact: true });
  const t0 = Date.now(); const st = async (l) => console.log(((Date.now() - t0) / 1000).toFixed(1), l, await p.evaluate(() => JSON.stringify({ status: document.querySelector('.study-spot [role=status]')?.textContent, warn: [...document.querySelectorAll('.study-results .warn')].map((x) => x.textContent.slice(0, 90)), err: [...document.querySelectorAll('.error')].map((x) => x.textContent), sub: [...document.querySelectorAll('h3.st-sub')].map((x) => x.textContent), buttons: [...document.querySelectorAll('.study-spot button')].map((x) => x.textContent).filter((x) => /Giải$|Huỷ/.test(x)) })));
  await tab('Study'); await p.waitForSelector('.st-grid'); await p.waitForTimeout(1000); await st('start');
  if (process.argv[3] !== 'nocancel') {
    await btn('So sánh ICM ↔ FGS').click(); await p.waitForTimeout(2500); await st('solving'); await btn('Huỷ').click(); await p.waitForTimeout(1500); await st('cancelled');
    await btn('Một lời giải').click(); await p.waitForTimeout(1000); await st('single');
  }
  await btn('So sánh ICM ↔ FGS').click(); await p.waitForTimeout(1500); await st('compare again');
  if (process.argv[4] !== 'stay') { await tab('Trainer'); await p.waitForTimeout(1500); await tab('Study'); }
  for (let i = 0; i < 9; i++) { await p.waitForTimeout(4000); await st('wait'); if (await p.evaluate(() => !document.querySelector('.study-spot [role=status]'))) break; }
  console.log('errors', E); await b.close();
})();
