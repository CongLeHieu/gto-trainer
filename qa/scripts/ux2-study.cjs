// Study: every filter on every grid of the ICM comparison, borderline list selection, tab stop after a selection, preflop filters.
const { run, tab, act } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  const page = await open();
  const idle = () => page.waitForFunction(() => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn'), null, { timeout: 60000 });
  await tab(page, 'Study'); await page.locator('.st-grid').first().waitFor({ timeout: 60000 }); await idle();
  const detail = async () => (await page.locator('.st-detail').innerText()).replace(/\s+/g, ' ').trim();
  const link = page.locator('.st-borderline button.link');
  const nLinks = await link.count();
  const name = (await link.nth(1).textContent()).trim();
  await page.locator('.st-grid [data-h="0"]').first().focus();
  await link.nth(1).click(); await page.mouse.move(2, 2);
  const hl = (await page.locator('.st-grid .cell.hl').allTextContents())[0] ?? 'none';
  rec('study: borderline click selects and outlines the hand', (await detail()).startsWith(name) && hl.startsWith(name), `${nLinks} links; ${name}; ${hl}; ${(await detail()).slice(0, 40)}`);
  await link.nth(1).click(); await page.mouse.move(2, 2);
  const stop = await page.locator('.st-grid [tabindex="0"]').first().textContent();
  rec('study: tab stop follows the borderline selection (after a cell had focus)', stop.startsWith(name), `selected ${name}, tab stop ${stop}`);
  await link.nth(0).focus(); await page.keyboard.press('Enter');
  rec('study: borderline link by keyboard', (await detail()).startsWith((await link.nth(0).textContent()).trim()));
  // focused cell, then the pointer crosses the grid
  await page.locator('.st-grid [data-h="84"]').first().focus(); const d0 = await detail();
  await page.locator('.st-grid [data-h="3"]').first().hover(); await page.mouse.move(2, 2); const d1 = await detail();
  rec('study: focused cell detail is back after the pointer leaves', d0.slice(0, 4) === d1.slice(0, 4), `${d0.slice(0, 24)} -> ${d1.slice(0, 24)}`);
  await page.evaluate(() => document.activeElement.blur());
  const filters = page.getByRole('group', { name: 'Lọc tay bài' }).locator('button');
  const labels = await filters.allTextContents();
  await page.getByRole('button', { name: /So sánh chipEV/ }).click(); await page.locator('.st-diff').waitFor({ timeout: 60000 }); await idle();
  const res = [];
  for (let i = 0; i < labels.length; i++) {
    await filters.nth(i).click();
    const dims = await page.locator('.st-grid').evaluateAll((gs) => gs.map((g) => g.querySelectorAll('.st-dim').length));
    const lit = await page.locator('.st-grid').first().locator('.cell:not(.st-dim) .st-hand').allTextContents();
    const bl = await page.locator('.st-borderline button.link').allTextContents();
    res.push({ f: labels[i], dims, blOk: bl.every((x) => lit.includes(x.trim())), pressed: await filters.nth(i).getAttribute('aria-pressed') });
  }
  rec('study: each filter dims all 3 grids alike and filters the borderline lists', res.every((r) => new Set(r.dims).size === 1 && r.blOk && r.pressed === 'true') && new Set(res.map((r) => r.dims[0])).size > 2, res.map((r) => `${r.f}:${r.dims}`).join(' | '));
  await filters.nth(0).click();
  await page.locator('.st-grid').nth(1).locator('[data-h="20"]').hover();
  const hls = await page.locator('.st-grid').evaluateAll((gs) => gs.map((g) => g.querySelector('.hl')?.dataset.h));
  rec('study: hover outlines the same hand in the 3 grids, detail has 2 rows', hls.join() === '20,20,20' && (await page.locator('.st-detail tbody tr').count()) === 2, hls.join());
  console.log('INFO  roles: ' + JSON.stringify(await page.locator('.st-grid').evaluateAll((gs) => gs.map((g) => g.getAttribute('aria-label')))));
  const cells = await page.locator('.st-changed').count(); console.log('INFO  changed cells ' + cells);
  await page.locator('details.st-villain').count().then(async (n) => { console.log('INFO  villain details in comparison ' + n); });
  await page.getByRole('button', { name: 'Một lời giải' }).click(); await idle();
  await page.locator('details.st-villain summary').click();
  const vg = page.locator('.st-villain [role=grid]'); await vg.waitFor();
  await vg.locator('[data-h="14"]').hover();
  rec('study: opponent grid detail line', /^KK: call \d+%/.test(await page.locator('.st-villain .range-grid .grid-legend > span:last-child').textContent()), await page.locator('.st-villain .range-grid .grid-legend > span:last-child').textContent());
  // Preflop: filters + click selection
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click(); await page.locator('.pf-grid').waitFor();
  const pf = page.getByRole('group', { name: 'Lọc tay bài' }).locator('button'); const pd = [];
  for (let i = 0; i < await pf.count(); i++) { await pf.nth(i).click(); pd.push(await page.locator('.pf-grid .st-dim').count()); }
  rec('preflop: filters dim the grid', new Set(pd).size > 2 && pd[0] === 0, pd.join());
  await pf.nth(0).click(); await page.locator('.pf-grid [data-h="14"]').click(); await page.evaluate(() => document.activeElement.blur()); await page.mouse.move(2, 2);
  rec('preflop: click keeps the hand after leaving', (await page.locator('.pf-detail').innerText()).startsWith('KK'));
});
