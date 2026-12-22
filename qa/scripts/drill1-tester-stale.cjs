// DRILL-1 tester: stale spots after a manual level change (B-32 policyAllows). Usage: node qa/scripts/drill1-tester-stale.cjs [baseUrl] [from] [to] [answered|unanswered] [auto|noauto]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const from = process.argv[3] || '2', to = process.argv[4] || '3', when = process.argv[5] || 'answered', auto = process.argv[6] || 'auto';
const sum = (p) => p.evaluate(() => (document.querySelector('.dr-summary')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70) + ' | ' + (document.querySelector('.dr-prompt')?.textContent || '').slice(0, 40));
const ready = (p) => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 90000 });
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE);
  await p.waitForSelector('.dr-start');
  await p.getByLabel('Độ khó').selectOption(from);
  if (auto === 'noauto') await p.locator('label', { hasText: 'Tự động lên/xuống cấp' }).locator('input').uncheck();
  await p.evaluate(() => document.activeElement.blur());
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
  for (let i = 0; i < 4; i++) {
    await ready(p); console.log('L' + from, await sum(p));
    await p.waitForTimeout(1000); await p.keyboard.press('f'); await p.waitForSelector('.dr-feedback');
    if (i < 3) await p.keyboard.press(' ');
  }
  if (when === 'unanswered') { await p.keyboard.press(' '); await ready(p); console.log('L' + from + ' shown', await sum(p)); }
  if (when === 'race') { await p.keyboard.press(' '); }
  await p.getByLabel('Độ khó').selectOption(to);
  await p.evaluate(() => document.activeElement.blur());
  console.log('--- level ->', to, 'level select now', await p.getByLabel('Độ khó').inputValue());
  if (when === 'unanswered') { await p.keyboard.press('f'); await p.waitForSelector('.dr-feedback'); }
  if (when !== 'race') await p.keyboard.press(' ');
  for (let i = 0; i < 5; i++) {
    await ready(p); console.log('after', await sum(p), 'level', await p.getByLabel('Độ khó').inputValue());
    await p.waitForTimeout(1000); await p.keyboard.press('f'); await p.waitForSelector('.dr-feedback'); await p.keyboard.press(' ');
  }
  console.log('errors', errs);
  await b.close();
})();
