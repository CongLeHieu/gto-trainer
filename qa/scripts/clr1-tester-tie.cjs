// CLR-1 tester (B-94): preflop drill, Tự chọn, deep stacks only; hunts for verdicts where the named best is not the top
// EV of the table and checks the tie note. Usage: node qa/scripts/clr1-tester-tie.cjs [baseUrl] (N env = hands)
const { chromium } = require('playwright');
const N = +(process.env.N || 80);
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(process.argv[2] || 'http://localhost:4173/');
  await page.locator('.main-nav button', { hasText: 'Luyện tập' }).click();
  await page.locator('.section-nav').getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForSelector('text=Drill preflop 15–60bb');
  await page.getByLabel('Độ khó').selectOption('custom');
  await page.locator('.dr-config summary').click();
  const stacks = page.locator('.dr-config fieldset', { hasText: 'Stack (bb' }).locator('label');
  for (let i = 0; i < await stacks.count(); i++) {
    const v = +(await stacks.nth(i).textContent()).trim(); const cb = stacks.nth(i).locator('input');
    if ((v >= 35) !== (await cb.isChecked())) await cb.click();
  }
  console.log('config:', (await page.locator('.dr-config summary').textContent()).trim());
  await page.getByRole('button', { name: /Bắt đầu drill|Áp dụng/ }).first().click();
  let ties = 0, bad = 0, chosenTop = 0;
  for (let i = 0; i < N; i++) {
    await page.locator('.pfd-act').first().waitFor({ timeout: 90000 });
    const names = (await page.locator('.pfd-act').allTextContents()).map((t) => t.trim());
    // Fold first (U-2), then alternate with the all-in when offered.
    const k = i % 3 === 2 ? names.findIndex((n) => /^All-in/.test(n)) : 0;
    await page.locator('.pfd-act').nth(k >= 0 ? k : 0).click();
    await page.locator('.dr-feedback').waitFor({ timeout: 10000 });
    const v = (await page.locator('.dr-feedback p[role=status]').innerText()).replace(/\s+/g, ' ');
    const rows = (await page.locator('.dr-feedback tbody tr').allInnerTexts()).map((r) => r.replace(/\t/g, ' '));
    const evs = rows.map((r) => { const m = r.match(/^(\S+)\s+([+−-]?\d+\.\d+)/); return m ? [m[1], +m[2].replace('−', '-')] : null; }).filter(Boolean);
    const best = (v.match(/tốt nhất là (\S+?)[ .—]/) || v.match(/(\S+) là lựa chọn tốt nhất/) || [])[1];
    const max = Math.max(...evs.map((e) => e[1])); const br = evs.find((e) => e[0] === best);
    const note = /coi (hai lựa chọn )?là ngang nhau|EV chênh dưới 0\.01bb/.test(v);
    if (note) { ties++; console.log('TIE:', v, '||', rows.join(' / ')); if (/EV cao nhất bảng/.test(v)) chosenTop++; }
    if (br && br[1] < max - 1e-9 && !note) { bad++; console.log('BAD (best below top, no note):', v, '||', rows.join(' / ')); }
    if (/0\.00bb nhưng|hơn \S+ 0\.00bb|cao hơn 0\.00bb/.test(v)) { bad++; console.log('BAD 0.00 edge:', v); }
    if (/EV mất 0\.00bb/.test(v)) console.log('NOTE loss 0.00 shown:', v);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !document.querySelector('.drill .dr-feedback') && !document.querySelector('.drill .pfd-busy'), null, { timeout: 90000 });
  }
  console.log(`hands ${N}, tie notes ${ties} (chosen top ${chosenTop}), bad ${bad}, page errors ${errors.length}`);
  await b.close();
})();
