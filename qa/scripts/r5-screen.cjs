// Realism 5: the resteal exercise and the import's way into Study, on a phone and a desktop. node qa/scripts/r5-screen.cjs [url]
const { chromium, devices } = require('playwright');
const url = process.argv[2] || 'http://localhost:4177';
const card = (n, s) => `Seat ${n}: ${s} (8000 in chips)`;
const hand = ['PokerStars Hand #250000001: Tournament #3500000001, $10+$1 USD Hold\'em No Limit - Level X (100/200) - 2026/12/30 20:00:00 ET',
  "Table '3500000001 1' 8-max Seat #5 is the button", ...['P1', 'P2', 'P3', 'Hero', 'P5', 'P6', 'P7', 'P8'].map((p, i) => card(i + 1, p)),
  'P7: posts the ante 200', 'P6: posts small blind 100', 'P7: posts big blind 200', '*** HOLE CARDS ***', 'Dealt to Hero [As Js]',
  'P8: folds', 'P1: folds', 'P2: raises 200 to 400', 'P3: folds', 'Hero: folds', 'P5: folds', 'P6: folds', 'P7: folds',
  'Uncalled bet (200) returned to P2', 'P2 collected 700 from pot', '*** SUMMARY ***', 'Total pot 700 | Rake 0', ''].join('\n');
(async () => {
  const b = await chromium.launch();
  for (const [name, opt] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['phone', devices['iPhone 13']]]) {
    const p = await (await b.newContext(opt)).newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(url); 
    const nav = async (t) => { await p.getByRole('button', { name: t, exact: false }).first().click(); };
    await nav('Luyện tập'); await p.waitForTimeout(400);
    await p.getByText(/Preflop 15–60bb/).first().click().catch(() => {}); await p.waitForTimeout(800);
    const go = p.getByRole('button', { name: /Luyện resteal/ });
    console.log(name, 'resteal button', await go.count());
    await go.click(); 
    for (let i = 0; i < 6; i++) {
      await p.waitForSelector('.dr-spot .dr-actions button:not([disabled])', { timeout: 20000 });
      const prompt = await p.locator('.dr-prompt').innerText(), acts = await p.locator('.dr-actions button').allInnerTexts();
      await p.locator('.dr-actions button.pfd-allin').click();
      await p.waitForSelector('.dr-feedback'); console.log(' ', prompt, acts.join(' | '), '=>', (await p.locator('.dr-feedback p').first().innerText()).slice(0, 140));
      if (i === 5) await p.screenshot({ path: `/tmp/r5-${name}-resteal.png` });
      await p.locator('.dr-actions button.primary').click(); await p.waitForTimeout(300);
    }
    await nav('Soi hand'); await p.locator('.hh-paste').fill(hand); await p.getByRole('button', { name: /^Phân tích/ }).click();
    await p.waitForSelector('.hh-why', { timeout: 30000 }); await p.locator('.hh-why summary').first().click();
    console.log(name, 'why:', (await p.locator('.hh-why').first().innerText()).replace(/\n/g, ' / '));
    await p.locator('.hh-why').first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `/tmp/r5-${name}-import.png` });
    const link = p.locator('.hh-why button'); if (await link.count()) { await link.first().click(); await p.waitForSelector('.pf-detail', { timeout: 20000 }); console.log(name, 'study:', (await p.locator('.pf-detail').innerText()).replace(/\n/g, ' ').slice(0, 260)); }
    console.log(name, 'errors', errs);
  }
  await b.close();
})();
