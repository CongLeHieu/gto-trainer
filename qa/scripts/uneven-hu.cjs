// "Stack lệch", PKO with N players left: bounty numbers and notes. node qa/scripts/uneven-hu.cjs [url] <left> <icm|chipEV> [phone]; and the Study / push-fold views with seat stacks (mode: views).
const { chromium, devices } = require('playwright');
const [url = 'http://localhost:4173', left = '2', model = 'icm', view] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext(view === 'phone' ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } })).newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); await p.goto(url);
  await p.getByRole('button', { name: /Thiết lập giải/ }).first().click(); const d = p.getByRole('dialog');
  await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').first().selectOption('pko');
  await d.locator('label.field', { hasText: 'Giai đoạn' }).locator('select').first().selectOption('finalTable');
  if (left !== '8') { const f = d.locator('label.field', { hasText: /còn lại/ }).locator('input').first(); await f.fill(left); await f.blur(); }
  if (model === 'views') { if (+left < 8) await d.locator('label.field', { hasText: /Số người.*bàn|Người.*bàn|bàn/i }).locator('select').first().selectOption(left).catch((e) => console.log('no table select')); const f = d.getByPlaceholder('vd: 25, 40, 12.5, 60'); await f.fill('16, 11, 20, 14, 9, 12, 25, 8'.split(', ').slice(0, +left).join(', ')); await f.blur(); }
  await d.getByRole('button', { name: /^(Lưu|Áp dụng|Xong)/ }).first().click();
  if (model === 'views') {
    await p.getByRole('button', { name: /Tra cứu/ }).first().click(); await p.waitForTimeout(800);
    const say = async (l) => console.log(l, '\n  ', (await p.locator('main').innerText()).split('\n').filter((x) => /bounty|PKO|Shove \d|Call \d/i.test(x)).slice(1, 22).join('\n   ').slice(0, 3000));
    const seat = async () => { const x = p.locator('main input[type=radio]:visible').and(p.getByLabel(/từng ghế/i)).first(), q = p.locator('main select:visible').filter({ has: p.locator('option', { hasText: /từng ghế/i }) }).first(); if (await x.count()) console.log('radio enabled', await x.isEnabled(), await x.check({ timeout: 2000 }).catch(() => 'no')); else if (await q.count()) await q.selectOption({ label: (await q.locator('option').allInnerTexts()).find((t) => /từng ghế/i.test(t)) }); const k = p.getByLabel(/Tính bounty/).first(); if (await k.count() && await k.isEnabled()) await k.check(); };
    await seat(); const c = p.getByLabel(/So sánh có ↔ không bounty/).first(); if (await c.count() && await c.isEnabled()) await c.check();
    const g = p.getByRole('button', { name: /^Giải/ }).first(); if (await g.count() && await g.isEnabled()) await g.click(); await p.waitForTimeout(9000); await say('STUDY'); await p.screenshot({ path: `/tmp/r8/study-${left}.png`, fullPage: true });
    await p.getByRole('button', { name: /Bảng push\/fold|^Push\/fold/i }).or(p.getByRole('tab', { name: /push\/fold/i })).first().click(); await p.waitForTimeout(700);
    await seat(); const h = p.getByRole('button', { name: /^Giải$/ }).first(); if (await h.count() && await h.isEnabled()) await h.click(); await p.waitForTimeout(7000); await say('PUSHFOLD'); await p.screenshot({ path: `/tmp/r8/pf-${left}.png` });
  } else {
    await p.getByRole('button', { name: /Luyện tập/ }).first().click(); await p.getByText(/Preflop 15/).first().click();
    if (model === 'icm') { await p.locator('.dr-config summary').first().click(); await p.getByText(/ICM theo giai đoạn/).click(); }
    await p.getByRole('button', { name: /Luyện stack lệch/ }).click();
    for (let i = 0; i < 4; i++) {
      await p.locator('.dr-actions .pfd-act:enabled').first().waitFor({ timeout: 60000 });
      console.log(i + 1, (await p.locator('.dr-spot').innerText()).replace(/\n+/g, ' · ').slice(0, 1300));
      await p.locator('.dr-actions .pfd-act:enabled').first().click(); await p.getByRole('button', { name: /^Tiếp/ }).click();
    }
  }
  console.log('errors', errors); await b.close();
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
