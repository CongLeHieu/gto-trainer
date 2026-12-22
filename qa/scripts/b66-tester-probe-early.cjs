// B-66 tester probe: a popover opened right after a tab switch, while the tab is still loading (layout shift / scroll).
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  for (const [t, term, scrolled] of [['ICM', 'ICM', false], ['ICM', 'ICM', true], ['Study', 'EV', false], ['Study', 'EV', true], ['Push/Fold', 'shove hoặc fold', true]]) {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto(BASE); await p.waitForSelector('nav button');
    let scrolls = 0;
    await p.exposeFunction('__s', () => { scrolls++; });
    await p.evaluate(() => addEventListener('scroll', () => window.__s()));
    if (scrolled) { await p.evaluate(() => scrollTo(0, 300)); await p.waitForTimeout(200); }
    await p.locator('nav button', { hasText: t }).first().click();
    const btn = p.locator('button.term', { hasText: term }).first();
    await btn.waitFor();
    const s0 = scrolls;
    await btn.click();
    await p.waitForTimeout(150);
    const open1 = await p.locator('.term-pop').count();
    await p.waitForTimeout(3000);
    const open2 = await p.locator('.term-pop').count();
    console.log(`${t} "${term}" page scrolled first: ${scrolled} → open after 150ms: ${open1}, after 3s: ${open2}, scroll events after the click: ${scrolls - s0}, scrollY ${await p.evaluate(() => scrollY)}`);
    await p.close();
  }
  await b.close();
})();
