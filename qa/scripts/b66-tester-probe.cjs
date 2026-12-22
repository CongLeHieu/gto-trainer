// B-66 tester probe: dumps the controls and term buttons of each tab (fresh device). Usage: node qa/scripts/b66-tester-probe.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await p.goto(BASE); await p.waitForSelector('nav button');
  for (const t of ['Trainer', 'Study', 'Push/Fold', 'ICM']) {
    await p.locator('nav button', { hasText: t }).first().click(); await p.waitForTimeout(1500);
    const d = await p.evaluate(() => ({
      selects: [...document.querySelectorAll('main select')].map((s) => `${s.getAttribute('aria-label') || s.id}: ${[...s.options].map((o) => o.value + '=' + o.text).join('|')}`),
      buttons: [...document.querySelectorAll('main button')].map((x) => x.textContent.trim()).filter(Boolean).slice(0, 40),
      terms: [...document.querySelectorAll('button.term')].map((x) => x.textContent),
    }));
    console.log('=== ' + t, JSON.stringify(d, null, 1));
  }
  await b.close();
})();
