// DRILL-3 perf: 1 s answer cadence in the browser, two served builds, interleaved. Usage: node bench/drill3Cadence.app.cjs <urlBranch> <urlMain> <hands> <case:cores,...>
const { chromium } = require('playwright'); const os = require('os');
const [A, B, H, cases] = process.argv.slice(2);
async function once(browser, base, cs, cores) {
  const c = await browser.newContext(); await c.addInitScript((n) => Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => n }), +cores);
  const p = await c.newPage(); await p.goto(base); await p.locator('nav button', { hasText: 'Trainer' }).first().waitFor();
  if (cs === 'sat') {
    await p.locator('button.settings-btn').click(); const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    const f = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
    await f('Loại giải').selectOption('satellite'); await f('Số người chơi').selectOption('100'); await f('Giai đoạn').selectOption('bubble');
    await d.getByRole('button', { name: 'Lưu', exact: true }).click(); await d.waitFor({ state: 'detached' });
    await p.getByLabel('Độ khó').selectOption('2');
  } else if (cs === 'L4') await p.getByLabel('Độ khó').selectOption('4');
  const shown = () => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 45000 });
  const now = () => p.evaluate(() => performance.now()); const waits = []; let first, err = '';
  try {
    const t0 = await now(); await p.locator('.dr-start').click(); await shown(); first = Math.round((await now()) - t0);
    for (let i = 0; i < +H; i++) {
      await p.waitForTimeout(1000); await p.locator('body').click({ position: { x: 5, y: 5 } }); await p.keyboard.press('KeyF'); await p.waitForSelector('.dr-feedback');
      const t = await now(); await p.keyboard.press('Space'); await shown(); waits.push(Math.round((await now()) - t));
    }
  } catch { err = (await p.locator('main').innerText()).match(/Không tìm được[^.]*/)?.[0] ?? 'timeout'; }
  await c.close(); const s = [...waits].sort((a, b) => a - b);
  return { cs, cores, first, n: waits.length, p90: s[Math.ceil(0.9 * s.length) - 1], max: s.at(-1), over500: s.filter((w) => w > 500).length, err };
}
(async () => { const b = await chromium.launch(); for (const x of cases.split(',')) { const [cs, k] = x.split(':'); for (const [t, u] of [['branch', A], ['main', B]]) console.log(t, JSON.stringify(await once(b, u, cs, k)), 'load', os.loadavg()[0].toFixed(1)); } await b.close(); })();
