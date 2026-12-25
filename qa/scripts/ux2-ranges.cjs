// Ranges paint: Shift+arrows, edges, Ctrl/Alt, drag, release outside, right button, touch tap; one paint per press.
const { run, tab, act } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  const page = await open();
  await tab(page, 'Ranges');
  const g = page.locator('[role=grid]').first();
  const cell = (h) => g.locator(`[data-h="${h}"]`);
  const painted = () => g.locator('[role=gridcell]').evaluateAll((els) => els.filter((e) => parseFloat(e.querySelector('.fill').style.width) > 0).map((e) => +e.dataset.h).join());
  const clear = () => page.getByRole('button', { name: 'Xoá lưới' }).click();
  const center = async (h) => { const b = await cell(h).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  rec('aria-readonly=false on the paint grid', (await g.getAttribute('aria-readonly')) === 'false');
  await cell(0).focus();
  await page.keyboard.press('ArrowRight'); rec('plain arrow does not paint', (await painted()) === '', await painted());
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  rec('Shift+arrows paint start + path', (await painted()) === '1,2,15' && (await act(page)).h === 15, await painted());
  await clear(); await cell(20).focus(); await page.keyboard.press('Shift+End');
  console.log('INFO  Shift+End from 20 paints: ' + await painted());
  await clear(); await cell(12).focus(); await page.keyboard.press('Shift+ArrowRight');
  console.log('INFO  Shift+Right at the row end paints: ' + await painted());
  await clear(); await cell(30).focus(); await page.keyboard.press('Enter'); const e1 = await painted(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space');
  rec('Enter and Space paint', e1 === '30' && (await painted()) === '30,31', await painted());
  await clear();
  // drag along row 0
  let [x, y] = await center(0); await page.mouse.move(x, y); await page.mouse.down();
  for (const h of [1, 2, 3]) { [x, y] = await center(h); await page.mouse.move(x, y, { steps: 3 }); }
  await page.mouse.up(); [x, y] = await center(16); await page.mouse.move(x, y);
  rec('drag paints 4, hover after release does not', (await painted()) === '0,1,2,3', await painted());
  await clear();
  // release outside
  const box = await g.boundingBox();
  [x, y] = await center(26); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(box.x - 8 > 0 ? box.x - 8 : 1, y, { steps: 4 }); await page.mouse.up();
  [x, y] = await center(41); await page.mouse.move(x, y, { steps: 6 });
  rec('release outside the grid ends the paint', (await painted()) === '26', await painted());
  await clear();
  // release outside after leaving quickly; back in with the button still down
  [x, y] = await center(26); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(1, y); [x, y] = await center(27); await page.mouse.move(x, y, { steps: 1 });
  console.log('INFO  leave + come back with the button held paints: ' + await painted()); await page.mouse.up();
  await clear();
  await cell(60).click({ button: 'right' }); rec('right click does not paint', (await painted()) === '', await painted());
  // 50% brush, no double effect
  await page.getByRole('button', { name: '50%', exact: true }).click(); await cell(5).click();
  rec('50% brush width', (await cell(5).locator('.fill').evaluate((e) => e.style.width)) === '50%');
  const live = await page.locator('.range-grid .grid-legend > span:last-child').textContent(); rec('detail line after click', /^A9s: 50%/.test(live), live);
  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await tab(phone, 'Ranges');
  const pg = phone.locator('[role=grid]').first();
  await pg.locator('[data-h="17"]').tap(); await pg.locator('[data-h="100"]').tap();
  const ph = await pg.locator('[role=gridcell]').evaluateAll((els) => els.filter((e) => parseFloat(e.querySelector('.fill').style.width) > 0).map((e) => +e.dataset.h).join());
  rec('touch tap paints only the tapped cells', ph === '17,100', ph);
  const sz = await pg.locator('[data-h="17"]').boundingBox(); console.log(`INFO  phone cell ${sz.width.toFixed(1)}x${sz.height.toFixed(1)}`);
});
