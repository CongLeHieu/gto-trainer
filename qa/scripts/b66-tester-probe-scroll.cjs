// B-66 tester probe: a term click that first scrolls the page (Playwright scrollIntoView) vs the scroll-closes rule.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('console', (m) => m.type()==='error' && console.log('CONSOLE', m.text()));
  await p.goto('http://localhost:4173/'); await p.waitForSelector('nav button');
  await p.locator('nav button', { hasText: 'ICM' }).click();
  await p.locator('.bf-panel h3').waitFor();
  const st = async (l) => console.log(l, await p.evaluate(() => ({ pop: !!document.querySelector('.term-pop'), y: scrollY, fgs: [...document.querySelectorAll('button.term')].find(x=>x.textContent==='FGS')?.getBoundingClientRect().top })));
  await st('start');
  await p.locator('button.term', { hasText: 'FGS' }).click(); await p.waitForTimeout(300); await st('after click1');
  await p.keyboard.press('Escape');
  await p.locator('button.term', { hasText: 'FGS' }).click(); await p.waitForTimeout(300); await st('after click2 (visible already)');
  await p.setViewportSize({ width: 1200, height: 800 }); await p.waitForTimeout(200); await st('after resize');
  await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(200); await st('after resize back');
  await p.locator('button.term', { hasText: 'FGS' }).click(); await p.waitForTimeout(300); await st('after click3');
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
  await p.locator('button.term', { hasText: 'FGS' }).click(); await p.waitForTimeout(300); await st('after click4 (from top, needs scroll)');
  await b.close();
})();
