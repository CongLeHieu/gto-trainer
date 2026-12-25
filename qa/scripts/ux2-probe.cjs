// Probes: borderline click right after a keyboard-focused cell (layout shift between mousedown and click); clipped Nash cells per width.
const { run, tab } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  for (const w of [1280, 1100, 390]) for (const pre of ['none', 'focus', 'click', 'click+arrow']) {
    const page = await open({ viewport: { width: w, height: 900 } });
    await tab(page, 'Study'); await page.locator('.st-grid').first().waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.querySelector('.study-spot [role=status]'));
    const c = page.locator('.st-grid [data-h="0"]').first();
    if (pre === 'focus') { await c.focus(); await page.keyboard.press('ArrowRight'); }
    if (pre.startsWith('click')) { await c.click(); if (pre !== 'click') await page.keyboard.press('ArrowRight'); }
    const link = page.locator('.st-borderline button.link').nth(1);
    const name = (await link.textContent()).trim();
    await link.scrollIntoViewIfNeeded();
    // The pointer comes from the right edge: it does not cross the grid (crossing it clears the detail before the press).
    await page.mouse.move(w - 2, 300);
    await page.waitForTimeout(100); const y0 = (await link.boundingBox()).y; const b2 = await link.boundingBox();
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2); await page.mouse.down(); await page.waitForTimeout(80);
    const y1 = (await link.boundingBox()).y; await page.mouse.up(); await page.mouse.move(2, 2);
    const hl = await page.locator('.st-grid .cell.hl .st-hand').allTextContents();
    rec(`borderline click @${w}, before: ${pre}`, hl[0] === name, `wanted ${name}, outlined ${hl[0] ?? 'none'}, link y at mousedown ${y0.toFixed(0)} -> before mouseup ${y1.toFixed(0)}, stop ${await page.locator('.st-grid [tabindex="0"] .st-hand').first().textContent()}`);
    await page.context().close();
  }
  for (const w of [320, 360, 375, 390, 414]) {
    const page = await open({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true });
    await tab(page, 'Push/Fold'); await page.getByRole('group', { name: 'Chế độ solver' }).locator('button', { hasText: /Nash/ }).click(); await page.locator('.nc-grid').waitFor();
    const x = await page.locator('.nc-grid [role=gridcell]').evaluateAll((cs) => cs.filter((c) => c.scrollWidth > c.clientWidth).map((c) => `${c.textContent} ${c.scrollWidth}/${c.clientWidth}`));
    console.log(`INFO  nash ${w}: clipped ${x.join(', ') || 'none'}; sw ${await page.evaluate(() => document.documentElement.scrollWidth)}`);
    if (w === 390) await page.locator('.nc-grid').screenshot({ path: '/tmp/ux2shots/nash390grid.png' });
    await page.context().close();
  }
});
