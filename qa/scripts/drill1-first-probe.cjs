// DRILL-1 probe: Bắt đầu drill → first hand with the U-9 config (or the default level with MODE=mid).
// Needs a build in bench/results/dist. Usage: node qa/scripts/drill1-first-probe.cjs [runs]
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const PORT = 4177;
(async () => {
  const server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort', '--outDir', 'bench/results/dist'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < +(process.argv[2] ?? 3); i++) {
      const c = await browser.newContext();
      const p = await c.newPage();
      const t00 = Date.now();
      p.on('console', (m) => { if (m.text().startsWith('DBG')) console.log(`  +${Date.now() - t00} ${m.text()}`); });
      await p.goto(`http://localhost:${PORT}/`);
      await p.locator('nav button', { hasText: 'Trainer' }).first().waitFor();
      if (process.env.MODE !== 'mid') {
        await p.getByLabel('Độ khó').selectOption('custom');
        if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
        await p.getByLabel('Giai đoạn').selectOption('bubble');
        await p.getByLabel('Mô hình EV').selectOption('icm');
        await p.getByLabel('Số ghế').selectOption('8');
        await p.locator('.dr-config label', { hasText: process.env.STACKS ?? 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
        await p.getByLabel('Stack nhỏ nhất').fill('5');
        await p.getByLabel('Stack lớn nhất').fill('20');
        for (const n of ['Open shove', 'Gặp shove']) {
          const box = p.locator('.dr-config label', { hasText: n }).locator('input');
          if (!(await box.isChecked())) await box.check();
        }
      }
      const t0 = await p.evaluate(() => performance.now());
      const ts = Date.now();
      console.log(`  +${ts - t00} start`);
      await p.locator('.dr-start').click();
      await p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
      console.log(`first spot ${((await p.evaluate(() => performance.now())) - t0).toFixed(0)} ms`);
      await p.waitForTimeout(+(process.env.WAIT ?? 0));
      await c.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
})();
