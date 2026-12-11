// FIX-3 (B-71 copy pass) browser checks: nav names (AC 3), no "Solve" button and "Giải" solve buttons (AC 4), glossary
// spot names and no old copy in the rendered views (AC 6), one "xấp xỉ" per view (AC 8), shove titles (AC 9).
// Usage: node qa/scripts/fix3-tester.cjs [baseUrl]   (default http://localhost:4177/)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4177/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const OLD = ['Facing', 'Call vs shove', 'Gặp open all-in', 'tất tay', '8–9 người'];
// Exempt data-dependent notes (merged ICM field, site presets): removed before counting "xấp xỉ".
const EXEMPT = [/Field đã đơn giản hoá[^.]*— xấp xỉ\./g, /ICM: field đã đơn giản hoá \(xấp xỉ\)\./g];
const approxCount = (text) => (EXEMPT.reduce((t, re) => t.replace(re, ''), text).match(/xấp xỉ/g) || []).length;
const mainText = (page) => page.locator('main').innerText();

async function checkView(page, label) {
  const t = await mainText(page);
  rec(`${label}: "xấp xỉ" exactly once`, approxCount(t) === 1, `count ${approxCount(t)}`);
  const old = OLD.filter((s) => t.includes(s));
  rec(`${label}: no old copy`, old.length === 0, old.join(', '));
  rec(`${label}: no "Solve" button`, (await page.getByRole('button', { name: 'Solve' }).count()) === 0);
  return t;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');

  // AC 3: nav names.
  const nav = (await page.locator('nav[aria-label="Mục chính"] button').allTextContents()).join(' · ');
  rec('AC3 nav reads "Trainer · Study · Ranges · Equity · Push/Fold · ICM"', nav === 'Trainer · Study · Ranges · Equity · Push/Fold · ICM', nav);

  // Trainer default state: old copy absent, drill node labels are the glossary terms.
  {
    await page.locator('.dr-config summary').click().catch(() => {});
    const t = await mainText(page);
    rec('Trainer: no old copy', OLD.every((s) => !t.includes(s)), OLD.filter((s) => t.includes(s)).join(', '));
    rec('Trainer: drill node checkboxes use the glossary', (await page.getByLabel('Open shove (được fold tới)').count()) === 1
      && (await page.getByLabel('Gặp shove (call / fold)').count()) === 1);
    rec('Trainer: no "Solve" button', (await page.getByRole('button', { name: 'Solve' }).count()) === 0);
  }

  // Ranges: renamed text-box buttons and headings.
  {
    await tab(page, 'Ranges');
    const names = await Promise.all(['Text → lưới', 'Lưới → text', 'Xoá lưới'].map((n) => page.getByRole('button', { name: n, exact: true }).count()));
    rec('Ranges: Text → lưới / Lưới → text / Xoá lưới buttons', names.every((c) => c === 1), names.join());
    const h3 = (await page.locator('main h3').allTextContents()).join(' | ');
    rec('Ranges: headings "Cọ tô" and "Range dạng text"', /Cọ tô/.test(h3) && /Range dạng text/.test(h3) && !/Brush|Import/.test(h3), h3);
  }

  // Push/Fold: Nhiều người, Heads-up, Nash chart.
  await tab(page, 'Push/Fold');
  {
    await page.getByRole('button', { name: /^Nhiều người/ }).click();
    await page.getByRole('button', { name: /^(Giải|Đang giải…)$/ }).first().waitFor();
    rec('Push/Fold multi: solve button reads "Giải"', (await page.getByRole('button', { name: /^(Giải|Đang giải…)$/ }).count()) === 1);
    await checkView(page, 'Push/Fold multi');
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    rec('Push/Fold HU: solve button reads "Giải"', (await page.getByRole('button', { name: /^(Giải|Đang giải…)$/ }).count()) === 1);
    const hu = await checkView(page, 'Push/Fold HU');
    rec('Push/Fold HU: "SB shove hoặc fold"', /SB shove hoặc fold/.test(hu));
    await page.getByRole('button', { name: 'Nash chart' }).click();
    await page.locator('h3.nc-title').waitFor({ timeout: 60000 });
    await checkView(page, 'Push/Fold Nash chart');
    rec('Nash chart: radios use the glossary', (await page.getByLabel('Open shove (được fold tới)').count()) === 1
      && (await page.getByLabel('Gặp shove (call / fold)').count()) === 1);
    await page.getByLabel('Gặp shove (call / fold)').check();
    await page.waitForFunction(() => /call vs/.test(document.querySelector('h3.nc-title')?.textContent || ''), null, { timeout: 60000 });
    const title = await page.locator('h3.nc-title').textContent();
    rec('AC9 Nash chart call title "BB call vs {pos} shove"', /^BB call vs \S+ shove/.test(title), title);
  }

  // Study: push/fold ≤ 20bb and Preflop 15–60bb.
  await tab(page, 'Study');
  {
    await page.getByRole('button', { name: 'Push/fold ≤ 20bb', exact: true }).click();
    await page.locator('h3', { hasText: 'Giả định' }).waitFor();
    await checkView(page, 'Study push/fold');
    rec('Study push/fold: spot radios use the glossary', (await page.getByRole('radio', { name: 'Open shove (được fold tới)' }).count()) === 1
      && (await page.getByRole('radio', { name: 'Gặp shove (call / fold)' }).count()) === 1);
    await page.getByRole('radio', { name: 'Gặp shove (call / fold)' }).check();
    rec('Study push/fold: "Người shove" label', (await page.locator('label', { hasText: 'Người shove' }).count()) >= 1
      && !(await mainText(page)).includes('vs shove từ'));

    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.locator('.pf-grid .pf-cell').first().waitFor({ timeout: 120000 });
    await checkView(page, 'Study preflop');
    const radios = await page.locator('.pfs-spot input[type=radio]').evaluateAll((xs) => xs.map((x) => x.closest('label')?.textContent?.trim()));
    rec('Preflop: spot names Open (RFI) / Gặp open raise / Gặp shove', ['Open (RFI)', 'Gặp open raise', 'Gặp shove'].every((n) => radios.includes(n)), radios.join(' | '));
    rec('Preflop: one exact "Giải" button at most, "Stack khác" reads "Giải stack này"', (await page.getByRole('button', { name: 'Giải', exact: true }).count()) <= 1
      && (await page.getByRole('button', { name: 'Giải stack này', exact: true }).count()) === 1);
    await page.getByRole('radio', { name: 'Gặp shove' }).check();
    await page.waitForFunction(() => / vs \S+ shove — /.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 120000 });
    const t = (await page.locator('h3.pf-title').textContent()).trim();
    rec('AC9 preflop facing-shove title "{hero} vs {opener} shove — {S}bb — chipEV"', /^\S+ vs \S+ shove — [\d.]+bb — chipEV/.test(t), t);
  }

  // AC 3 at 390 px: the active Push/Fold tab stays in view of the nav strip.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    mp.on('pageerror', (e) => errors.push('pageerror (phone): ' + e.message));
    await mp.goto(BASE);
    await mp.waitForSelector('nav button');
    for (const name of ['Push/Fold', 'ICM']) {
      await tab(mp, name);
      await mp.waitForTimeout(400);
      const box = await mp.evaluate((n) => {
        const nav = document.querySelector('nav[aria-label="Mục chính"]');
        const b = [...nav.querySelectorAll('button')].find((x) => x.textContent === n);
        const r = b.getBoundingClientRect(), s = nav.getBoundingClientRect();
        return { inView: r.left >= s.left - 1 && r.right <= s.right + 1, sw: document.documentElement.scrollWidth };
      }, name);
      rec(`390px: active "${name}" tab in view, no page overflow`, box.inView && box.sw <= 390, JSON.stringify(box));
    }
    await ctx.close();
  }

  rec('no page / console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
