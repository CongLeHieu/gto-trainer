// B-6 tester probe: does a superseded solve (restart while loading / in-flight prefetch) delay the new spot?
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const ready = (p) => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
async function setup(p, size, stage) {
  if ((await p.locator('details.dr-config').getAttribute('open')) === null) await p.locator('.dr-config summary').click();
  await p.getByLabel('Số ghế').selectOption(size); await p.getByLabel('Giai đoạn').selectOption(stage);
}
(async () => {
  const b = await chromium.launch();
  const fresh = async () => { const c = await b.newContext(); const p = await c.newPage(); await p.goto(BASE); await p.waitForSelector('h2'); return p; };
  // baseline: 9-max FT solve and 6-max early solve
  let p = await fresh();
  await setup(p, '9', 'finalTable'); let t = Date.now(); await p.locator('.drill .row button.primary').first().click(); await ready(p); const slow = Date.now() - t;
  p = await fresh();
  await setup(p, '6', 'early'); t = Date.now(); await p.locator('.drill .row button.primary').first().click(); await ready(p); const fast = Date.now() - t;
  // A: restart while the slow solve is loading
  p = await fresh();
  await setup(p, '9', 'finalTable'); await p.locator('.drill .row button.primary').first().click();
  await p.waitForTimeout(150);
  await setup(p, '6', 'early'); t = Date.now(); await p.locator('.drill .row button.primary').first().click(); await ready(p); const restart = Date.now() - t;
  // B: answer (prefetch of a slow spot starts), immediately apply a fast config
  p = await fresh();
  await setup(p, '9', 'finalTable'); await p.locator('.drill .row button.primary').first().click(); await ready(p);
  await p.locator('.dr-spot button', { hasText: 'Fold (F)' }).click();
  await setup(p, '6', 'early'); t = Date.now(); await p.locator('.drill .row button.primary').first().click(); await ready(p); const afterPrefetch = Date.now() - t;
  console.log(JSON.stringify({ slow9maxFT: slow, fast6maxEarly: fast, restartWhileLoading: restart, applyWhilePrefetching: afterPrefetch }));
  await b.close();
})();
