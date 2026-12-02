// B-6 tester probe: heads-up drill spots (open / call), 2bb equal stacks, 20bb equal.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(BASE); await p.waitForSelector('h2');
  const ready = () => p.waitForFunction(() => (document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]')) || document.querySelector('.drill span.error'), null, { timeout: 120000 });
  const go = async (size, min, max, stacks) => {
    if ((await p.locator('details.dr-config').getAttribute('open')) === null) await p.locator('.dr-config summary').click();
    await p.getByLabel('Số ghế').selectOption(size);
    await p.getByLabel('Stack nhỏ nhất').fill(String(min)); await p.getByLabel('Stack lớn nhất').fill(String(max));
    await p.getByLabel(stacks === 'equal' ? 'Mọi người cùng stack' : 'Stack ngẫu nhiên từng ghế').check();
    const out = [];
    await p.locator('.drill .row button.primary').first().click();
    for (let i = 0; i < 6; i++) {
      await ready();
      if (await p.locator('.drill span.error').count()) { out.push('ERR ' + await p.locator('.drill span.error').textContent()); break; }
      out.push((await p.locator('.dr-prompt').textContent()).slice(0, 90) + ' || ' + (await p.locator('.dr-seat').allTextContents()).join(','));
      await p.locator('.dr-spot button', { hasText: 'Fold (F)' }).click(); await p.waitForSelector('.dr-feedback');
      const fb = await p.locator('.dr-feedback').textContent();
      if (/NaN|undefined|Infinity/.test(fb)) out.push('BAD FEEDBACK ' + fb.slice(0, 200));
      await p.locator('.dr-spot button', { hasText: 'Tiếp' }).click();
    }
    console.log(size, min, max, stacks, '\n  ' + out.join('\n  '));
  };
  await go('2', 5, 15, 'random');
  await go('2', 2, 2, 'equal');
  await go('9', 20, 20, 'equal');
  await go('8', 2, 2, 'random');
  console.log('errors', errs);
  await b.close();
})();
