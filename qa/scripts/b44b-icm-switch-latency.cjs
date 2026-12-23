// B-44b: latency of the chipEV answer when switching model away from a running ICM solve. Usage: node qa/scripts/b44b-icm-switch-latency.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
  const state = () => page.evaluate(() => ({ title: document.querySelector('h3.pf-title')?.textContent?.trim(), status: document.querySelector('.pfs-spot [role=status]')?.textContent?.trim() || '', stale: !!document.querySelector('.pfs-results > .warn') }));
  const stacks = page.getByRole('group', { name: 'Stack nhanh' });
  for (const [stack, hero] of [['60', 'UTG'], ['50', 'UTG+1'], ['60', 'LJ']]) {
    await page.getByRole('radio', { name: 'chipEV', exact: true }).check();
    await stacks.getByRole('button', { name: stack, exact: true }).click();
    await page.getByLabel('Vị trí hero').selectOption({ label: hero });
    await page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && !document.querySelector('.pfs-results > .warn'), null, { timeout: 60000 });
    await page.getByRole('radio', { name: /^ICM/ }).check();
    await page.waitForTimeout(400);
    const during = await state();
    const t0 = Date.now();
    await page.getByRole('radio', { name: 'chipEV', exact: true }).check();
    const seen = [];
    await page.waitForFunction(() => /— chipEV/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]') && !document.querySelector('.pfs-results > .warn'), null, { timeout: 60000, polling: 50 });
    const ms = Date.now() - t0;
    console.log(`${hero} ${stack}bb: during ICM ${JSON.stringify(during)} -> chipEV fresh after ${ms}ms`);
    // then ICM again: does it restart from scratch (was it aborted) ?
    const t1 = Date.now();
    await page.getByRole('radio', { name: /^ICM/ }).check();
    await page.waitForFunction(() => /— ICM/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]') && !document.querySelector('.pfs-results > .warn'), null, { timeout: 120000 });
    console.log(`   ICM again after ${Date.now() - t1}ms; footer ${(await page.locator('.pf-footer').textContent()).trim()}`);
  }
  console.log('errors:', errors);
  await browser.close();
})();
