// Satellite / players left in "Stack lệch", and a settings change in a running push/fold drill (B-93). node qa/scripts/uneven-settings.cjs [url] <satellite|pushfold|notes>
const { chromium, devices } = require('playwright');
const [url = 'http://localhost:4173', mode = 'satellite'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext(mode === 'notes' ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } })).newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  const set = async (pairs) => {
    await p.getByRole('button', { name: /Thiết lập giải/ }).first().click();
    const d = p.getByRole('dialog');
    for (const [l, v] of pairs) await d.locator('label.field', { hasText: l }).locator('select').first().selectOption(v);
    await d.getByRole('button', { name: /^(Lưu|Áp dụng|Xong)/ }).first().click();
  };
  const go = async (x) => { await p.getByRole('button', { name: /Luyện tập/ }).first().click(); await p.getByText(x).first().click(); };
  if (mode === 'pushfold') {
    await go(/Push\/fold|push\/fold/); await p.waitForTimeout(1500);
    await p.getByRole('button', { name: /Bắt đầu/ }).first().click();
    for (let i = 0; i < 5; i++) {
      await p.locator('.dr-actions button:enabled').first().waitFor({ timeout: 60000 });
      const a = (await p.locator('.dr-spot').first().innerText()).replace(/\n+/g, ' ').slice(0, 420); console.log(i + 1, a);
      if (i === 1) { await set([['Loại giải', 'pko']]); await p.waitForTimeout(500); console.log('  same hand:', a === (await p.locator('.dr-spot').first().innerText()).replace(/\n+/g, ' ').slice(0, 420), '| notice:', await p.getByText(/từ ván sau theo thiết lập mới/).count()); }
      await p.locator('.dr-actions button:enabled').first().click(); await p.waitForTimeout(400);
      await p.getByRole('button', { name: /^Tiếp/ }).click();
      await p.waitForTimeout(600);
    }
    console.log('session', (await p.locator('.dr-session').first().innerText()).replace(/\n+/g, ' ').slice(0, 200));
  } else {
    await go(/Preflop 15/); await p.getByRole('button', { name: /Luyện stack lệch/ }).waitFor();
    if (mode === 'satellite') { await set([['Loại giải', 'satellite'], ['Giai đoạn', 'bubble']]); await p.locator('.dr-config summary').first().click(); await p.getByText(/ICM theo giai đoạn/).click(); } else await set([['Loại giải', 'pko']]);
    const t0 = Date.now(); await p.getByRole('button', { name: /Luyện stack lệch/ }).click();
    for (let i = 0; i < (mode === 'satellite' ? 3 : 8); i++) {
      const t = Date.now();
      await Promise.race([p.locator('.dr-actions .pfd-act:enabled').first().waitFor({ timeout: 75000 }), p.locator('.warn[role=alert]').waitFor({ timeout: 75000 })]).catch(() => console.log('nothing after 75s'));
      console.log(((Date.now() - t) / 1000).toFixed(1) + 's', await p.locator('.warn[role=alert]').allInnerTexts(), (await p.locator('.dr-spot').allInnerTexts()).join('').replace(/\n+/g, ' · ').slice(0, 1500));
      await p.screenshot({ path: `/tmp/r8/${mode}-${i}.png` });
      if (!(await p.locator('.dr-actions .pfd-act:enabled').count())) break;
      await p.locator('.dr-actions .pfd-act:enabled').last().click(); await p.getByRole('button', { name: /^Tiếp/ }).click();
    }
  }
  console.log('errors', errors); await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
