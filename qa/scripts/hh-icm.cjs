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
    await p.getByRole('button', { name: 'Đưa vào Kế hoạch luyện' }).click();
    await p.getByText(/Đã đưa \d+ quyết định vào/).waitFor(); await p.getByRole('button', { name: 'Kế hoạch luyện' }).last().click();
    const panel = p.locator('.panel', { has: p.getByRole('heading', { name: 'Hand thật của bạn' }) }); await panel.waitFor();
    ok(/2 quyết định preflop được chấm trong 2 hand/.test(await panel.innerText()), `${name}: kept in the plan`);
    // a repeated mistake becomes a drill
    await p.evaluate(() => {
      const k = 'gto.realHands:anon', r = JSON.parse(localStorage.getItem(k))[0];
      localStorage.setItem(k, JSON.stringify(Array.from({ length: 8 }, (_, i) => ({ ...r, hand_no: `x${i}`, kind: 'vsRaise', band: '25–30bb', action: 'call', best: 'fold', grade: i % 2 ? 'mistake' : 'best', ev_loss_bb: i % 2 ? 0.6 : 0 }))));
      localStorage.removeItem('gto.dailyPlan:anon');
    });
    await p.reload(); await panel.waitFor();
    if (!(await panel.isVisible())) await p.goto(BASE);
    await p.screenshot({ path: `${OUT}/hh-${name}-plan.png`, fullPage: true });
    ok(/4\/8 quyết định lệch hoặc sai/.test(await panel.innerText()), `${name}: the leak is named`);
    ok(/Luyện điểm yếu — Gặp open.*25–30bb/.test(await p.locator('.tp-steps').innerText()), `${name}: its drill leads the plan`);
    await panel.getByRole('button', { name: /^Luyện/ }).click(); await p.locator('.drill').first().waitFor();
    await p.getByText('Luyện điểm yếu').first().waitFor(); ok(true, `${name}: the drill opens`);
    ok(!errs.length, `${name}: no errors ${errs.join(' | ')}`); await p.close();
  }
  await b.close(); process.exit(bad ? 1 : 0);
})();
