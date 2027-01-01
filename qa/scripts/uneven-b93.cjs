// B-93: a settings change in a running push/fold drill, by level. node qa/scripts/uneven-b93.cjs [url] <level value: 1-4 or ''> <Loại giải> <Giai đoạn>
const { chromium } = require('playwright');
const [url = 'http://localhost:4173', level = '', event = 'pko', stage = 'bubble'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto(url); await p.getByRole('button', { name: /Luyện tập/ }).first().click(); await p.getByText(/push\/fold/i).first().click(); await p.waitForTimeout(1000);
  const lv = p.locator('.drill select').filter({ has: p.locator('option', { hasText: 'Tự chọn' }) }).first();
  await lv.selectOption(level === '' ? { label: (await lv.locator('option').allInnerTexts()).find((x) => /Tự chọn/.test(x)) } : { index: (await lv.locator('option').allInnerTexts()).findIndex((x) => x.includes('Cấp ' + level)) });
  await p.getByRole('button', { name: /Bắt đầu/ }).first().click();
  for (let i = 0; i < 4; i++) {
    await p.locator('.dr-actions button:enabled').first().waitFor({ timeout: 60000 });
    console.log(i + 1, (await p.locator('.dr-spot').first().innerText()).replace(/\n+/g, ' ').slice(0, 330));
    if (i === 1) {
      await p.getByRole('button', { name: /Thiết lập giải/ }).first().click(); const d = p.getByRole('dialog');
      await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').first().selectOption(event); await d.locator('label.field', { hasText: 'Giai đoạn' }).locator('select').first().selectOption(stage);
      await d.getByRole('button', { name: /^(Lưu|Áp dụng|Xong)/ }).first().click(); await p.waitForTimeout(400);
      console.log('  -> ', event, stage, '| notice', await p.getByText(/từ ván sau theo thiết lập mới/).count());
    }
    await p.locator('.dr-actions button:enabled').first().click(); await p.getByRole('button', { name: /^Tiếp/ }).click(); await p.waitForTimeout(600);
  }
  console.log('other notices:', (await p.locator('.drill .warn, .drill .dr-custom').allInnerTexts()).join(' | ').slice(0, 500)); await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
