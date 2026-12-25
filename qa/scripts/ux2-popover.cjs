// Beginner mode: term popover on Study / Trainer (open, Esc, Đóng, outside, keys do not reach the drill), glossary link.
const { run, tab, act } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  for (const w of [1280, 360]) {
    const page = await open({ viewport: { width: w, height: 800 }, isMobile: w < 500, hasTouch: w < 500 });
    await page.locator('.hdr-help').click();
    const gl = page.locator('dialog.gl'); await gl.waitFor();
    if (!(await gl.locator('input[type=checkbox]').isChecked())) await gl.locator('input[type=checkbox]').check();
    await gl.getByRole('button', { name: 'Đóng' }).click();
    const pop = page.locator('#term-pop');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click(); await page.waitForSelector('.dr-actions button:not([disabled])', { timeout: 60000 });
    await page.keyboard.press('f'); await page.locator('.dr-feedback').waitFor(); await page.locator('.dr-grid [role=grid]').waitFor();
    const terms = page.locator('main button.term'); const n = await terms.count(); const labels = await terms.allTextContents();
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = terms.nth(i); if (!(await t.isVisible())) continue;
      await t.scrollIntoViewIfNeeded(); await page.waitForTimeout(60); await t.click(); await pop.locator('#term-pop-t').waitFor({ timeout: 5000 });
      const b = await pop.boundingBox(); if (b.x < 0 || b.x + b.width > w || b.y < 0 || b.y + b.height > 800) out.push(labels[i]);
      for (const k of ['Space', 'KeyF', 'KeyS']) await page.keyboard.press(k);
      if (!(await page.locator('.dr-feedback').count()) || !(await pop.count())) out.push(labels[i] + ' key leaked');
      await page.keyboard.press('Escape');
      if (await pop.count()) out.push(labels[i] + ' Esc'); if (!(await t.evaluate((e) => e === document.activeElement))) out.push(labels[i] + ' focus');
    }
    rec(`popover ${w}: ${n} terms after an answer (in view, Esc returns focus, keys stay inside)`, n > 0 && !out.length, `${labels.join(', ')} ${out.join('; ')}`);
    // Grade term text
    await page.locator('.hdr-help').click(); await gl.waitFor(); await gl.locator('input[type=search]').fill('Sai nặng');
    rec(`glossary ${w}: "Sai nặng" finds the grades entry`, /Chuẩn \/ Ổn/.test(await gl.textContent()));
    await gl.getByRole('button', { name: 'Đóng' }).click();
    await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('Space');
    rec(`drill ${w}: Space goes on after the popovers`, await page.waitForFunction(() => !document.querySelector('.dr-feedback'), null, { timeout: 20000 }).then(() => true, () => false));
    await tab(page, 'Study'); await page.locator('.st-grid').first().waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.querySelector('.study-spot [role=status]'));
    const t = page.locator('main button.term').first(); await t.scrollIntoViewIfNeeded(); await page.waitForTimeout(100); await t.click(); await pop.locator('#term-pop-t').waitFor();
    // Arrow keys in a grid after clicking a cell: closes the popover, grid still moves
    await page.locator('.st-grid [data-h="20"]').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(60); await page.locator('.st-grid [data-h="20"]').first().click();
    await page.keyboard.press('ArrowRight');
    rec(`popover ${w}: clicking a grid cell closes it and arrows move`, (await pop.count()) === 0 && (await act(page)).h === 21);
    await page.context().close();
  }
});
