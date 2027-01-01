// Screenshots of the screens where hands are played and graded, and of the grids with a solution in them:
//   node qa/scripts/look-play.cjs http://localhost:4173 <out dir> [phone]
const { chromium } = require('playwright');
const [BASE, OUT, PHONE] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const tour = async (name, section, view, steps) => {
    const p = await b.newPage({ viewport: PHONE ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => console.log('ERR', name, e.message));
    const shot = (k) => p.screenshot({ path: `${OUT}/${PHONE ? 'p' : 'd'}-${name}-${k}.png` });
    try {
      await p.goto(BASE);
      await p.locator('.main-nav button', { hasText: section }).click();
      await p.locator('.section-nav').getByRole('button', { name: view, exact: true }).click();
      await steps(p, shot);
    } catch (e) { console.log(name, e.message.split('\n')[0]); await shot('fail'); }
    await p.close();
  };
  const drill = (start) => async (p, shot) => {
    await p.getByRole('button', { name: start }).first().click();
    await p.locator('.dr-actions button:enabled').first().waitFor();
    await shot(1);
    await p.locator('.dr-actions button:enabled').first().click();
    await p.locator('.dr-grade').first().waitFor();
    await p.waitForTimeout(400);
    await shot(2);
  };
  await Promise.all([
    tour('pf', 'Luyện tập', 'Push/fold ≤ 20bb', drill('Bắt đầu drill')),
    tour('pre', 'Luyện tập', 'Preflop 15–60bb', drill('Bắt đầu drill')),
    tour('bot', 'Chơi', 'Đấu bot', async (p, shot) => { await p.getByRole('button', { name: 'Chia bài' }).click(); await p.locator('.pb-do button:enabled').first().waitFor(); await p.waitForTimeout(800); await shot(1); }),
    tour('run', 'Chơi', 'Chơi cả giải', async (p, shot) => { await p.getByRole('button', { name: 'Bắt đầu giải' }).click(); await p.locator('.dr-actions button:enabled, .pb-do button:enabled').first().waitFor({ timeout: 40000 }); await shot(1); }),
    tour('study', 'Tra cứu', 'Lời giải', async (p, shot) => { await p.locator('.st-cell').first().waitFor({ timeout: 40000 }); await p.locator('.grid').first().scrollIntoViewIfNeeded(); await shot(1); await p.getByRole('button', { name: /^Preflop 15/ }).last().click(); await p.locator('.pf-cell').first().waitFor({ timeout: 30000 }); await p.locator('.grid').first().scrollIntoViewIfNeeded(); await shot(2); }),
    tour('nash', 'Tra cứu', 'Bảng push/fold', async (p, shot) => { await p.getByRole('button', { name: 'Nash chart' }).click(); await p.locator('.nc-cell').first().waitFor(); await p.waitForTimeout(500); await shot(1); }),
    tour('flop', 'Tra cứu', 'Sau flop', async (p, shot) => { await p.locator('.pft-flops button').first().click(); await p.locator('.pfl-grid').first().waitFor({ timeout: 40000 }); await p.locator('.pfl-grid').first().scrollIntoViewIfNeeded(); await shot(1); }),
  ]);
  await b.close();
})();
