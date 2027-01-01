// One action by hand on the run table opened with table.cjs, and what the screen shows right after and when it is his turn again.
//   TABLE_PORT=9377 node qa/scripts/realism9-hand.cjs "<button>" | =<size> | reload | start <start> <avg> | look
const { chromium } = require('playwright');
const [cmd, a, c] = process.argv.slice(2);
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`), p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
  const size = require('fs').readFileSync(require('path').join(require('os').tmpdir(), `table-${process.env.TABLE_PORT}`, 'size.json'), 'utf8');
  await p.setViewportSize(JSON.parse(size)); p.setDefaultTimeout(6000);
  p.on('dialog', (d) => d.accept());
  const text = () => p.evaluate(() => { const t = document.querySelector('main').innerText.replace(/\n{2,}/g, '\n'), i = t.indexOf('\nVán '), j = t.indexOf('\nGiải này'), d = t.indexOf('\nDiễn biến'), e = t.indexOf('\nBỏ giải'), one = (x) => x.replace(/\n/g, ' · '); return one(t.slice(Math.max(0, i), j < 0 ? undefined : j)) ; });
  const btns = () => p.locator('.dr-actions button:visible').allInnerTexts().then((x) => x.map((y) => y.replace(/\s+/g, ' ')).join(' | '));
  const t0 = Date.now();
  if (cmd === 'start') { const s = p.locator('.tr-run-config select'); await s.nth(0).selectOption(a); await s.nth(1).selectOption(c); await p.getByRole('button', { name: 'Bắt đầu giải' }).click(); }
  else if (cmd === 'reload') { await p.reload(); await p.waitForTimeout(600); for (const t of ['Chơi', 'Chơi cả giải']) if (!(await p.locator('.rt-table').count())) { await p.getByRole('button', { name: t, exact: true }).first().click(); await p.waitForTimeout(300); } }
  else if (cmd[0] === '=') { await p.locator('main input[type=number]:visible, main input[inputmode=decimal]:visible').first().fill(cmd.slice(1)); await p.locator('main button:visible').filter({ hasText: /^(Raise lên|Bet|Raise|Đặt)/ }).last().click(); }
  else if (cmd !== 'look') await p.locator('main button:visible').filter({ hasText: cmd }).first().click();
  let seen = '';
  for (;;) {
    await p.waitForTimeout(150);
    const ready = await p.evaluate(() => !!document.querySelector('.rt-table .dr-actions button:not([disabled])') || !!document.querySelector('.tr-finish,[role=alert]') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled));
    const t = await text();
    if (ready || Date.now() - t0 > 60000) { console.log(`READY ${((Date.now() - t0) / 1000).toFixed(1)}s ${t}\n   BTN ${await btns()}`); break; }
    const w = (t.match(/(Đang|Đối thủ đang|Bạn chọn)[^·]*/) ?? [''])[0];
    if (w !== seen) { seen = w; console.log(`  ..${((Date.now() - t0) / 1000).toFixed(1)}s ${t.slice(t.indexOf('Pot '))}`); }
  }
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
