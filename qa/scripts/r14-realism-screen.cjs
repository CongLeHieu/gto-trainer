// The deals of r14-realism-find.mts on screen: node qa/scripts/r14-realism-screen.cjs <base> <width> <name filter> <second answer: Call|Fold|All-in lại> [reload] [leave]
const { chromium } = require('playwright'), scen = JSON.parse(require('fs').readFileSync('/tmp/r14-scen.json', 'utf8'));
const [base, width, filter, second, ...flags] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: +width, height: 844 } }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto(base); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  const ready = () => page.waitForFunction(() => !document.querySelector('.pfd-busy') && (document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || document.querySelector('.rt-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp'))), null, { timeout: 15000 });
  const show = async (t) => { const o = await page.evaluate(() => { const r = (x) => x && x.getBoundingClientRect(), nav = document.querySelector('nav'); return { text: [...document.querySelectorAll('.tr-finish, .dr-spot')].map((x) => x.innerText.replace(/\s*\n\s*/g, ' / ')).join(' || '), btns: [...document.querySelectorAll('.dr-actions button')].map((x) => x.innerText + ' y' + Math.round(r(x).bottom)), side: document.documentElement.scrollWidth - innerWidth }; }); console.log(`-- ${t}\n${o.text}\n   buttons ${o.btns.join(' ; ')} overflow ${o.side}`); };
  await open();
  for (const s of scen.filter((x) => new RegExp(filter).test(x.name))) {
    console.log(`\n##### ${s.name} | ${s.line}`);
    await page.evaluate((r) => { localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, s.run);
    await open(); await ready(); await show('first question');
    await page.locator('.dr-actions button', { hasText: /^Call/ }).click({ timeout: 4000 }); await page.waitForTimeout(150); await ready(); await show('after Call');
    if (!s.name.includes('second')) { await page.screenshot({ path: `/tmp/r14-${s.name.replace(/\W/g, '_')}.png`, fullPage: true }); continue; }
    await page.screenshot({ path: `/tmp/r14-${s.name.replace(/\W/g, '_')}.png` });
    if (flags.includes('reload')) { const q = await page.locator('.dr-prompt').innerText(); await open(); await ready(); console.log('reload keeps the question:', q === await page.locator('.dr-prompt').innerText()); }
    if (flags.includes('leave')) { const q = await page.locator('.dr-prompt').innerText(); await page.getByRole('button', { name: 'Tra cứu', exact: true }).or(page.getByRole('link', { name: 'Tra cứu', exact: true })).first().click(); await page.waitForTimeout(300); await page.goBack(); await ready(); console.log('leaving keeps the question:', q === await page.locator('.dr-prompt').innerText().catch(() => 'none')); }
    await page.locator('.dr-actions button', { hasText: new RegExp('^' + second) }).first().click(); await page.waitForTimeout(200);
    await ready(); await page.waitForTimeout(300); await show('after ' + second);
    await page.screenshot({ path: `/tmp/r14-${s.name.replace(/\W/g, '_')}-end.png`, fullPage: true });
  }
  console.log({ errors }); await b.close();
})();
