// P3-1a tester: every table size × ante type × open size at several stacks (RFI default hero), hero / opener lists.
// Usage: node qa/scripts/p3a-tester-matrix.cjs [baseUrl]
const L = require('./p3a-tester-lib.cjs');
const { rec, info } = L;
(async () => {
  const { browser, page } = await L.open();
  await L.gotoPreflop(page);
  await L.idle(page);
  for (const n of [2, 6, 7, 8, 9]) {
    for (const [ante, amt] of [['bb', 1], ['classic', 0.125], ['none', undefined]]) {
      for (const open of (n === 8 && ante === 'bb') || n === 2 ? [2, 2.2, 2.5] : [2.2]) {
        await L.setSettings(page, { table: n, ante, anteAmt: amt, open });
        await page.getByRole('radio', { name: 'Open (RFI)' }).check();
        const t0 = Date.now();
        await L.idle(page);
        const ms = Date.now() - t0;
        const tag = `${n}-max ${ante} open ${open}`;
        const set = await L.text(page, '.pf-settings');
        const anteTxt = ante === 'bb' ? 'BB ante 1bb' : ante === 'classic' ? 'Ante cổ điển' : 'Không ante';
        const openTxt = `open ${open}bb` + (n >= 3 ? ` · SB open ${+(open + 1).toFixed(2)}bb (chỉ raise)` : ' (SB/BTN)');
        rec(`${tag}: settings line`, set.includes(n === 2 ? 'Heads-up' : `${n}-max`) && set.includes(anteTxt) && set.includes(openTxt), set);
        const heroes = await L.options(page, 'Vị trí hero');
        const cells = await page.locator('.pf-grid .pf-cell').count();
        const t = await L.title(page);
        const lg = await L.text(page, '.pf-legend');
        const foot = await L.text(page, '.pf-footer');
        const sum = await L.text(page, '.pf-summary');
        rec(`${tag}: RFI 169 cells, title, legend Raise ${open}bb`, cells === 169 && / open \(RFI\) — 25bb — chipEV$/.test(t) && lg.includes(`Raise ${open}bb`) || (lg.includes('Raise') && /SB/.test(t)), `${t} | ${lg} | ${ms}ms`);
        rec(`${tag}: converged`, !/chưa đạt/.test(foot), foot);
        const m = sum.match(/\((\d+)\/1326 combo\)/);
        info(`${tag}`, `${t} | ${sum} | heroes ${heroes.join(',')} | ${foot}`);
        if (open === 2.2 || n === 2) {
          // RFI hero list = UTG..SB (n-1 entries); facing hero list = 2nd..BB
          rec(`${tag}: RFI hero list has n-1 entries ending SB`, heroes.length === n - 1 && (n === 2 ? true : heroes[heroes.length - 1] === 'SB'), heroes.join(','));
          await page.getByRole('radio', { name: 'Gặp open raise' }).check();
          const fh = await L.options(page, 'Vị trí hero');
          rec(`${tag}: facing hero list has n-1 entries ending BB`, fh.length === n - 1 && fh[fh.length - 1] === 'BB', fh.join(','));
          await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
          const op = await L.options(page, 'Người open');
          rec(`${tag}: BB opener list = every seat before BB`, op.length === n - 1, op.join(','));
          await L.idle(page);
          const tt = await L.title(page);
          const exp = n === 2 ? /^BB vs (SB|BTN|SB\/BTN) open/ : /^BB vs BTN open/;
          rec(`${tag}: facing raise default opener for BB`, exp.test(tt), tt);
          const lg2 = await L.text(page, '.pf-legend');
          rec(`${tag}: BB legend has Call + All-in at 25bb (3-bet only when ≤ 1/3 stack)`, /Call/.test(lg2) && /All-in/.test(lg2), lg2);
        }
      }
    }
  }
  await L.finish(browser, __dirname + '/p3a-tester-matrix-results.json');
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
