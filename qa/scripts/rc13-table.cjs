// Realism 13: push/fold table ("Bảng push/fold" > Nhiều người) at each even stack: solved or crashed, and what it says. node rc13-table.cjs 10 8 7 5 4 3 2
(async () => { const { page, errs } = await require('./rc13-lib.cjs')(); page.on('pageerror', (e) => console.log('STACK', e.stack.slice(0, 500)));
  for (const s of process.argv.slice(2)) { const [bb, model] = s.split(':'); errs.length = 0; await page.goto('about:blank'); await page.goto('http://localhost:4173/'); await page.getByRole('button', { name: 'Tra cứu', exact: true }).first().click(); await page.getByRole('button', { name: 'Bảng push/fold', exact: true }).first().click(); await page.waitForTimeout(1000);
    await page.locator('main input[type=range]').first().evaluate((e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, bb);
    if (model) await page.locator('main select').last().selectOption(model);
    const said = await page.locator('main label', { hasText: 'Stack mỗi người' }).innerText().catch(() => '?');
    await page.getByRole('button', { name: 'Giải', exact: true }).click(); await page.waitForFunction(() => document.querySelector('.pf-results .pf-summary') || /Đã xảy ra lỗi/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(500); const t = (await page.locator('main').innerText().catch(() => page.locator('body').innerText())).replace(/\n{2,}/g, '\n');
    const sum = await page.locator('.pf-results').innerText().catch(() => ''); console.log(`\n== ${s} [${said.replace(/\s+/g, ' ')}]`, /Đã xảy ra lỗi/.test(t) ? t.slice(0, 300) : sum.replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' ').slice(0, 900), errs.map((e) => e.slice(0, 300)));
  } process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
