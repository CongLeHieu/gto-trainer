// Plays the exercise "Gặp shove và call": node qa/scripts/overcall.cjs <url> <hands> <desk|phone> <stage> [shot]
const { chromium, devices } = require('playwright');
(async () => {
  const [url = 'http://localhost:4173', hands = '5', kind = 'desk', stage = 'nearBubble', shot] = process.argv.slice(2);
  const b = await chromium.launch(), page = await (await b.newContext(kind === 'phone' ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.getByRole('button', { name: 'Luyện tập' }).or(page.getByRole('link', { name: 'Luyện tập' })).first().click();
  await page.getByRole('button', { name: 'Gặp shove và call' }).or(page.getByRole('link', { name: 'Gặp shove và call' })).first().click();
  await page.locator('.tr-run-config select').selectOption(stage);
  await page.getByRole('button', { name: 'Bắt đầu luyện' }).click();
  let calls = 0;
  for (let i = 0; i < +hands; i++) {
    const t0 = Date.now();
    await page.locator('.dr-actions button:not([disabled])').first().waitFor({ timeout: 60000 });
    const ms = Date.now() - t0, hand = (await page.locator('.dr-spot .hand').first().innerText()).replace(/\s+/g, ' ');
    console.log(`${i + 1}. (${(ms / 1000).toFixed(1)}s) ${await page.locator('.dr-prompt').innerText()} | ${hand} | ${(await page.locator('.dr-actions button').allInnerTexts()).join(' / ')}`);
    if (shot && i === 0) await page.screenshot({ path: `${shot}-ask.png` });
    await page.keyboard.press(i % 3 === 2 ? 'a' : i % 2 ? 'c' : 'f');
    if (!(await page.locator('.tr-result').count())) await page.keyboard.press('c');
    await page.locator('.tr-result').waitFor({ timeout: 10000 });
    console.log('   ' + (await page.locator('.dr-feedback, .tr-result').allInnerTexts()).join(' || ').replace(/\n+/g, ' '));
    calls += /^Call/.test((await page.locator('.dr-actions button:has(.dr-best)').allInnerTexts())[0] ?? '') ? 1 : 0;
    if (shot && i === 0) await page.screenshot({ path: `${shot}-done.png` });
    await page.getByRole('button', { name: /Câu tiếp/ }).click();
  }
  console.log('best = call:', calls, 'of', +hands);
  console.log(await page.locator('.drill .panel').last().innerText(), '\nerrors', errors);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
