// A mistake in "Gặp shove và call" comes back the next day as the same hand (B-130): node qa/scripts/overcall-review.cjs [url] [width] [shot]
const { chromium } = require('playwright');
(async () => {
  const [url = 'http://localhost:4173', width = '1280', shot] = process.argv.slice(2), b = await chromium.launch(), page = await b.newPage({ viewport: { width: +width, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const nav = (name) => page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true })).first().click(), KEY = 'gto.drillHistory:anon';
  const ask = async () => { await page.locator('.dr-actions button:not([disabled])').first().waitFor({ timeout: 60000 }); return `${await page.locator('.dr-prompt').innerText()} | ${(await page.locator('.dr-spot .hand').first().innerText()).replace(/\s+/g, ' ')}`; };
  await page.goto(url); await nav('Luyện tập'); await nav('Gặp shove và call'); await page.getByRole('button', { name: 'Bắt đầu luyện' }).click();
  const wrong = [], asked = [];
  for (let i = 0; i < 25 && wrong.length < 2; i++) {
    const q = await ask(); asked.push(q); await page.keyboard.press(i % 2 ? 'c' : 'f');
    await page.waitForFunction(() => document.querySelector('.tr-result') || document.querySelector('.dr-actions button:not([disabled])')); if (!(await page.locator('.tr-result').count())) await page.keyboard.press('f');
    await page.locator('.tr-result').waitFor(); await page.waitForTimeout(1200);
    const last = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '[]').sort((a, b) => b.created_at.localeCompare(a.created_at))[0], KEY);
    if (last && ['mistake', 'blunder'].includes(last.grade)) wrong.push(q);
    await page.getByRole('button', { name: /Câu tiếp/ }).click();
  }
  console.log('mistakes', wrong);
  await page.goto('about:blank'); await page.goto(url); await page.waitForTimeout(500);
  console.log(await page.evaluate((k) => { const xs = JSON.parse(localStorage.getItem(k)); for (const x of xs) x.created_at = new Date(Date.parse(x.created_at) - 2 * 86400000).toISOString(); localStorage.setItem(k, JSON.stringify(xs)); for (const y of Object.keys(localStorage)) if (y.startsWith('gto.dailyPlan')) localStorage.removeItem(y); return xs.map((x) => [x.hand, x.grade, x.created_at, !!x.spot.redo].join(' ')); }, KEY));
  await page.goto('about:blank'); await page.goto(url); await page.waitForTimeout(500); const skip = page.getByRole('button', { name: 'Bỏ qua', exact: true }); if (await skip.count()) await skip.first().click(); await nav('Hôm nay'); await page.waitForTimeout(1500); if (process.env.DUMP) console.log((await page.locator('main').innerText()).slice(0, 2500));
  const step = page.locator('li, tr, .tp-step').filter({ hasText: 'từng sai ở Gặp shove và call' }).first(); console.log('step:', (await step.innerText()).replace(/\s+/g, ' ')); if (shot) await page.screenshot({ path: `${shot}-plan.png` });
  await step.getByRole('button').first().click(); await page.waitForTimeout(800);
  const n = +(await step.innerText().catch(() => '')).match(/Ôn (\d+)/)?.[1] || wrong.length;
  for (let i = 0; i < n; i++) {
    const q = await ask(); console.log('again:', asked.includes(q), q); if (shot && !i) await page.screenshot({ path: `${shot}-again.png` });
    await page.keyboard.press('f'); await page.locator('.tr-result').waitFor(); await page.waitForTimeout(600); await page.getByRole('button', { name: /Câu tiếp/ }).click();
  }
  await ask(); console.log('then a new hand:', !(await page.getByText('Ôn lại: đúng ván').count())); await nav('Hôm nay'); await page.waitForTimeout(800); console.log('step after:', (await step.innerText()).replace(/\s+/g, ' '), errors); await b.close();
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
