// Realism 13: plays push/fold drill hands and prints every screen. In the browser of table.cjs.
// node qa/scripts/rc13-drill.cjs <stage label> <seats> <model label> <lo> <hi> <stacks: Stack thực tế|...> <open 0/1> <call 0/1> <pko 0/1> <hands>
(async () => {
  const [stage, seats, model, lo, hi, kind, open, call, pko, count] = process.argv.slice(2);
  const { page, errs } = await require('./rc13-lib.cjs')();
  await page.goto('http://localhost:4173/'); await page.getByRole('button', { name: 'Luyện tập', exact: true }).first().click(); await page.waitForTimeout(1500);
  const lv = page.locator('select').filter({ has: page.locator('option', { hasText: 'Tự chọn (theo cấu hình)' }) }).first();
  if (await lv.count()) await lv.selectOption({ label: 'Tự chọn (theo cấu hình)' }); else await page.getByText('Tự chọn (theo cấu hình)').first().click();
  const c = page.locator('.dr-config'); await c.evaluate((d) => { d.open = true; });
  await page.waitForTimeout(500);
  const sel = c.locator('select'), num = c.locator('input[type=number]');
  await sel.nth(0).selectOption({ label: stage }); await sel.nth(1).selectOption({ label: seats }); await sel.nth(2).selectOption({ label: model });
  await num.nth(0).fill(lo); await num.nth(1).fill(hi); await num.nth(1).blur();
  const radio = c.locator('label', { hasText: kind }).locator('input'); await radio.check();
  for (const [t, v] of [['Open shove', open], ['Gặp shove', call], ['PKO', pko]]) await c.locator('label', { hasText: t }).first().locator('input').setChecked(v === '1').catch((e) => console.log('CHECK', t, e.message.split('\n')[0]));
  const start = page.getByRole('button', { name: /^(Bắt đầu drill|Áp dụng|Chia lại)/ }); let t0 = Date.now();
  if (await start.count()) await start.first().click(); else await page.getByRole('button', { name: /Tiếp/ }).first().click();
  for (let k = 0; k < +count; k++) {
    await page.waitForSelector('.dr-spot:not([aria-busy=true]) .dr-actions button:not([disabled])', { timeout: 120000 });
    await page.waitForFunction(() => !document.querySelector('.dr-feedback'));
    const wait = Date.now() - t0;
    const txt = (s) => s.replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' ');
    console.log(`\n#${k + 1} wait ${wait}ms\n${txt(await page.locator('.dr-spot').innerText())}`);
    await page.waitForTimeout(700);
    const bs = page.locator('.dr-actions button:not([disabled])').filter({ hasNotText: 'Bỏ qua' }), n = await bs.count();
    await bs.nth(k % n).click(); await page.waitForSelector('.dr-feedback');
    await page.waitForTimeout(300);
    console.log('  =>', txt(await page.locator('.dr-feedback').innerText()));
    if (await page.locator('.dr-grid').count()) console.log('  grid:', txt(await page.locator('.dr-grid > p, .dr-grid > h3').allInnerTexts().then((x) => x.join(' / '))));
    await page.waitForTimeout(1200);
    t0 = Date.now(); if (k < +count - 1) await page.getByRole('button', { name: /^Tiếp|Tay tiếp|Ván tiếp/ }).first().click();
  }
  console.log('ERRORS', errs); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
