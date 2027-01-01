// "Tra cứu → Sau flop": report, a shipped flop walked to the river, the opponent's range, a flop of one's own, Back. Needs a served build.
//   node qa/scripts/postflop-lookup.cjs [url] [out dir] [--own]   (--own also solves a flop that is not shipped: up to ~90 s)
const { chromium, devices } = require('playwright');
const url = process.argv[2] || 'http://localhost:4173', out = process.argv[3] || '/tmp', own = process.argv.includes('--own');
let bad = 0;
const rec = (n, ok, x = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${x ? ` | ${x}` : ''}`); };
(async () => {
  const b = await chromium.launch();
  for (const [name, o] of [['desk', { viewport: { width: 1280, height: 900 } }], ['phone', devices['iPhone 13']]]) {
    const c = await b.newContext(o), p = await c.newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(url);
    await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
    await p.locator('.section-nav button', { hasText: 'Sau flop' }).click();
    await p.waitForSelector('.pft-table');
    const sel = p.locator('.pft select');
    rec(`${name}: report`, (await p.locator('.pft-flops li').count()) === 30, await p.locator('.pft .panel').nth(1).locator('p').first().innerText());
    await p.screenshot({ path: `${out}/pft-${name}-1.png`, fullPage: true });
    await p.getByRole('button', { name: 'Có đôi', exact: true }).click();
    const some = await p.locator('.pft-flops li').count();
    rec(`${name}: filter by type`, some > 0 && some < 30, `${some} flops`);
    for (const s of await sel.nth(0).locator('option').evaluateAll((x) => x.map((y) => y.value))) {
      await sel.nth(0).selectOption(s);
      for (const q of await sel.nth(1).locator('option').evaluateAll((x) => x.map((y) => y.value))) {
        await sel.nth(1).selectOption(q);
        const lines = await sel.nth(2).locator('option').evaluateAll((x) => x.map((y) => y.value));
        for (const l of lines) await sel.nth(2).selectOption(l);
        if (name === 'desk') console.log(`     ${s} ${q}: ${await sel.nth(2).locator('option').allInnerTexts().then((x) => x.join(' | '))}`);
      }
    }
    await sel.nth(0).selectOption('btn40');
    await sel.nth(1).selectOption('srp');
    await p.locator('.pft-flops button').first().click();
    await p.waitForSelector('.pfl-grid');
    const act = (t) => p.locator('button.pfl-act', { hasText: t }).first().click();
    rec(`${name}: BB first`, /^Lượt BB/.test(await p.locator('.pft-hand h3').innerText()));
    await act('Check');
    rec(`${name}: then BTN`, /^Lượt BTN/.test(await p.locator('.pft-hand h3').innerText()));
    await p.locator('.pfl-grid .cell', { hasText: /^AQo$/ }).click();
    await p.waitForSelector('.pft-combos td');
    await p.screenshot({ path: `${out}/pft-${name}-2.png`, fullPage: true });
    await act('Bet 33%'); await act('Call');
    await p.locator('.pfl-rivers button').nth(20).click();
    await p.waitForSelector('.pft-hand h3:has-text("Lượt BB")', { timeout: 60000 });
    await act('Check'); await act('Check');
    await p.locator('.pfl-rivers button').nth(30).click();
    await p.waitForSelector('.pft-hand h3:has-text("Lượt BB")', { timeout: 60000 });
    await p.getByRole('button', { name: 'BTN còn những tay nào' }).click();
    await p.screenshot({ path: `${out}/pft-${name}-3.png`, fullPage: true });
    rec(`${name}: river`, (await p.locator('.pfl-board .card').count()) === 5, await p.locator('.pfl-path').innerText());
    await p.goBack();
    rec(`${name}: Back to the report`, await p.locator('.pft-flops li').first().isVisible());
    await p.locator('.pft-own input').fill('Kd Ks');
    await p.locator('.pft-own button').click();
    rec(`${name}: two cards refused`, /3 lá/.test(await p.locator('.pft-own .error').innerText()));
    if (own && name === 'desk') {
      await sel.nth(3).selectOption('bubble');
      await p.locator('.pft-flops button').nth(2).click();
      const t0 = Date.now();
      await p.waitForSelector('.pfl-grid', { timeout: 240000 });
      await p.locator('button.pfl-act', { hasText: 'Check' }).first().click();
      rec(`${name}: ICM flop`, /chip/.test(await p.locator('.pfl-act').first().innerText()), `${Math.round((Date.now() - t0) / 1000)} s; ${(await p.locator('.pfl-act').allInnerTexts()).join(' / ').replace(/\n/g, ' ')}`);
      await p.screenshot({ path: `${out}/pft-icm.png`, fullPage: true });
      await p.locator('button.pfl-act', { hasText: 'Check' }).first().click();
      await p.locator('.pfl-rivers button').nth(20).click();
      await p.waitForSelector('.pft-hand h3:has-text("Lượt BB")', { timeout: 60000 });
      rec(`${name}: ICM turn`, true, (await p.locator('.pfl-act').allInnerTexts()).join(' / ').replace(/\n/g, ' '));
      await p.goBack();
      await sel.nth(3).selectOption('chips');
      await p.locator('.pft-own input').fill('Jd 8s 3h');
      const t = Date.now();
      await p.locator('.pft-own button').click();
      await p.waitForSelector('.pfl-grid', { timeout: 180000 });
      rec(`${name}: own flop`, true, `${Math.round((Date.now() - t) / 1000)} s; ${(await p.locator('.pfl-act').allInnerTexts()).join(' / ')}`);
    }
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    rec(`${name}: no sideways scroll`, wide <= 0, `${wide}`);
    rec(`${name}: no errors`, !errs.length, errs.join(' ; '));
    await c.close();
  }
  await b.close();
  process.exit(bad ? 1 : 0);
})();
