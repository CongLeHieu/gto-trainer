// QA T-7 tester: injected stored runs (near win, corrupt). Usage: node qa/scripts/t7-tester-stored.cjs /tmp/t7-states.json [baseUrl]
const { chromium } = require('playwright');
const states = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const BASE = process.argv[3] || 'http://localhost:4173/';
(async () => {
  const browser = await chromium.launch();
  for (const [k, v] of Object.entries(states)) {
    const ctx = await browser.newContext();
    await ctx.addInitScript((v) => { if (!sessionStorage.getItem('i')) { localStorage.setItem('gto.tourneyRun', v); sessionStorage.setItem('i', '1'); } }, JSON.stringify(v));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await page.getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
    await page.waitForTimeout(1500);
    let fin = '';
    for (let i = 0; i < 80; i++) {
      if (await page.locator('.tr-finish').count()) { fin = await page.locator('.tr-finish').innerText(); break; }
      const ask = await page.locator('.dr-actions button:not([disabled])').count() && !(await page.locator('.dr-spot .dr-feedback').count());
      if (ask) { await page.keyboard.press('s'); await page.waitForTimeout(200); continue; }
      const nx = page.getByRole('button', { name: /Ván tiếp/ });
      if (await nx.count() && await nx.isEnabled()) { await nx.click(); continue; }
      await page.waitForTimeout(300);
    }
    const body = (await page.locator('.drill').first().innerText().catch(() => '(no .drill)')).slice(0, 300);
    console.log(`${k}: finish="${fin.slice(0, 200)}" errors=${JSON.stringify(errors)} body=${JSON.stringify(body)}`);
    await ctx.close();
  }
  await browser.close();
})();
