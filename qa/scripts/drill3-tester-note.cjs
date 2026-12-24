// DRILL-3 T-1 repro: the "drill chơi bàn N người" note vs the table sizes dealt, for fields where the players left span several sizes.
// Usage: node qa/scripts/drill3-tester-note.cjs <settings.json: {name: SettingsEnvelope}> (vite preview on 4173)
const { chromium } = require('playwright');
const S = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
(async () => {
  const b = await chromium.launch();
  for (const [name, stage, ts] of [['freezeout100', 'itm', 8], ['freezeout18', 'mid', 6], ['freezeout100', 'bubble', 8]]) {
    const c = await b.newContext(); await c.addInitScript((s) => localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify(s)), S[name]);
    const p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto('http://localhost:4173/'); await p.locator('.dr-start').waitFor(); await p.getByLabel('Độ khó').selectOption('custom');
    if (!await p.getByLabel('Giai đoạn').isVisible()) await p.locator('.dr-config summary').click();
    await p.getByLabel('Giai đoạn').selectOption(stage); await p.getByLabel('Số ghế').selectOption(String(ts));
    const note = (await p.locator('.dr-config p.muted.small').allTextContents()).filter((x) => /còn/.test(x));
    await p.evaluate(() => document.activeElement.blur()); await p.locator('.dr-start').click(); const got = [];
    for (let i = 0; i < 12; i++) {
      await p.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback'), null, { timeout: 60000 });
      got.push(`${await p.locator('.dr-seat').count()}-h/${((await p.locator('.dr-summary').textContent()).match(/còn (\d+)/) || [])[1]} left`);
      await p.waitForTimeout(300); await p.keyboard.press('f'); await p.locator('.dr-feedback').waitFor(); await p.keyboard.press(' ');
    }
    console.log(name, stage, `${ts}-max | note: ${note.join(' / ') || '(none)'} | dealt: ${[...new Set(got)].join(', ')} | errors ${errs.length} ${errs.join()}`);
    await c.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
