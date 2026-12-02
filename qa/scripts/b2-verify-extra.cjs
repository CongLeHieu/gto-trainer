// B-2 verify: (a) BF ">100"/"∞" reachability on a satellite bubble, (b) "—" BF cells with very large stacks.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.locator('nav button', { hasText: 'ICM' }).first().click(); await p.waitForSelector('.bf-matrix');
  const wait = async () => { await p.waitForTimeout(250); await p.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 60000 }); };
  const cells = () => p.locator('.bf-matrix tbody td').evaluateAll((tds) => tds.map((t) => [t.textContent, t.title]));
  const rows = p.locator('.icm-table tbody tr:not(.muted)');
  // (b) huge stacks
  for (const big of ['1e6', '1e9', '1e12', '1e15', '1e308']) {
    await p.getByLabel('Stack ghế 1').fill(big); await p.getByLabel('Stack ghế 2').fill(big); await wait();
    const c = (await cells()).filter((x) => x[0] === '—').map((x) => x[1]);
    console.log(`big=${big}: "—" cells ${c.length}${c.length ? ' e.g. ' + c[0] : ''}`);
  }
  // (a) satellite bubble
  const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await p.locator('button.settings-btn').click();
  await d.getByLabel('Site preset').selectOption('gg'); await d.getByLabel('Loại giải').selectOption('satellite'); await d.getByLabel('Giai đoạn').selectOption('bubble');
  await d.getByRole('button', { name: 'Lưu' }).click(); await wait();
  while ((await rows.count()) > 3) await p.getByLabel(`Xoá ghế ${await rows.count()}`).click();
  await p.getByLabel('Phân bố stack ngoài bàn').selectOption('avg');
  console.log('left', await p.getByLabel('Số người còn lại').inputValue(), '| status', await p.locator('.icm-status').textContent());
  await p.getByLabel('Stack ghế 1').fill('100'); await p.getByLabel('Stack ghế 2').fill('100');
  for (const s3 of ['10', '1', '0.1', '0.01', '0.0001', '1e-8']) {
    await p.getByLabel('Stack ghế 3').fill(s3); await wait();
    const c = (await cells()).find((x) => /Ghế 1 all-in với ghế 2:/.test(x[1]));
    console.log(`seat3=${s3}: cell "${c[0]}" | ${c[1]}`);
  }
  console.log('errors:', errs.join(' | ') || 'none');
  await b.close();
})();
