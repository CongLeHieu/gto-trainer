// A page left open past midnight: the mistakes of the day come back and he makes the same mistakes again. node qa/scripts/r15-midnight.cjs [width]
const L = require('./r15-lib.cjs');
(async () => {
  const g = await L.open(+(process.argv[2] || 1280), null, new Date('2027-01-02T22:00:00')), { page } = g, wrong = [];
  const shortBar = async () => (await g.bar()).match(/^.*?\d+\/\d+/)?.[0] ?? 'no bar';
  await g.nav('Luyện tập'); await g.nav('Gặp shove và call'); await page.getByRole('button', { name: 'Bắt đầu luyện' }).click();
  const one = async (key) => { await page.keyboard.press(key); await page.waitForFunction(() => document.querySelector('.tr-result') || document.querySelector('.dr-actions button:not([disabled])')); if (!(await page.locator('.tr-result').count())) await page.keyboard.press('f'); await page.locator('.tr-result').waitFor(); await page.waitForTimeout(1300); };
  for (let i = 0; i < 30 && wrong.length < 3; i++) { const q = await g.ask(), key = i % 2 ? 'c' : 'f'; await one(key); const r = (await g.rows()).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; if (/mistake|blunder/.test(r.grade)) wrong.push({ p: q.prompt, key, h: r.hand }); await page.getByRole('button', { name: /Câu tiếp/ }).click(); }
  console.log('mistakes', wrong); await g.ask(); await g.nav('Hôm nay'); await page.waitForTimeout(800); // the plan of the day is read with them
  await page.clock.setSystemTime(new Date('2027-01-03T08:00:00')); await g.nav('Chơi'); await page.waitForTimeout(500);
  const s = await g.plan(); console.log('next day', (await s.innerText()).replace(/\s+/g, ' ')); await s.getByRole('button').first().click();
  for (let i = 0; i < wrong.length; i++) { const q = await g.ask(), w = wrong.find((x) => x.p === q.prompt); await one(w?.key ?? 'f'); console.log(w?.h, w?.key, 'same answer again:', (await g.t('.dr-feedback')).slice(0, 60), '| bar', await shortBar()); await page.getByRole('button', { name: /Câu tiếp/ }).click(); }
  await g.ask(); console.log('review over, new hand:', !(await page.getByText('Ôn lại đúng ván').count()), '| bar', await shortBar(), '| replays saved', (await g.rows()).filter((r) => r.spot.replay).length);
  const s2 = await g.plan(); console.log('plan after', (await s2.innerText()).replace(/\s+/g, ' '), g.errors); await g.b.close();
})().catch((e) => { console.error(e.message.slice(0, 800)); process.exit(1); });
