// A free flop size is not graded: what does the list say? And an all-in over the call in a review. node qa/scripts/r15-free.cjs <gather.json>
const L = require('./r15-lib.cjs'), fs = require('fs');
(async () => {
  const g = await L.open(1280), { page } = g, opt = page.locator('.pb-do .pfd-act');
  await g.nav('Chơi'); await g.nav('Đấu bot'); await page.locator('.pb-config select').nth(2).selectOption('opener'); await page.getByRole('button', { name: 'Chia bài' }).click();
  let free = false;
  for (let h = 0; h < 8 && !free; h++) {
    const did = [];
    for (let i = 0; i < 20; i++) {
      await page.waitForFunction(() => [...document.querySelectorAll('.pb-do .pfd-act')].some((x) => !x.disabled) || document.querySelector('.pb-do button.primary:enabled'), null, { timeout: 90000 }); if (!(await opt.count())) break;
      const ls = (await opt.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')), box = page.locator('.pb-do input:visible, .pb-size input:visible').first();
      if (i > 0 && !free && await box.count() && ls.some((l) => /^Bet/.test(l))) { await box.fill('3'); await box.press('Enter'); await page.waitForTimeout(500); did.push('free bet 3'); free = true; continue; }
      const k = Math.max(0, i ? ls.findIndex((l) => /^(Check|Call)/.test(l)) : ls.findIndex((l) => /^Raise/.test(l))); did.push(ls[k]); await opt.nth(k).click(); await page.waitForTimeout(400);
    }
    if (free) console.log('did', did.join(' > '), '| board', await page.locator('.ov-board .card:not(.ov-slot)').count(), '|', (await g.t('.pb-result, .pb-do')).slice(0, 260)); else { await page.locator('.pb-do button.primary:enabled').first().click(); await page.waitForTimeout(1200); }
  }
  await page.getByText('Ván đã chơi với bot', { exact: true }).click(); await page.waitForTimeout(400); await page.evaluate(() => document.querySelectorAll('.pb-hands > li > details').forEach((d) => { d.open = true; }));
  console.log('list:', (await page.locator('.pb-hands > li').first().innerText()).replace(/\s+/g, ' '), g.errors); await g.b.close();
  const src = JSON.parse(fs.readFileSync(process.argv[2])), st = { ...src.storage }; st[L.KEY] = JSON.stringify(JSON.parse(st[L.KEY]).filter((r) => r.hand === 'AQo' && r.grade === 'blunder').map((x) => ({ ...x, created_at: new Date(Date.parse(x.created_at) - 2 * 864e5).toISOString() }))); for (const k of Object.keys(st)) if (k.startsWith('gto.dailyPlan')) delete st[k];
  const r = await L.open(390, st), s = await r.plan(); console.log('step', (await s.innerText()).replace(/\s+/g, ' ')); await s.getByRole('button').first().click(); await r.ask(); await r.page.keyboard.press('a'); await r.page.locator('.tr-result').waitFor(); await r.page.waitForTimeout(1200);
  console.log('after the all-in:', (await r.t('.drill .panel')).slice(300, 1500)); const bar = async () => (await r.bar()).match(/^.*?\d+\/\d+/)?.[0]; console.log('bar', await bar()); await r.page.getByRole('button', { name: /Câu tiếp/ }).click(); await r.ask(); console.log('next is a review', await r.page.getByText('Ôn lại đúng ván').count(), 'bar', await bar()); await r.b.close();
})().catch((e) => { console.error(e.message.slice(0, 800)); process.exit(1); });
