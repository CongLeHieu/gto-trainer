// QA round B-2 (tester): focused repros (extreme stacks, re-prefill on settings save). Usage: node qa/scripts/b2-repro.cjs
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(BASE);
  await p.locator('nav button', { hasText: 'ICM' }).click();
  await p.waitForSelector('.bf-matrix');
  const dump = async (label) => {
    await p.waitForTimeout(1500);
    const rows = await p.locator('.icm-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td.numc')].map((t) => t.textContent).join(' | ')));
    const bf = await p.locator('.bf-matrix tbody tr').first().locator('td').allTextContents().catch(() => []);
    console.log(label, JSON.stringify({ status: await p.locator('.icm-status').textContent(), rows: rows.slice(0, 3).concat(rows.slice(-1)), bfRow1: bf.join(','), errors: await p.locator('.settings-errors li, .panel p.error').allTextContents() }));
  };
  // A: default 8 seats (25bb) + field of 492; seat 1 = 1e-320
  await p.getByLabel('Stack ghế 1').fill('1e-320');
  await dump('A seat1=1e-320 (field 492)');
  // B: two seats at 1e308, no field
  await p.getByLabel('Stack ghế 1').fill('25');
  await p.getByLabel('Số người còn lại').fill('8');
  await p.getByLabel('Stack ghế 1').fill('1e308');
  await p.getByLabel('Stack ghế 2').fill('1e308');
  await dump('B seats1,2=1e308 (8 left)');
  // C: one seat 1e308 + field
  await p.getByLabel('Stack ghế 2').fill('25');
  await p.getByLabel('Số người còn lại').fill('500');
  await dump('C seat1=1e308, field 492');
  // D: settings save of an unrelated field after editing the ICM table
  await p.getByRole('button', { name: 'Lấy lại từ thiết lập giải' }).click();
  await p.getByLabel('Stack ghế 1').fill('77');
  await p.locator('button.settings-btn').click();
  const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.getByLabel('Open size (bb)').fill('2.3');
  await d.getByRole('button', { name: 'Lưu' }).click();
  console.log('D stack ghế 1 after saving open size 2.3:', await p.getByLabel('Stack ghế 1').inputValue());
  await p.getByLabel('Stack ghế 1').fill('66');
  await p.locator('nav button', { hasText: 'Trainer' }).click();
  await p.locator('nav button', { hasText: 'ICM' }).click();
  await p.waitForSelector('.icm-table');
  console.log('E stack ghế 1 after switching tab away and back:', await p.getByLabel('Stack ghế 1').inputValue());
  console.log('page errors:', errs);
  await b.close();
})();
