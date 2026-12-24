// poker-critic B-45: play a few preflop-drill hands on the served build and dump the spot + feedback text.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1300, height: 1000 } });
  const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:4173/');
  await p.getByRole('button', { name: 'Trainer' }).first().click().catch(() => {});
  await p.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
  for (let i = 0; i < 6; i++) {
    await p.locator('.pfd-act').first().waitFor({ timeout: 60000 });
    const spot = await p.locator('.dr-spot').innerText();
    await p.keyboard.press(i % 2 ? 'f' : '2');
    await p.locator('.dr-feedback').waitFor({ timeout: 5000 });
    console.log('-----\n' + (await p.locator('.dr-spot').innerText()));
    if (i === 0) await p.screenshot({ path: '/home/user/gto-trainer/qa/reports/B-45/poker-critic-spot.png' });
    await p.keyboard.press('Space');
  }
  console.log('console errors:', errs);
  await b.close();
})();
