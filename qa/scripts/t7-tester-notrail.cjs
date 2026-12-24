// QA T-7 tester: a stored run without 'trail' crashes the run view on every load. Usage: node qa/scripts/t7-tester-notrail.cjs /tmp/t7-states.json (from t7-tester-states.mts), preview on 4173
const { chromium } = require('playwright');
const states = JSON.parse(require('fs').readFileSync(process.argv[2] || '/tmp/t7-states.json', 'utf8'));
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext();
  await ctx.addInitScript((v) => { if (!sessionStorage.getItem('i')) { localStorage.setItem('gto.tourneyRun', v); sessionStorage.setItem('i', '1'); } }, JSON.stringify(states.noTrail));
  const p = await ctx.newPage(); await p.goto('http://localhost:4173/'); await p.waitForSelector('nav button');
  await p.getByRole('button', { name: 'Chơi cả giải', exact: true }).click(); await p.waitForTimeout(1500);
  console.log('1:', (await p.locator('main').innerText()).slice(0, 400));
  await p.reload(); await p.waitForSelector('nav button'); await p.waitForTimeout(1000);
  console.log('2:', (await p.locator('main').innerText()).slice(0, 400));
  const btn = p.getByRole('button', { name: 'Chơi cả giải', exact: true }); if (await btn.count()) { await btn.click(); await p.waitForTimeout(1000); }
  console.log('3:', (await p.locator('main').innerText()).slice(0, 400));
  await b.close();
})();
