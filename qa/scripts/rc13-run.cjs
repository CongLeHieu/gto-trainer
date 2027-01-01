// Realism 13: "Chơi cả giải" with a short table, hands played on screen. node rc13-run.cjs <bb> <hands>  (own browser)
const { chromium } = require('playwright'); const [bb = '4', hands = '8'] = process.argv.slice(2);
(async () => { const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 900 } }), errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text())); page.setDefaultTimeout(20000);
  const txt = (s) => s.replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' ');
  const open = async () => { await page.goto('http://localhost:4173/'); await page.getByRole('button', { name: 'Chơi', exact: true }).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); await page.waitForTimeout(900); };
  await open(); await page.locator('.tr-run-config select').first().selectOption('mid'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1500);
  await page.evaluate((bb) => { const r = JSON.parse(localStorage.getItem('gto.tourneyRun')); console.log(Object.keys(r)); r.seats.forEach((x, i) => { if (x) x.chips = (bb + (i % 3)) * r.bb; }); localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, +bb); await open();
  for (let k = 1; k <= +hands; k++) { const t0 = Date.now();
    await page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled), null, { timeout: 60000 });
    if (await page.locator('.tr-finish').count()) { console.log('finish', txt(await page.locator('.tr-finish').innerText())); break; }
    const acts = page.locator('.dr-actions button:not([disabled])').filter({ hasNotText: 'Ván tiếp' }); const names = await acts.allInnerTexts();
    if (names.some((x) => /Fold/.test(x))) { console.log(`\n${k} wait ${Date.now() - t0}`, txt(await page.locator('.dr-spot').first().innerText()).slice(0, 1100)); await acts.nth(k % 3 === 0 ? names.length - 1 : 0).click(); await page.waitForTimeout(6000); console.log('  =>', txt(await page.locator('.dr-spot').first().innerText()).slice(-900)); if (k === 1) await page.screenshot({ path: '/tmp/rc13-run.png' }); } else console.log(`\n${k} no turn`);
    const nx = page.getByRole('button', { name: /^Ván tiếp/ }); if (await nx.count()) await nx.first().click().catch((e) => console.log('next', e.message.split('\n')[0])); await page.waitForTimeout(500); }
  console.log(errs); await b.close(); })().catch((e) => { console.error(e.message.slice(0, 500)); process.exit(1); });
