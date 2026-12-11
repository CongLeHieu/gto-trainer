// P3-1a tester: stack depths 15–60 (quick buttons + slider), every RFI opener at 9-max and HU, facing nodes, timings.
// Usage: node qa/scripts/p3a-tester-stacks.cjs [baseUrl]
const L = require('./p3a-tester-lib.cjs');
const { rec, info } = L;
(async () => {
  const { browser, page } = await L.open();
  await L.setSettings(page, { table: 9, ante: 'bb', anteAmt: 1, open: 2.2 });
  await L.gotoPreflop(page);
  await L.idle(page);
  const slider = page.locator('#pfs-stack');
  rec('slider range 15..60 step 1', (await slider.getAttribute('min')) === '15' && (await slider.getAttribute('max')) === '60' && (await slider.getAttribute('step')) === '1');
  // Every RFI opener at 15 / 25 / 40 / 60 (9-max BB ante)
  const heroes = await L.options(page, 'Vị trí hero');
  for (const s of [15, 25, 40, 60]) {
    await L.quick(page, s);
    for (const h of heroes) {
      await page.getByLabel('Vị trí hero').selectOption({ label: h });
      const t0 = Date.now();
      await L.idle(page);
      const ms = Date.now() - t0;
      const t = await L.title(page);
      const foot = await L.text(page, '.pf-footer');
      const sum = await L.text(page, '.pf-summary');
      rec(`9-max ${s}bb RFI ${h}: title + converged`, t === `${h} open (RFI) — ${s}bb — chipEV` && !/chưa đạt/.test(foot), `${t} | ${foot}`);
      info(`9-max ${s}bb ${h}`, `${sum} | ${ms}ms wall`);
    }
  }
  // Slider intermediate values
  for (const v of ['17', '33', '59', '15', '60']) {
    await slider.fill(v);
    await L.idle(page);
    const t = await L.title(page);
    rec(`slider ${v}: title follows`, new RegExp(`— ${v}bb —`).test(t), t);
  }
  // BB vs BTN, SB vs BTN, BTN vs CO at each depth: 3-bet availability
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  for (const [hero, opener] of [['BB', 'BTN'], ['SB', 'BTN'], ['BTN', 'CO'], ['BB', 'UTG']]) {
    await page.getByLabel('Vị trí hero').selectOption({ label: hero });
    await page.getByLabel('Người open').selectOption({ label: opener });
    for (const s of [15, 20, 25, 30, 40, 50, 60]) {
      await L.quick(page, s);
      await L.idle(page);
      const t = await L.title(page);
      const lg = await L.text(page, '.pf-legend');
      const rare = await L.text(page, '.pfs-results [role=note]');
      const sum = await L.text(page, '.pf-summary');
      info(`${hero} vs ${opener} ${s}bb`, `${t} | ${rare || lg} | ${sum}`);
      rec(`${hero} vs ${opener} ${s}bb: title`, t.startsWith(`${hero} vs ${opener} open 2.2bb — ${s}bb`) , t);
      if (s === 15) rec(`${hero} vs ${opener} 15bb: no 3-bet`, !/3-bet/.test(lg), lg);
      if (hero !== 'BB') rec(`${hero} vs ${opener} ${s}bb: no Call for non-BB`, !/Call/.test(lg), lg);
    }
  }
  // vs all-in across depths: rare node at deep stacks?
  await page.getByRole('radio', { name: 'Gặp open shove', exact: true }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await page.getByLabel('Người open').selectOption({ label: 'BTN' });
  for (const s of [15, 25, 40, 60]) {
    await L.quick(page, s);
    await L.idle(page);
    const rare = await L.text(page, '.pfs-results [role=note]');
    const grid = await page.locator('.pf-grid').count();
    info(`BB vs BTN all-in ${s}bb`, `${await L.title(page)} | rare=${rare} | grid=${grid} | ${await L.text(page, '.pf-summary')}`);
    rec(`BB vs BTN all-in ${s}bb: rare message xor grid`, (rare ? 1 : 0) + (grid ? 1 : 0) === 1);
  }
  // HU every node at 15 / 60
  await L.setSettings(page, { table: 2 });
  for (const s of [15, 60]) {
    await L.quick(page, s);
    for (const kind of ['Open (RFI)', 'Gặp open raise', 'Gặp open shove']) {
      await page.getByRole('radio', { name: kind, exact: true }).check();
      await L.idle(page);
      const t = await L.title(page);
      info(`HU ${s}bb ${kind}`, `${t} | ${await L.text(page, '.pf-legend')} | ${await L.text(page, '.pfs-results [role=note]')} | ${await L.text(page, '.pf-summary')} | ${await L.text(page, '.pf-footer')}`);
      rec(`HU ${s}bb ${kind}: shows a result`, t.length > 0 && (await page.locator('.pf-grid .pf-cell').count() === 169 || (await L.text(page, '.pfs-results [role=note]')).length > 0), t);
    }
  }
  await L.finish(browser, __dirname + '/p3a-tester-stacks-results.json');
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
