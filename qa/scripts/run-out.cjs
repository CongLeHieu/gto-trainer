// "Chơi cả giải": after an all-in the hands are open and flop, turn and river come one by one: node qa/scripts/run-out.cjs [base] [avgBb: 10 = push/fold, 20 = small raises] [phone] [skip]
const { chromium, devices } = require('playwright');
const [base = 'http://localhost:4173', avg = '20', phone = '', skip = ''] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(phone === 'phone' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click();
  await page.getByText('Chơi cả giải', { exact: true }).first().click();
  await page.locator('.tr-run-config select').first().selectOption('mid');
  await page.locator('.tr-run-config select').nth(1).selectOption(avg);
  await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  let shot = 0, seen = 0;
  // what the screen shows, sampled all the time
  const look = () => page.evaluate(() => {
    const t = document.querySelector('.rt-table, .dr-spot'), board = t?.querySelector('.pb-board, .tr-board');
    return { cards: board ? [...board.children].filter((x) => !x.classList.contains('pb-slot')).length : 0, open: t ? t.querySelectorAll('.tr-mini').length : 0, dealing: /Đang chia nốt board/.test(t?.textContent ?? ''), why: t?.querySelector('.dr-prompt')?.textContent, done: [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled), ask: !!t?.querySelector('.dr-actions button:not([disabled])'), finish: !!document.querySelector('.tr-finish'), mode: document.querySelector('.rt-table') ? 'small raises' : 'push/fold' };
  });
  const end = Date.now() + 240_000;
  while (Date.now() < end && seen < 2) {
    const x = await look();
    if (x.dealing) {
      const trail = [], t0 = Date.now(); let y = x;
      while (y.dealing) {
        if (!trail.length || trail[trail.length - 1][0] !== y.cards) { trail.push([y.cards, Date.now() - t0, `${y.open} open`]); await page.screenshot({ path: `/tmp/ro-${avg}-${phone || 'desk'}-${shot++}.png` }); if (skip && y.cards === 3) await page.keyboard.press(' '); }
        await page.waitForTimeout(60); y = await look();
      }
      seen++; await page.waitForTimeout(150); y = await look();
      console.log(x.mode, x.why, JSON.stringify(trail), 'total ms', Date.now() - t0, 'then', y.finish ? 'finish' : y.done ? 'next hand offered' : 'NOTHING', y.cards, 'cards');
      await page.screenshot({ path: `/tmp/ro-${avg}-${phone || 'desk'}-${shot++}.png`, fullPage: phone !== 'phone' });
      if (y.finish) break;
      continue;
    }
    if (x.finish) { console.log('finish'); break; }
    if (x.done) { await page.getByRole('button', { name: /^Ván tiếp/ }).click(); await page.waitForTimeout(150); continue; }
    if (x.ask) {
      const opts = await page.locator('.dr-actions button').allTextContents(), i = opts.findIndex((o) => /^All-in/.test(o.trim())), c = opts.findIndex((o) => /^(Call|Check)/.test(o.trim()));
      await page.locator('.dr-actions button').nth(i >= 0 ? i : Math.max(0, c)).click({ timeout: 2000 }).catch(() => {});
    }
    await page.waitForTimeout(100);
  }
  console.log('run-outs seen', seen, 'errors', errors); await b.close();
})();
