// Trainer keys with focus in the mini grid: Space / Enter = next hand, S / F / C ignored after the answer. All three trainers.
const { run, act, gridKeys } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  const page = await open();
  await page.waitForSelector('nav button');
  const count = async () => +((await page.locator('.dr-session').first().textContent()).match(/Quyết định: (\d+)/) || [])[1];
  const nextShown = () => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('.pfd-busy'), null, { timeout: 30000 }).then(() => true, () => false);
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.waitForSelector('.dr-spot');
  let n = 0;
  for (const [how, key] of [['focus', 'Space'], ['focus', 'Enter'], ['click', 'Space'], ['click', 'Enter'], ['arrows', 'Space'], ['arrows', 'Enter']]) {
    await page.keyboard.press('KeyF'); await page.waitForSelector('.dr-feedback'); n++;
    const g = page.locator('.dr-grid [role=grid]'); await g.waitFor();
    if (n === 1) await gridKeys(page, g, 'drill mini grid', rec);
    const c = g.locator('[data-h="40"]');
    if (how === 'click') await c.click(); else await c.focus();
    if (how === 'arrows') { await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); }
    const inGrid = (await act(page)).grid;
    const y0 = await page.evaluate(() => scrollY);
    for (const k of ['KeyS', 'KeyF', 'KeyC']) await page.keyboard.press(k);
    const same = (await page.locator('.dr-feedback').count()) === 1 && (await count()) === n;
    await page.keyboard.press(key);
    const ok = await nextShown();
    await page.waitForTimeout(150);
    const c2 = await count();
    rec(`drill: ${how} cell then ${key} -> next hand, S/F/C ignored, one step`, inGrid && same && ok && c2 === n && (await page.locator('.dr-feedback').count()) === 0, JSON.stringify({ inGrid, same, ok, c2, n, y0, y1: await page.evaluate(() => scrollY) }));
  }
  const f = await act(page); console.log('INFO  focus after next: ' + JSON.stringify(f));
  // a modifier / held key on a cell
  await page.keyboard.press('KeyF'); n++; await page.waitForSelector('.dr-grid [role=grid]');
  await page.locator('.dr-grid [data-h="3"]').focus(); await page.keyboard.press('Control+End');
  rec('drill: Ctrl+End in the mini grid moves the cell only', (await act(page)).h === 168 && (await page.locator('.dr-feedback').count()) === 1);
  await page.keyboard.press('Space'); await nextShown();

  // ---- Preflop drill
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.locator('.pfd-act').first().waitFor({ timeout: 30000 });
  for (const key of ['Space', 'Enter']) {
    await page.keyboard.press('KeyF'); await page.locator('.dr-feedback').waitFor();
    await page.waitForTimeout(400);
    const grids = await page.locator('.dr-spot [role=grid], .dr-feedback [role=grid]').count();
    if (grids) await page.locator('.drill [role=grid] [data-h="40"]').first().click();
    else console.log('INFO  preflop drill feedback has no grid; focus: ' + JSON.stringify(await act(page)));
    await page.keyboard.press('KeyF'); await page.keyboard.press(key);
    rec(`pf drill: ${key} -> next hand`, await nextShown(), `grids ${grids}`);
  }
  // ---- Chơi cả giải
  await page.getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
  await page.locator('.tr-run-config select').first().selectOption('finalTable');
  await page.getByLabel('Luôn chipEV (nhanh)').check();
  await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  const ready = () => page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((b) => b.textContent.startsWith('Ván tiếp') && !b.disabled), null, { timeout: 30000 });
  const title = () => page.locator('.dr-spot').getAttribute('aria-label');
  let done = 0;
  for (let i = 0; i < 16 && done < 2; i++) {
    await ready();
    if (await page.locator('.tr-finish').count()) break;
    if (await page.locator('.dr-actions button:not([disabled])').count()) {
      await page.keyboard.press('KeyF'); await page.locator('.dr-feedback').waitFor();
      if (await page.locator('.tr-finish').count()) break;
      const grids = await page.locator('.drill [role=grid], .dr-spot [role=grid]').count();
      if (grids) await page.locator('.dr-spot [role=grid] [data-h="40"]').first().click();
      const t0 = await title(); await page.keyboard.press('KeyF'); await page.keyboard.press('KeyS');
      const t1 = await title(); await page.keyboard.press(done ? 'Enter' : 'Space');
      const moved = await page.waitForFunction((t) => document.querySelector('.tr-finish') || document.querySelector('.dr-spot')?.getAttribute('aria-label') !== t, t0, { timeout: 15000 }).then(() => true, () => false);
      rec(`run: ${done ? 'Enter' : 'Space'} after answer -> next hand, F/S ignored`, t0 === t1 && moved, `${t0} -> ${await title().catch(() => 'finish')}; grids ${grids}`);
      done++;
    } else await page.getByRole('button', { name: /Ván tiếp/ }).click();
  }
});
