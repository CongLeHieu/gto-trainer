// Round realism-10: the fixes seen in the browser (place in the flop list after Back, the solve's message in sight, a stored bot hand played again).
const { chromium, devices } = require('playwright');
const url = process.argv[2] || 'http://localhost:4173', out = process.argv[3] || '/tmp';
let bad = 0;
const rec = (n, ok, x = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${x !== '' ? ` | ${x}` : ''}`); };
(async () => {
  const b = await chromium.launch();
  for (const [name, o] of [['desk', { viewport: { width: 1280, height: 800 } }], ['phone', devices['iPhone 13']]]) {
    const c = await b.newContext(o), p = await c.newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(url);
    await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
    await p.locator('.section-nav button', { hasText: 'Sau flop' }).click();
    for (const way of ['Back', 'button']) {
      const f = p.locator('.pft-flops button').nth(20);
      await f.scrollIntoViewIfNeeded();
      const y = await p.evaluate(() => scrollY), k = await f.getAttribute('data-k');
      await f.click();
      await p.waitForSelector('.pfl-grid');
      await p.locator('.pfl-grid .cell').nth(20).click();
      if (way === 'Back') await p.screenshot({ path: `${out}/r10-hand-${name}.png` });
      if (way === 'Back') await p.goBack(); else await p.getByRole('button', { name: /Về bảng/ }).click();
      await p.waitForSelector('.pft-flops');
      await p.waitForTimeout(300);
      const [y2, k2] = await p.evaluate(() => [scrollY, document.activeElement.dataset.k]);
      rec(`${name}: ${way} returns to the flop`, Math.abs(y - y2) < 60 && k === k2, `${y} ${y2} ${k} ${k2}`);
    }
    await p.locator('.pft-model select').selectOption({ index: 1 });
    await p.locator('.pft-flops button').first().click();
    await p.waitForTimeout(1500);
    const box = await p.locator('.pft-working').boundingBox(), h = p.viewportSize().height;
    rec(`${name}: the solve is announced in sight, Dừng has the focus`, !!box && box.y > 0 && box.y + box.height <= h + 1 && (await p.evaluate(() => document.activeElement.textContent)) === 'Dừng', `${box && box.y} of ${h}: ${await p.locator('.pft-working').innerText()}`);
    await p.screenshot({ path: `${out}/r10-busy-${name}.png` });
    await p.getByRole('button', { name: 'Dừng' }).click();
    // a stored hand, played again
    await p.locator('.main-nav button', { hasText: 'Chơi' }).click();
    await p.locator('.section-nav button', { hasText: 'Đấu bot' }).click();
    await p.getByRole('button', { name: 'Chia bài' }).click();
    const play = async () => { // leads and raises: something will be wrong
      for (let i = 0; i < 40; i++) {
        await p.waitForFunction(() => document.querySelector('.dr-actions button') || document.querySelector('.pb-outcome'), null, { timeout: 60000 });
        if (await p.locator('.pb-outcome').count()) return;
        const xs = p.locator('.dr-actions button');
        await xs.nth(Math.max(0, (await xs.count()) - 2)).click();
        await p.waitForTimeout(150);
      }
    };
    await play();
    for (let i = 0; i < 6; i++) {
      const n = await p.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon') || '[]').filter((r) => !['best', 'correct'].includes(r.grade)).length);
      if (n) break;
      await p.keyboard.press('Space');
      await p.waitForFunction(() => !document.querySelector('.pb-outcome'));
      await play();
    }
    const row = await p.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon') || '[]').filter((r) => !['best', 'correct'].includes(r.grade)).sort((a, b) => b.ev_loss_bb - a.ev_loss_bb)[0]);
    if (!row) rec(`${name}: no mistake to replay`, false);
    else {
      await p.locator('.main-nav button', { hasText: 'Luyện tập' }).click().catch(() => {});
      await p.locator('.main-nav button', { hasText: 'Hôm nay' }).click();
      await p.getByText('Quyết định tốn nhất').click();
      await p.screenshot({ path: `${out}/r10-plan-${name}.png` });
      await p.getByRole('button', { name: 'Chơi lại ván này' }).first().click();
      await p.waitForSelector('.pb-table');
      await p.waitForTimeout(1500);
      const cards = await p.evaluate(() => document.querySelector('.pb-table').innerText + [...document.querySelectorAll('.pb-table [aria-label]')].map((x) => x.getAttribute('aria-label')).join('|'));
      const n0 = await p.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon')).length);
      rec(`${name}: the stored hand again`, cards.includes(row.spot.cards) || row.spot.cards.split(' ').every((x) => cards.includes(x)), `${row.spot.cards} ${row.spot.board}`);
      await play();
      rec(`${name}: it is not counted`, n0 === await p.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon')).length));
      await p.screenshot({ path: `${out}/r10-replay-${name}.png`, fullPage: true });
    }
    rec(`${name}: no errors`, !errs.length, errs.join(' / '));
    await c.close();
  }
  await b.close();
  process.exit(bad ? 1 : 0);
})();
