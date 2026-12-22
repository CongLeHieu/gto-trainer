// DRILL-2 tester: ICM helper workers seen by Playwright (page.on('worker'), nested included) with emulated cores /
// deviceMemory, over a bubble ICM drill with Chia lại. Usage: node qa/scripts/drill2-tester-helpers.cjs url cores [mem]
const { chromium } = require('playwright');
const [URL_, CORES = '8', MEM] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext();
  await c.addInitScript(({ cores, mem }) => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => cores });
    if (mem) Object.defineProperty(navigator, 'deviceMemory', { get: () => mem });
  }, { cores: +CORES, mem: MEM ? +MEM : undefined });
  const p = await c.newPage();
  const ev = [];
  const t0 = Date.now();
  p.on('worker', (w) => { const n = w.url().split('/').pop(); ev.push(`${Date.now() - t0} +${n}`); w.on('close', () => ev.push(`${Date.now() - t0} -${n}`)); });
  await p.goto(URL_);
  await p.locator('.dr-start').waitFor();
  await p.getByLabel('Độ khó').selectOption('custom');
  await p.locator('.dr-config summary').click();
  await p.getByLabel('Giai đoạn').selectOption('bubble');
  await p.getByLabel('Mô hình EV').selectOption('icm');
  await p.getByLabel('Số ghế').selectOption('8');
  await p.locator('.dr-config label', { hasText: 'Stack thực tế' }).locator('input').check();
  const shown = () => p.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout: 180000 });
  await p.locator('.dr-start').click();
  await shown();
  for (let i = 0; i < 4; i++) { await p.waitForTimeout(800); await p.locator('.dr-start').click(); await shown(); }
  const alive = ev.filter((e) => e.includes('+icmWorker')).length - ev.filter((e) => e.includes('-icmWorker')).length;
  console.log(`cores ${CORES} mem ${MEM ?? '-'}: ${ev.join(' | ')}\n  icmWorker created ${ev.filter((e) => e.includes('+icmWorker')).length}, alive at end ${alive}`);
  await b.close();
})();
