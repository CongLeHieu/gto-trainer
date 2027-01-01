// CLR-1 browser checks (B-105): Preflop Study 15–60bb answers first. Usage: node qa/scripts/clr1-check.cjs [baseUrl]
// Expects `npx vite preview --bypass-lock --port 4173` (or pass another base URL). First visit at 1280x800 and 390x844:
// the grid starts above y 800 / 1,300, "Vì sao xấp xỉ?" is closed and after the results, the warning's "Vì sao?" opens it.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
let failed = 0;
const rec = (name, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch();
  for (const [w, h, maxY] of [[1280, 800, 800], [390, 844, 1300]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
    await page.locator('.section-nav').getByRole('button', { name: 'Lời giải', exact: true }).click();
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
    const top = await page.locator('.pf-grid').evaluate((g) => g.getBoundingClientRect().top + window.scrollY);
    rec(`${w}x${h}: grid starts above y ${maxY}`, top < maxY, `y ${Math.round(top)}`);
    const why = page.locator('details#pfs-why');
    rec(`${w}x${h}: "Vì sao xấp xỉ?" closed, teaser in the summary`, !(await why.evaluate((d) => d.open))
      && /^Vì sao xấp xỉ\? — postflop ước lượng, một người theo, chipEV$/.test((await why.locator('summary').textContent()).trim()));
    rec(`${w}x${h}: panel after the results`, await page.evaluate(() => {
      const r = document.querySelector('.pfs-results'), d = document.getElementById('pfs-why');
      return !!r && !!d && !!(r.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
    rec(`${w}x${h}: no backlog IDs in the panel`, !/\bB-\d+/.test(await why.textContent()));
    await page.locator('.pfs-results .pf-model-note button', { hasText: 'Vì sao?' }).click();
    await page.waitForTimeout(400);
    const box = await why.boundingBox();
    rec(`${w}x${h}: the warning's "Vì sao?" opens and scrolls to the panel`, (await why.evaluate((d) => d.open)) && box && box.y < h && box.y + box.height > 0);
    rec(`${w}x${h}: no page errors`, errors.length === 0, errors.join(' | '));
    await page.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
