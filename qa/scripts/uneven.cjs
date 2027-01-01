// Exercise "Stack lệch" and a settings change in a running drill (B-48b, B-93): node qa/scripts/uneven.cjs [url] [hands] [desktop|phone] [freezeout|pko] [icm]
const { chromium, devices } = require('playwright');
const [url = 'http://localhost:4173', hands = '6', view = 'desktop', event = 'freezeout', model] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(view === 'phone' ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto(url);
  const setEvent = async (v) => {
    await p.getByRole('button', { name: /Thiết lập giải/ }).first().click();
    const d = p.getByRole('dialog');
    await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').selectOption(v);
    await d.getByRole('button', { name: /^(Lưu|Áp dụng|Xong)/ }).first().click();
  };
  await p.getByRole('button', { name: /Luyện tập/ }).first().click();
  await p.getByText(/Preflop 15/).first().click();
  const go = p.getByRole('button', { name: /Luyện stack lệch/ });
  await go.waitFor();
  if (event !== 'freezeout') await setEvent(event);
  if (model === 'icm') { await p.locator('.dr-config summary').first().click(); await p.getByText(/ICM theo giai đoạn/).click(); }
  await go.click();
  const acts = p.locator('.dr-actions .pfd-act:enabled');
  for (let i = 0, t0 = Date.now(); i < +hands; i++, t0 = Date.now()) {
    await acts.first().waitFor({ timeout: 90000 });
    console.log(`\n${i + 1}. (${((Date.now() - t0) / 1000).toFixed(1)}s) ${await p.locator('.dr-summary').first().innerText()}`);
    console.log('  ', (await p.locator('.dr-seat').allInnerTexts()).map((x) => x.replace(/\n/g, ' ')).join(' | '));
    console.log('  ', await p.locator('.dr-prompt').innerText(), '|', await p.locator('.dr-price').innerText(), '|', (await acts.allInnerTexts()).join(' / '));
    if (!i) await p.screenshot({ path: `/tmp/uneven-${view}-${event}-ask.png` });
    await p.waitForTimeout(3000); // he thinks: the next one is prepared meanwhile
    await acts.nth(i % (await acts.count())).click();
    console.log('  ', (await p.locator('.dr-feedback').innerText()).replace(/\n+/g, ' · ').slice(0, 700));
    if (!i) await p.screenshot({ path: `/tmp/uneven-${view}-${event}-answer.png`, fullPage: view === 'phone' });
    if (i === 1 && event === 'freezeout') { await setEvent('pko'); console.log('  changed to PKO:', await p.getByText(/từ ván sau theo thiết lập mới/).count(), 'notice; session rows', await p.locator('.pfd-session tbody tr').count()); }
    await p.getByRole('button', { name: /^Tiếp/ }).click();
  }
  console.log('errors', errors);
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
