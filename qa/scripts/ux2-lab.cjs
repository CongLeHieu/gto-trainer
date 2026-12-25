// Postflop lab grid: keyboard, Enter / Space toggles the detail, click.
const { run, gridKeys, BASE } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  for (const w of [1280, 360]) {
    const page = await open({ viewport: { width: w, height: 900 } }, new URL('?lab=postflop', BASE).href);
    await page.getByRole('button', { name: 'Mẫu river' }).click(); await page.getByRole('button', { name: 'Giải', exact: true }).click();
    const g = page.locator('.pfl-grid'); await g.waitFor({ timeout: 40000 });
    await gridKeys(page, g, `postflop lab ${w}`, rec);
    const d = async () => (await page.locator('.pfl-detail').textContent()).trim();
    await g.locator('[data-h="14"]').focus(); await page.keyboard.press('Enter'); const a = await d(); await page.keyboard.press('Space'); const b = await d(); await g.locator('[data-h="28"]').click(); const c = await d();
    rec(`lab ${w}: Enter selects, Space clears, click selects`, /^KK/.test(a) && /^Bấm/.test(b) && /^QQ/.test(c), [a, b, c].map((x) => x.slice(0, 20)).join(' | '));
    rec(`lab ${w}: no overflow`, (await page.evaluate(() => document.documentElement.scrollWidth)) <= w);
  }
});
