// B-66 tester probe: the ICM-only terms (drill "% pool" / "bb tương đương", Study "Risk premium" in So sánh chipEV ↔ ICM).
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = []; p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('nav button');
  await p.selectOption('select[aria-label="Độ khó"]', 'custom');
  await p.locator('summary', { hasText: 'Cấu hình' }).first().click().catch(() => {});
  await p.selectOption('select[aria-label="Giai đoạn"]', 'bubble');
  await p.selectOption('select[aria-label="Mô hình EV"]', 'icm');
  console.log('selects', await p.evaluate(() => ['Giai đoạn', 'Mô hình EV'].map((l) => document.querySelector(`select[aria-label="${l}"]`).value)));
  await p.locator('button.dr-start').click();
  await p.waitForSelector('.dr-spot', { timeout: 60000 });
  await p.locator('body').click({ position: { x: 3, y: 3 } });
  await p.keyboard.press('KeyF');
  await p.waitForSelector('.dr-feedback', { timeout: 30000 });
  const terms = await p.locator('button.term').allTextContents();
  console.log('drill terms', terms);
  const check = async (name, title) => {
    const t = p.locator('button.term', { hasText: name }).first();
    await t.scrollIntoViewIfNeeded(); await p.waitForTimeout(250); await t.click();
    await p.locator('.term-pop p').waitFor({ timeout: 5000 });
    const got = await p.locator('#term-pop-t').textContent();
    console.log(got === title ? 'PASS' : 'FAIL', name, '->', got);
    await p.keyboard.press('Escape');
  };
  if (terms.includes('% pool')) await check('% pool', '% pool');
  if (terms.includes('bb tương đương')) await check('bb tương đương', 'bb tương đương');
  // Is the feedback an aria-live region? The term button inside it.
  console.log('feedback live', await p.evaluate(() => { const t = [...document.querySelectorAll('button.term')].find((x) => x.textContent === 'bb tương đương'); return t ? t.closest('[aria-live]')?.getAttribute('aria-live') ?? null : 'no term'; }));
  await p.locator('nav button', { hasText: 'Study' }).click();
  await p.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
  await p.locator('button.term', { hasText: 'Risk premium' }).first().waitFor({ timeout: 180000 }).catch(() => {});
  const st = await p.locator('button.term').allTextContents();
  console.log('study compare terms', st);
  if (st.includes('Risk premium')) { await check('Risk premium', 'Risk premium'); await check('Bubble factor', 'Bubble factor'); }
  console.log('errors', errs);
  await b.close();
})();
