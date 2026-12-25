// No page overflow at 360 / 390 / 1100 / 1280 on every tab and grid view; grids inside their panel; beginner popover.
const { run, tab } = require('./ux2-lib.cjs');
const shots = process.env.UX2_SHOTS;
run(async ({ open, rec }) => {
  for (const w of [360, 390, 1100, 1280]) {
    const phone = w < 500;
    const page = await open({ viewport: { width: w, height: phone ? 800 : 900 }, isMobile: phone, hasTouch: phone });
    const bad = [];
    const check = async (name) => {
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const out = [...document.querySelectorAll('[role=grid], .grid-legend, .grid-side, .panel, .drawer')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && !e.closest('.scroll-x') && (b.right > vw + 1 || b.left < -1); }).map((e) => e.className);
        const clipped = [...document.querySelectorAll('[role=gridcell]')].filter((c) => c.scrollWidth > c.clientWidth + 1).length;
        return { sw: document.documentElement.scrollWidth, iw: innerWidth, vw, out, clipped };
      });
      if (r.sw > w || r.iw > w || r.out.length || r.clipped) bad.push(`${name}: ${JSON.stringify(r)}`);
      if (shots) await page.screenshot({ path: `${shots}/${w}-${name}.png`, fullPage: true });
    };
    await check('trainer');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click(); await page.waitForSelector('.dr-actions button:not([disabled])', { timeout: 60000 });
    await page.keyboard.press('f'); await page.locator('.dr-grid [role=grid]').waitFor(); await check('drill');
    await tab(page, 'Study'); await page.locator('.st-grid').first().waitFor({ timeout: 60000 }); await check('study');
    await page.getByRole('button', { name: /So sánh chipEV/ }).click(); await page.locator('.st-diff').waitFor({ timeout: 60000 }); await check('study-icm');
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click(); await page.locator('.pf-grid').waitFor(); await check('preflop');
    await tab(page, 'Ranges'); await check('ranges'); await tab(page, 'Equity'); await check('equity');
    await tab(page, 'Push/Fold'); await page.getByRole('button', { name: 'Giải', exact: true }).click(); await page.locator('.pf-results [role=grid]').first().waitFor({ timeout: 60000 }); await check('pf-multi');
    await page.getByRole('group', { name: 'Chế độ solver' }).locator('button', { hasText: /Nash/ }).click(); await page.locator('.nc-grid').waitFor(); await check('nash');
    await tab(page, 'ICM'); await check('icm'); await tab(page, 'Hands'); await check('hands');
    await page.locator('button.settings-btn').click(); await page.getByRole('dialog', { name: 'Thiết lập giải đấu' }).getByRole('button', { name: 'Lưu' }).waitFor(); await check('settings');
    rec(`layout ${w}: 12 views`, !bad.length, bad.join('\n      '));
    await page.context().close();
  }
});
