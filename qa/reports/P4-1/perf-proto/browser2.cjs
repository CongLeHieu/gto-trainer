const { chromium } = require('playwright');
const WIDE = ['22-QQ, A2s-AQs, K2s-KQs, Q2s+, J4s+, T6s+, 95s+, 85s+, 74s+, 63s+, 53s+, 43s, A2o-AQo, K5o-KQo, Q8o+, J8o+, T8o+, 97o+, 86o+, 76o, 65o',
  '22-AA, A2s-AKs, K2s-KQs, Q5s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o-AKo, K8o-KQo, Q9o+, J9o+, T9o, 98o, 87o'];
(async () => {
  const b = await chromium.launch();
  for (const [stack, sizes, raises] of [['60', '33, 75', '1'], ['60', '33, 75', '2']]) {
    const p = await b.newPage();
    await p.goto('http://localhost:4176/?lab=postflop');
    await p.evaluate(() => { window.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true }); });
    await p.getByLabel('Stack hiệu dụng (bb)').fill(stack);
    await p.getByLabel('Range OOP (hành động trước mỗi street)').fill(WIDE[0]);
    await p.getByLabel('Range IP').fill(WIDE[1]);
    await p.getByLabel('Size bet OOP (% pot)').fill(sizes);
    await p.getByLabel('Size bet IP (% pot)').fill(sizes);
    await p.getByLabel('Số lần raise tối đa').fill(raises);
    const t0 = Date.now();
    await p.getByRole('button', { name: 'Giải', exact: true }).click();
    const res = p.locator('text=/vòng · .* · độ lệch/');
    await res.waitFor({ timeout: 180000 });
    const wall = Date.now() - t0;
    const txt = (await res.first().textContent()).trim().slice(0, 90);
    const warn = await p.locator('text=/Chưa hội tụ/').count();
    const lt = await p.evaluate(() => window.__lt);
    console.log(`wide s2 r${raises} st${stack}: wall ${wall} ms | ${txt} | not-converged notice ${warn} | long tasks ${lt.length} max ${Math.max(0, ...lt).toFixed(0)} ms`);
    await p.close();
  }
  await b.close();
})();
