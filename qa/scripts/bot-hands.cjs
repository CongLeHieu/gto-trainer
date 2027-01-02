// "Ván đã chơi với bot" (B-131): plays hands, opens the list, deals one again: node qa/scripts/bot-hands.cjs [url] [width] [shot]
const { chromium } = require('playwright');
(async () => {
  const [url = 'http://localhost:4173', width = '1280', shot] = process.argv.slice(2), b = await chromium.launch(), page = await b.newPage({ viewport: { width: +width, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const nav = (name) => page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true })).first().click();
  const play = async () => { for (let i = 0; i < 20; i++) { await page.waitForFunction(() => document.querySelector('.pb-review, .pb-result') || [...document.querySelectorAll('button')].some((x) => /^(Ván tiếp|Phiên mới)/.test(x.textContent)) || document.querySelector('.pb-actions button:not([disabled]), .dr-actions button:not([disabled])'), null, { timeout: 90000 }); if (await page.getByRole('button', { name: /^Ván tiếp/ }).count()) return; await page.keyboard.press(await page.locator('button:visible', { hasText: /^(Call|Check)/ }).count() ? 'c' : 'r'); await page.waitForTimeout(400); } };
  await page.goto(url); await nav('Chơi'); await nav('Đấu bot'); await page.getByRole('button', { name: 'Chia bài' }).click();
  for (let k = 0; k < 3; k++) { await play(); await page.waitForTimeout(300); if (k < 2) { await page.keyboard.press('Space'); await page.waitForTimeout(2500); } }
  if (shot) await page.screenshot({ path: `${shot}-before.png`, fullPage: true });
  await page.getByText('Ván đã chơi với bot', { exact: true }).click(); const li = page.locator('.pb-hands > li'); await li.first().waitFor();
  for (const t of await li.allInnerTexts()) console.log('-', t.replace(/\s*\n\s*/g, ' | '));
  await li.first().locator('summary').click(); console.log((await li.first().innerText()).replace(/\s*\n\s*/g, ' | ')); const cards = (await li.first().locator('b').first().innerText());
  if (shot) await li.first().screenshot({ path: `${shot}.png` }); console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  await li.first().getByRole('button', { name: /Chơi lại/ }).click(); await page.waitForTimeout(3000);
  console.log('wanted', cards, '| dealt', (await page.locator('.hand, .pb-hero').first().innerText().catch(() => '?')).replace(/\s+/g, ' '), '| said', await page.getByText('Ván chơi lại với đúng bài').count(), errors); await b.close();
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
