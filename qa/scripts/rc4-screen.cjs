// Realism 4 checker: opens stored tournament turns behind a shove and a call on screen, answers, prints prompt and grade.
const { chromium } = require('playwright'); const fs = require('fs');
const L = (f) => JSON.parse(fs.readFileSync(`/tmp/rc4/${f}.json`));
const jobs = [['a', 1, 2, 'Call'], ['a', 8, 1, 'Fold'], ['a', 7, 18, 'Fold'], ['b', 101, 8, 'Call'], ['b', 106, 19, 'All-in l'], ['b', 103, 9, 'Call'], ['c', 201, 16, 'Fold'], ['c', 225, 12, 'Call'], ['c', 206, 18, 'Call'], ['d', 301, 38, 'Fold'], ['post', 5, 0, 'Call'], ['post', 8, 0, 'Fold'], ['post', 37, 0, 'Call']];
(async () => {
  const b = await chromium.launch(); let i = 0;
  for (const [f, s, no, act] of jobs) {
    const x = f === 'post' ? L(f)[s] : L(f).find((q) => q.seed === s && q.no === no);
    const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(60000);
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    await p.addInitScript((r) => { if (!localStorage.getItem('gto.tourneyRun')) localStorage.setItem('gto.tourneyRun', r); }, JSON.stringify(x.state));
    await p.goto('http://localhost:4177');
    await p.locator('nav button, header button', { hasText: /^Chơi$/ }).first().click();
    await p.getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
    const go = p.locator('.dr-spot .dr-actions button:enabled').first();
    const cont = p.locator('main button', { hasText: /Tiếp tục|Chơi tiếp/ }).first();
    await go.or(cont).first().waitFor(); if (await cont.count() && !(await go.count())) await cont.click();
    await go.waitFor();
    const txt = async () => (await p.locator('.dr-spot').innerText()).replace(/\s*\n\s*/g, ' | ');
    console.log(`\n### ${f} ${s} h${no} (engine EV ${x.ev && x.ev.diff.toFixed(2)})\n${await txt()}`);
    const btn = p.locator('.dr-spot .dr-actions button', { hasText: new RegExp('^' + act) });
    await btn.first().click(); await p.locator('.tr-result, .tr-finish').first().waitFor();
    const t = await txt(); console.log(`  >> ${act}: ${t.slice(t.indexOf(' | Call') > 0 ? t.indexOf(' | Call') : 0)}`);
    const fin = p.locator('.tr-finish'); if (await fin.count()) console.log('  FIN', (await fin.innerText()).replace(/\s*\n\s*/g, ' | ').slice(0, 500));
    if ([0, 9, 11].includes(i++)) await p.screenshot({ path: `qa/reports/realism-4/realism-checker/over-${f}-${s}.png` });
    await p.context().close();
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 600)); process.exit(1); });
