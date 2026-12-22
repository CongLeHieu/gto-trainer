// DRILL-1 tester: level change after a long run at a level (buffer full). Usage: node qa/scripts/drill1-tester-stale2.cjs [baseUrl] from to nBefore
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const from = process.argv[3] || '4', to = process.argv[4] || '1', nBefore = +(process.argv[5] || 10);
const info = (p) => p.evaluate(() => ({
  lvl: document.querySelector('select[aria-label="Độ khó"]').value,
  sum: (document.querySelector('.dr-summary')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50),
  pr: (document.querySelector('.dr-prompt')?.textContent || '').slice(0, 45),
  cards: [...document.querySelectorAll('.dr-spot .hand .card')].map((c) => c.textContent).join(''),
  rng: !!document.querySelector('.dr-rng'),
}));
const ready = (p) => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 90000 });
const answer = async (p, i) => { await p.waitForTimeout(1000); await p.keyboard.press(i % 2 ? 'f' : (await p.locator('.dr-prompt').textContent()).includes('call hay') ? 'c' : 's'); await p.waitForSelector('.dr-feedback'); };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto(BASE); await p.waitForSelector('.dr-start');
  await p.getByLabel('Độ khó').selectOption(from); await p.evaluate(() => document.activeElement.blur());
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
  for (let i = 0; i < nBefore; i++) { await ready(p); console.log('B', JSON.stringify(await info(p))); await answer(p, i); await p.keyboard.press(' '); }
  await ready(p); console.log('X', JSON.stringify(await info(p)));
  await p.getByLabel('Độ khó').selectOption(to); await p.evaluate(() => document.activeElement.blur());
  await answer(p, 1); await p.keyboard.press(' ');
  for (let i = 0; i < 5; i++) { await ready(p); console.log('A', JSON.stringify(await info(p))); await answer(p, i); await p.keyboard.press(' '); }
  await b.close();
})();
