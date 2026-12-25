// Keyboard on every grid outside the trainer: Ranges, Push/Fold multi + HU + Nash, Study push/fold + ICM comparison, Preflop.
const { run, tab, gridKeys, act } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  const page = await open();
  await tab(page, 'Ranges');
  await page.locator('[role=grid]').first().waitFor(); // lazy chunk
  await gridKeys(page, page.locator('[role=grid]').first(), 'Ranges', rec);
  await tab(page, 'Push/Fold');
  await page.getByRole('button', { name: 'Giải', exact: true }).click();
  await page.locator('.pf-results [role=grid]').first().waitFor({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await gridKeys(page, page.locator('.pf-results [role=grid]').nth(i), `Push/fold multi ${i}`, rec);
  await page.getByRole('group', { name: 'Chế độ solver' }).locator('button', { hasText: /Heads-up|HU/ }).click();
  await page.getByRole('button', { name: 'Giải', exact: true }).click();
  await page.locator('[role=grid]').first().waitFor({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await gridKeys(page, page.locator('[role=grid]').nth(i), `Push/fold HU ${i}`, rec);
  await page.getByRole('group', { name: 'Chế độ solver' }).locator('button', { hasText: /Nash/ }).click();
  const nc = page.locator('.nc-grid');
  await nc.waitFor();
  await gridKeys(page, nc, 'Nash chart', rec);
  // Nash info: hover, leave, click-select, leave, keyboard focus, blur.
  const info = () => page.locator('.nc-info').textContent();
  const cell = (h) => nc.locator(`[data-h="${h}"]`);
  await page.evaluate(() => document.activeElement.blur());
  await cell(0).hover(); const h1 = await info();
  await page.mouse.move(2, 2); const h2 = await info();
  await cell(14).click(); await page.evaluate(() => document.activeElement.blur()); await cell(30).hover(); const h3 = await info();
  await page.mouse.move(2, 2); const h4 = await info();
  rec('nash: hover shows / leave returns to the selected hand / click keeps after leave', /^AA:/.test(h1) && !/^(AA|Rê chuột)/.test(h2) && /^KK:/.test(h4) && !/^KK/.test(h3), [h1, h2, h3, h4].map((x) => x.slice(0, 30)).join(' | '));
  // A focused cell with the pointer passing through and out of the grid
  await cell(40).focus(); const k1 = await info(); await cell(2).hover(); await page.mouse.move(2, 2); const k2 = await info();
  rec('nash: focused cell info is back after the pointer leaves', k1.slice(0, 4) === k2.slice(0, 4), `${k1.slice(0, 40)} -> ${k2.slice(0, 40)}`);
  // kind / opener switch keeps info in line
  await page.getByLabel('Gặp shove (call / fold)').check();
  rec('nash: call chart info follows the chart', /call vs/.test(await info()), (await info()).slice(0, 60));

  await tab(page, 'Study');
  await page.locator('.st-grid').first().waitFor({ timeout: 60000 });
  await gridKeys(page, page.locator('.st-grid').first(), 'Study push/fold', rec);
  await page.getByRole('button', { name: /So sánh chipEV/ }).click();
  await page.locator('.st-diff').waitFor({ timeout: 60000 });
  for (let i = 0; i < 3; i++) await gridKeys(page, page.locator('.st-grid').nth(i), `Study comparison ${i}`, rec);
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.locator('.pf-grid').waitFor();
  await gridKeys(page, page.locator('.pf-grid'), 'Study preflop', rec);
  await page.locator('.pf-grid [data-h="5"]').focus();
  rec('preflop: detail shows the focused hand', /^A9s/.test((await page.locator('.pf-detail').textContent()).trim()), (await page.locator('.pf-detail').textContent()).slice(0, 40));
});
