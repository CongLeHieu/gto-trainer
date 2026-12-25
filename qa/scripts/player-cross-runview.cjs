// Opens the stored runs of player-cross-runstate.mts in the real UI and shows what the player sees
const { chromium } = require('playwright'); const OUT = __dirname + '/../reports/realism-1/crosscheck/';
const runs = JSON.parse(require('fs').readFileSync('/tmp/runs.json', 'utf8'));
(async () => { const b = await chromium.launch();
  for (const k of Object.keys(runs)) { const c = await b.newContext({ viewport: { width: 1280, height: 900 } });
    await c.addInitScript((r) => { if (!sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem('gto.tourneyRun', r); } }, JSON.stringify(runs[k]));
    const p = await c.newPage(); await p.goto('http://localhost:4174/'); await p.getByRole('button', { name: 'Chơi cả giải', exact: true }).click(); await p.waitForTimeout(1200);
    await p.screenshot({ path: OUT + `run-${k}-0.png`, fullPage: true }); const go = p.getByRole('button', { name: /Chơi tiếp|Tiếp tục|Ván tiếp/ }); if (await go.count()) await go.first().click();
    await p.waitForTimeout(5000); await p.locator('main details').evaluateAll((d) => d.forEach((x) => (x.open = true)));
    console.log('=====', k, (await p.locator('main').innerText()).slice(150, 2600)); await p.screenshot({ path: OUT + `run-${k}-1.png`, fullPage: true });
    console.log('LOG', JSON.parse(await p.evaluate(() => localStorage['gto.tourneyRun'])).log.slice(0, 4)); }
  await b.close(); })();
