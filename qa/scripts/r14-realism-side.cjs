// A second turn called, then the side pot after the flop, with a reload in the middle; 390px: node qa/scripts/r14-realism-side.cjs <base>
const { chromium } = require('playwright'), scen = JSON.parse(require('fs').readFileSync('/tmp/r14-scen.json', 'utf8'));
(async () => {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 390, height: 844 } }), base = process.argv[2], errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto(base); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  const panel = async () => (await page.locator('.drill .panel').first().innerText()).replace(/\s*\n\s*/g, ' / ');
  const ready = () => page.waitForFunction(() => !document.querySelector('.pfd-busy') && ([...document.querySelectorAll('.drill .panel button:not([disabled])')].some((x) => /^(Fold|Check|Call|All-in|Ván tiếp|Chơi lại)/.test(x.textContent))), null, { timeout: 25000 });
  await open();
  for (const s of scen.filter((x) => /second.*side/.test(x.name))) {
    console.log('\n#####', s.name, '|', s.line);
    await page.evaluate((r) => { localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, s.run);
    await open(); await ready(); await page.locator('.dr-actions button', { hasText: /^Call/ }).click({ timeout: 4000 }); await page.waitForTimeout(150); await ready();
    await page.locator('.dr-actions button', { hasText: /^Call/ }).click({ timeout: 4000 }); await page.waitForTimeout(400);
    for (let k = 0; k < 6; k++) {
      await ready().catch(() => console.log('not ready')); const t = await panel(); console.log(`-- ${k}:`, t.slice(t.indexOf('người · ') > 0 ? 200 : 0, 1700));
      if (/Ván tiếp|Chơi lại/.test(t)) break;
      if (k === 0) { await page.screenshot({ path: '/tmp/r14-side.png', fullPage: true }); await open(); await page.waitForTimeout(300); await ready(); const u = await panel(); console.log('   reload same:', u === t, u === t ? '' : u.slice(0, 900)); }
      await page.locator('.drill .panel button:not([disabled])', { hasText: k === 1 ? /^(Check|Call)/ : /^(Check|Call)/ }).first().click({ timeout: 4000 }); await page.waitForTimeout(300);
    }
  }
  console.log({ errors }); await b.close();
})();
