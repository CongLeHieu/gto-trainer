// Soi hand scored with a tournament setup (B-100). node qa/scripts/hh-icm.cjs [base] [shot dir]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp';
const fx = (f) => fs.readFileSync(path.join(__dirname, '../../tests/fixtures/hh', f), 'utf8').trim();
let bad = 0; const ok = (c, t) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${t}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch();
  for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 760 }]]) {
    const p = await b.newPage({ viewport }), errs = [];
    p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(BASE); await p.getByRole('button', { name: 'Soi hand' }).first().click();
    await p.locator('textarea').fill([fx('ps-bbante.txt'), fx('ps-pko.txt'), fx('gg-bounty.txt')].join('\n\n\n'));
    const sel = p.getByLabel('Chấm theo'); await sel.waitFor();
    ok((await sel.inputValue()) === 'chip', `${name}: starts with chips`);
    const run = async () => {
      await p.getByRole('button', { name: /^Phân tích/ }).first().click();
      await p.getByRole('button', { name: /Dừng/ }).waitFor({ timeout: 5000 }).catch(() => {});
      await p.getByRole('button', { name: /Dừng/ }).waitFor({ state: 'detached', timeout: 180000 });
      return p.locator('.hh-table, table').last().innerText();
    };
    const chips = await run(); ok(!/theo ICM/.test(chips), `${name}: chips results say nothing of ICM`);
    await p.screenshot({ path: `${OUT}/hh-${name}-chip.png`, fullPage: true });
    if (!(await sel.isVisible())) await p.getByRole('button', { name: /Nhập|Sửa|hand khác/ }).first().click();
    await sel.selectOption('icm');
    const left = p.getByLabel(/^Còn lại/); await left.fill('5000');
    ok(await p.getByRole('alert').first().isVisible(), `${name}: too many players left is refused: ${await p.getByRole('alert').first().innerText()}`);
    await left.fill('160');
    await p.screenshot({ path: `${OUT}/hh-${name}-setup.png`, fullPage: true });
    const t0 = Date.now(), icm = await run(); ok(/theo ICM/.test(icm) && /ICM.*còn 160 người/.test(icm), `${name}: ICM results, ${Math.round((Date.now() - t0) / 1000)} s`);
    console.log(icm.slice(0, 1800));
    await p.screenshot({ path: `${OUT}/hh-${name}-icm.png`, fullPage: true });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll`);
    ok(!errs.length, `${name}: no errors ${errs.join(' | ')}`); await p.close();
  }
  await b.close(); process.exit(bad ? 1 : 0);
})();
