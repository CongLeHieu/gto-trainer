// R-8 check: which hand is the first after a settings change in a running custom push/fold drill. node qa/scripts/uneven-b93b.cjs [url]
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(), url = process.argv[2] ?? 'http://localhost:4173';
  await p.goto(url); await p.getByRole('button', { name: /Luyện tập/ }).first().click(); await p.getByText(/push\/fold/i).first().click(); await p.waitForTimeout(1000);
  const lv = p.locator('.drill select').filter({ has: p.locator('option', { hasText: 'Tự chọn' }) }).first();
  await lv.selectOption({ label: (await lv.locator('option').allInnerTexts()).find((x) => /Tự chọn/.test(x)) });
  await p.getByRole('button', { name: /Bắt đầu/ }).first().click();
  const look = async (l) => console.log(l, (await p.locator('.dr-spot').allInnerTexts()).join('##').replace(/\n+/g, ' ').slice(0, 60), '|', (await p.locator('.dr-spot .hand').allInnerTexts()).join('/').replace(/\n/g, ''), '| enabled', await p.locator('.dr-actions button:enabled').count(), '| done', (await p.locator('.dr-session').allInnerTexts()).join('').replace(/\n+/g, ' ').slice(0, 60));
  await p.locator('.dr-actions button:enabled').first().waitFor({ timeout: 60000 }); await look('1 ask');
  await p.getByRole('button', { name: /Thiết lập giải/ }).first().click(); const d = p.getByRole('dialog');
  await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').first().selectOption('pko'); await d.locator('label.field', { hasText: 'Giai đoạn' }).locator('select').first().selectOption('bubble');
  await d.getByRole('button', { name: /^(Lưu|Áp dụng|Xong)/ }).first().click(); await p.waitForTimeout(400); await look('1 after change');
  for (let i = 2; i < 5; i++) {
    await p.locator('.dr-actions button:enabled').first().click(); await p.waitForTimeout(300); await look('  answered');
    await p.getByRole('button', { name: /^Tiếp/ }).click();
    for (const ms of [100, 900, 2000]) { await p.waitForTimeout(ms); await look(`${i} +${ms}`); }
    await p.locator('.dr-actions button:enabled').first().waitFor({ timeout: 60000 });
  }
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
