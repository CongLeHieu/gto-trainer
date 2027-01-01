// "Chơi cả giải" at a short table: a shove, two calls and chips behind: the hand goes on from the flop (B-135): node qa/scripts/side-pot.cjs [base] [phone]
// The saved run is edited so that the hero has a big stack among short ones; he calls or shoves until side pots come up.
const { chromium, devices } = require('playwright');
const [base = 'http://localhost:4173', phone = ''] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(phone === 'phone' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto(base); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  await open();
  await page.locator('.tr-run-config select').first().selectOption('mid');
  await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  await page.waitForTimeout(1500);
  const seed = await page.evaluate(() => localStorage.getItem('gto.tourneyRun')); // each deal starts from here: a run he is out of cannot go on
  let found = 0, shots = 0, asks = 0;
  for (let k = 1; k <= 60 && found < 3; k++) {
    // a fresh deal each time: short stacks, most at 12bb, two at 3bb
    await page.evaluate(([k, seed]) => { const r = JSON.parse(seed); r.rng = (r.rng + k * 7919) >>> 0; r.finish = null; let i = 0; r.seats.forEach((x) => { if (x) x.chips = (i++ % 4 === 0 ? 3 : 12) * r.bb; }); localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, [k, seed]);
    await page.reload(); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')), null, { timeout: 60000 }).catch(async (e) => { await page.screenshot({ path: '/tmp/sp-stuck.png', fullPage: true }); console.log('STUCK', (await page.locator('main').innerText()).slice(0, 900), errors, await page.evaluate(() => localStorage.getItem('gto.tourneyRunHand'))); throw e; });
    const call = page.locator('.dr-actions button', { hasText: /^(Call|Check)/ });
    if (!(await call.count())) { if (process.env.LOG) console.log(k, 'no call', (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 260)); continue; }
    const prompt = await page.locator('.dr-prompt').first().textContent();
    await call.first().click(); await page.waitForTimeout(200);
    if (!(await page.locator('.rt-table').count())) { if (process.env.LOG) console.log(k, 'no side pot', prompt); continue; }
    found++; console.log('PRE', prompt);
    let reloaded = found !== 1;
    for (let s = 0; s < 400; s++) {
      if (await page.getByRole('button', { name: /^Ván tiếp/ }).count() || await page.locator('.tr-finish').count()) break;
      const o = (await page.locator('.rt-table .dr-actions button').allTextContents()).map((x) => x.trim());
      if (o.length) {
        asks++; console.log('  ', (await page.locator('.rt-table .dr-prompt').first().textContent()).slice(0, 150), o.join(' | '), '#', await page.locator('.pb-note').textContent().catch(() => ''));
        if (shots < 6) await page.screenshot({ path: `/tmp/sp-${phone || 'desk'}-${shots++}.png` });
        if (!reloaded && asks > 1) { reloaded = true; console.log('   RELOAD'); await open(); await page.waitForTimeout(1500); continue; }
        await page.locator('.rt-table .dr-actions button').nth(Math.max(0, o.findIndex((x) => (asks % 2 ? /^(Check|Call)/ : /^(Bet|Call)/).test(x)))).click();
      }
      await page.waitForTimeout(150);
    }
    console.log('  =>', (await page.locator('.tr-result, .tr-finish').first().textContent()).slice(0, 400), '\n  ', await page.locator('p', { hasText: 'Trước flop:' }).first().textContent().catch(() => 'NO PRE'));
    await page.screenshot({ path: `/tmp/sp-${phone || 'desk'}-end${found}.png`, fullPage: phone !== 'phone' });
  }
  console.log('side pots', found, 'asked', asks, 'errors', errors); await b.close();
})();
