// Realism 13: an impatient player: wait for the next hand when he answers at once; then the push/fold table and the Nash chart at 4bb.
(async () => { const { page, errs } = await require('./rc13-lib.cjs')();
  await page.goto('about:blank'); await page.goto('http://localhost:4173/' + process.argv[2]); await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Chơi ngay' }).click(); const w = []; let t = Date.now();
  for (let k = 0; k < 25; k++) { await page.waitForFunction(() => !document.querySelector('.dr-feedback') && document.querySelector('.dr-spot:not([aria-busy=true]) .dr-actions button:not([disabled])'), null, { timeout: 60000 }); w.push(Date.now() - t); await page.keyboard.press('f'); await page.waitForSelector('.dr-feedback'); t = Date.now(); await page.keyboard.press('Space'); }
  console.log('waits ms', w.join(' ')); 
  await page.goto('http://localhost:4173/'); await page.getByRole('button', { name: 'Tra cứu', exact: true }).first().click(); await page.getByRole('button', { name: 'Bảng push/fold', exact: true }).first().click(); await page.waitForTimeout(1500);
  await page.locator('main input[type=range]').first().evaluate((e) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '7'); e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.getByRole('button', { name: 'Giải', exact: true }).click(); await page.waitForTimeout(4000);
  const main = async () => (await page.locator('main').innerText()).replace(/\n{2,}/g, '\n').replace(/\n([^\n]{1,8})(?=\n)/g, ' $1');
  console.log((await main()).slice(0, 2600)); await page.getByText('Nash chart', { exact: true }).first().click(); await page.waitForTimeout(3000); console.log('CHART', (await main()).slice(0, 2500)); await page.screenshot({ path: '/tmp/rc13-chart.png' }); console.log(errs); process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
