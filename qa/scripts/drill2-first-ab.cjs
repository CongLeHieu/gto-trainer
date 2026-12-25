// DRILL-2: interleaved A/B of the first hand with the U-9 bubble config (Tự chọn, bubble, ICM, 8-max, 1,000 runners,
// random stacks 5–20bb, open + call): Bắt đầu drill → first hand, fresh context each, A and B alternating.
// Usage: node qa/scripts/drill2-first-ab.cjs <dirA> <dirB> [pairs]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const [dirA, dirB, pairsArg] = process.argv.slice(2);
const PAIRS = +(pairsArg || 10);
const serve = (dir, port) => spawn('npx', ['vite', 'preview', '--outDir', dir, '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore', detached: true });
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
(async () => {
  const servers = [serve(dirA, 4187), serve(dirB, 4188)];
  await new Promise((r) => setTimeout(r, 4000));
  const browser = await chromium.launch();
  const out = { A: [], B: [] };
  const once = async (port) => {
    const c = await browser.newContext();
    const p = await c.newPage();
    await p.goto(`http://localhost:${port}/`);
    await p.getByLabel('Độ khó').selectOption('custom');
    if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
    await p.getByLabel('Giai đoạn').selectOption('bubble');
    await p.getByLabel('Mô hình EV').selectOption('icm');
    await p.getByLabel('Số ghế').selectOption('8');
    await p.locator('.dr-config label', { hasText: 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
    await p.getByLabel('Stack nhỏ nhất').fill('5');
    await p.getByLabel('Stack lớn nhất').fill('20');
    for (const n of ['Open shove', 'Gặp shove']) {
      const box = p.locator('.dr-config label', { hasText: n }).locator('input');
      if (!(await box.isChecked())) await box.check();
    }
    const t0 = await p.evaluate(() => performance.now());
    await p.locator('.dr-start').click();
    await p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
    const dt = (await p.evaluate(() => performance.now())) - t0;
    await c.close();
    return dt;
  };
  try {
    for (let i = 0; i < PAIRS; i++) {
      for (const [k, port] of i % 2 ? [['B', 4188], ['A', 4187]] : [['A', 4187], ['B', 4188]]) out[k].push(await once(port));
    }
  } finally {
    await browser.close();
    servers.forEach((s) => { try { process.kill(-s.pid); } catch { /* gone */ } });
  }
  for (const k of ['A', 'B']) console.log(`${k}: median ${median(out[k]).toFixed(0)} ms; ${out[k].map((x) => x.toFixed(0)).join(', ')}`);
  process.exit(0);
})();
