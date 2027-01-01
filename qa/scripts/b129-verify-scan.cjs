// Plays "Stack lệch" in a PKO on the real screen and prints one line per hand: node qa/scripts/b129-verify-scan.cjs <url> <hands> <mid|bubble> <chipev|icm> <out.json>
const { chromium } = require('playwright'), fs = require('fs');
const [url, N, stage, model, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(), errors = [], rows = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto(url);
  await p.getByRole('button', { name: /Thiết lập giải|GGPoker/ }).first().click();
  const d = p.getByRole('dialog');
  await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').selectOption('pko');
  await d.getByLabel('Giai đoạn').first().selectOption({ label: stage === 'mid' ? 'Giữa giải (mid)' : 'Gần bubble' });
  await d.getByRole('button', { name: /^Lưu/ }).click();
  await p.getByRole('button', { name: /Luyện tập/ }).first().click();
  await p.getByText(/Preflop 15/).first().click();
  if (model === 'icm') { await p.locator('.dr-config summary').first().click(); await p.getByText(/ICM theo giai đoạn/).click(); }
  await p.getByRole('button', { name: /Luyện stack lệch/ }).click();
  const acts = p.locator('.dr-actions .pfd-act:enabled');
  for (let i = 0; i < +N; i++) {
    await acts.first().waitFor({ timeout: 90000 });
    const o = { sum: await p.locator('.dr-summary').first().innerText(), seats: (await p.locator('.dr-seat').allInnerTexts()).map((x) => x.replace(/\n/g, ' ')).join(' | '), prompt: await p.locator('.dr-prompt').innerText(), price: await p.locator('.dr-price').innerText(), acts: await acts.allInnerTexts() };
    const main = await p.locator('main').innerText(); o.notes = main.slice(main.indexOf(o.acts.at(-1)) + o.acts.at(-1).length, main.indexOf('Số ở mỗi ghế')).trim().split(/\n+/);
    await p.waitForTimeout(400);
    const k = i % o.acts.length; o.chose = o.acts[k]; await acts.nth(k).click();
    o.fb = (await p.locator('.dr-feedback').innerText()).replace(/\n+/g, ' · '); rows.push(o);
    await p.getByRole('button', { name: /^Tiếp/ }).click();
  }
  fs.writeFileSync(out, JSON.stringify(rows)); console.log(stage, model, rows.length, 'errors', errors); await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
