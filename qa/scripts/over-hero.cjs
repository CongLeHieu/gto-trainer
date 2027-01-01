// "Chơi cả giải": all-in over a short shove, before the hero and over his call (B-137): node qa/scripts/over-hero.cjs [base] [hands] [first seed] [width]
const { chromium } = require('playwright');
const [base = 'http://localhost:4173', hands = '40', from = '1', width = '1280'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: +width, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  const open = async () => { await page.goto(base); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  const wait = () => page.waitForFunction(() => !document.querySelector('.pfd-busy') && (document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp'))), null, { timeout: 60000 });
  const prompt = () => page.locator('.dr-prompt').first().textContent();
  await open(); await page.locator('.tr-run-config select').first().selectOption('mid'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1200);
  const seed = await page.evaluate(() => localStorage.getItem('gto.tourneyRun'));
  let before = 0, twice = 0;
  for (let k = +from; k < +from + +hands; k++) {
    await page.evaluate(([k, seed]) => { const r = JSON.parse(seed); r.rng = (r.rng + k * 7919) >>> 0; let i = 0; r.seats.forEach((x) => { if (x) { x.chips = (x.id === 0 ? 11 : i++ % 2 ? 3 : 12) * r.bb; } }); localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, [k, seed]);
    await open(); await wait();
    const call = page.locator('.dr-actions button', { hasText: /^Call/ });
    if (!(await call.count())) continue;
    const q = await prompt();
    if (q.includes('all-in lại')) { before++; console.log(k, 'BEHIND', q); await page.screenshot({ path: `/tmp/over-${width}-behind.png`, fullPage: true }); }
    if (q.includes('all-in lại')) console.log('   note', (await page.locator('.dr-spot p.small').allTextContents()).join(' ## '));
    await call.click(); await wait().catch((e) => console.log('stuck', e.message));
    const q2 = await prompt();
    if (q2.includes('Lại tới lượt')) {
      twice++; console.log(k, 'AGAIN', q2, '|', (await page.locator('.dr-actions button').allTextContents()).join(' / '));
      await page.screenshot({ path: `/tmp/over-${width}-again.png`, fullPage: true });
      if (twice === 1) { await open(); await wait(); console.log('   after reload:', await prompt()); }
      await page.locator('.dr-actions button', { hasText: twice % 2 ? /^Fold/ : /^Call/ }).first().click(); await wait(); await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')) || document.querySelector('.tr-finish'), null, { timeout: 30000 });
      console.log('   =>', (await page.locator('.dr-feedback, .dr-spot p.small').allTextContents()).join(' ## ').slice(0, 1500));
      await page.screenshot({ path: `/tmp/over-${width}-done.png`, fullPage: true });
    } else if (q.includes('all-in lại')) console.log('   =>', (await page.locator('.dr-feedback').allTextContents()).join(' ').slice(0, 500));
  }
  console.log({ hands: +hands, before, twice, errors }); await b.close();
})();
