// Realism 13: push/fold table at even stacks and with stacks per seat: wait, and what it says. node rc13-table.cjs 10 7:icm seats:pko seats:ft (in the browser of table.cjs; settings from /tmp/rc13-settings.json)
(async () => { const { page, errs } = await require('./rc13-lib.cjs')(); const set = JSON.parse(require('fs').readFileSync('/tmp/rc13-settings.json', 'utf8'));
  const phone = process.env.PHONE; if (phone) await page.setViewportSize({ width: 390, height: 844 });
  for (const s of process.argv.slice(2)) { const [bb, model] = s.split(':'); errs.length = 0;
    await page.evaluate((v) => { if (v) localStorage.setItem('gto.tournamentSettings:anon', typeof v === 'string' ? v : JSON.stringify(v)); else localStorage.removeItem('gto.tournamentSettings:anon'); localStorage.setItem('gto.beginner', '{"on":false,"seen":[],"chosen":true}'); }, bb === 'seats' ? set[model] : null);
    await page.goto('about:blank'); await page.goto('http://localhost:4173/'); await page.getByRole('button', { name: 'Tra cứu', exact: true }).first().click(); await page.getByRole('button', { name: 'Bảng push/fold', exact: true }).first().click(); await page.waitForTimeout(1200);
    await page.locator('main details').evaluateAll((e) => e.forEach((d) => { d.open = true; }));
    if (bb !== 'seats') await page.locator('main input[type=range]').first().evaluate((e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, bb);
    else await page.getByText(/Stack từng ghế/).first().click();
    if (model) { const o = page.locator('main select').filter({ has: page.locator('option', { hasText: 'ICM' }) }).first(); if (await o.count()) await o.selectOption('icm'); else await page.getByText(/^ICM/).first().click(); }
    const b = page.locator('main label', { hasText: /[Bb]ounty/ }); if (await b.count()) console.log('bounty:', (await b.allInnerTexts()).join('|').slice(0, 200));
    if (model === 'pko' && await b.count()) await b.first().locator('input').setChecked(true).catch(() => {});
    const t = Date.now(); await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.waitForFunction(() => (document.querySelector('.pf-results') && !/Thiết lập đã thay đổi|Đang giải/.test(document.querySelector('main').innerText)) || /Đã xảy ra lỗi/.test(document.body.innerText), null, { timeout: 50000 }).catch(() => console.log('TIMEOUT')); const ms = Date.now() - t; await page.waitForTimeout(400);
    const body = await page.locator('body').innerText(); const sum = await page.locator('.pf-results').innerText().catch(() => '');
    console.log(`\n== ${s} ${ms}ms`, /Đã xảy ra lỗi/.test(body) ? 'CRASH ' + body.slice(0, 200) : (await page.locator('.pf-results, .pf-results ~ *').allInnerTexts()).join(' ## ').replace(/\n[2-9TJQKA]{2}[so]?(?=\n)/g, '').replace(/(^|\s)([2-9TJQKA]{2}[so]?\s+){8,}/g, ' ').replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' ').slice(0, 1500), 'overflow', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), errs.map((e) => e.slice(0, 300)));
    if (phone) { await page.locator('.pf-results').scrollIntoViewIfNeeded(); await page.screenshot({ path: '/tmp/rc13-table-phone.png' }); }
  } process.exit(0); })().catch((e) => { console.error(e.message.slice(0, 400)); process.exit(1); });
