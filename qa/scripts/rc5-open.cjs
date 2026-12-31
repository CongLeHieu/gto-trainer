// Round 5: preload settings into the browser of table.cjs and open the preflop Study with the stacks per seat. TABLE_PORT=9377 node qa/scripts/rc5-open.cjs '<json over the default settings>'
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`), p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
  const env = { v: 2, updatedAt: Date.now(), settings: { tableSize: 6, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'mid', startingStackBb: 100, heroSeat: 1, buttonSeat: 4, site: 'gg', open: { openBb: 2, sb: 'limpRaise' }, playersLeft: 300, avgStackBb: 30, ...JSON.parse(process.argv[2]) } };
  await p.evaluate((x) => { localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify(x)); localStorage.setItem('gto.beginner', '{"on":false,"seen":[]}'); }, env);
  await p.goto('http://localhost:4177/'); await p.reload();
  await p.getByRole('button', { name: 'Tra cứu', exact: true }).first().click(); await p.getByRole('button', { name: 'Preflop 15–60bb' }).first().click(); await p.getByLabel('Stack từng ghế').first().check(); await p.waitForTimeout(2500); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
