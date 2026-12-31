// Realism 5 checker: plays the resteal exercise and prints what the player reads. node qa/scripts/rc6-screen.cjs [desktop|phone] [hands]
const { chromium, devices } = require('playwright');
(async () => {
  const phone = process.argv[2] === 'phone', N = +(process.argv[3] || 15), b = await chromium.launch();
  const p = await (await b.newContext(phone ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } })).newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:4177'); await p.getByRole('button', { name: 'Luyện tập' }).first().click(); await p.waitForTimeout(400);
  await p.getByText(/Preflop 15–60bb/).first().click().catch(() => {}); await p.waitForTimeout(800);
  await p.getByRole('button', { name: /Luyện resteal/ }).click();
  for (let i = 0; i < N; i++) {
    await p.waitForSelector('.dr-spot .dr-actions button:not([disabled])', { timeout: 30000 });
    if (i === 0) await p.screenshot({ path: `/tmp/rc6-${phone ? 'ph' : 'dt'}-q.png`, fullPage: false });
    const spot = (await p.locator('.dr-spot').innerText()).replace(/\n+/g, ' / ');
    const bs = p.locator('.dr-actions button'), n = await bs.count();
    const pick = i % n; const t = await bs.nth(pick).innerText(); await bs.nth(pick).click(); await p.waitForSelector('.dr-feedback');
    console.log(`#${i + 1} ${spot.slice(0, 520)}\n   PICK ${t.replace(/\n/g, ' ')}\n   => ${(await p.locator('.dr-feedback').innerText()).replace(/\n+/g, ' / ').slice(0, 650)}`);
    if (i === 1) await p.screenshot({ path: `/tmp/rc6-${phone ? 'ph' : 'dt'}-a.png` });
    await p.locator('.dr-actions button.primary').click(); await p.waitForTimeout(250);
  }
  console.log('errors', errs); await b.close();
})();
