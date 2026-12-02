// QA B-5 fixer: browser checks of the fixes. Usage: node qa/scripts/fx-B5-ui.cjs [baseUrl] (vite preview on :4173).
//  - R-1 / P-2: a call node behind a forced caller shows "không thể xảy ra" instead of a grid;
//  - F-2 / F-3: changing the node while the game is solving does not restart the worker (the new node is a cache hit);
//  - R-5: "Theo thiết lập" names the solved seat and switching Open → Facing → Open keeps the settings hero;
//  - P-1: hatched "≈ hoà EV" cells; P-6: responder selector at open nodes; R-4: effective stack of an open node.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 400) : ''}`);
};
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field').first().waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select, textarea').first();
const idle = (page) => page.waitForFunction(
  () => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn') && !!document.querySelector('.st-title'),
  null, { timeout: 180000 });
const title = async (page) => (await page.locator('h3.st-title').textContent()).trim();
const heroSel = (page) => page.getByLabel('Vị trí hero');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(BASE);
    await tab(page, 'Study');
    await page.waitForSelector('.st-grid', { timeout: 60000 });
    await idle(page);
    const opt0 = await heroSel(page).locator('option').first().textContent();
    rec('R-5: "Theo thiết lập" names the seat and its position', /Theo thiết lập \(ghế \d+: [A-Z+0-9]+\)/.test(opt0), opt0);
    await page.getByRole('radio', { name: /Facing shove/ }).check();
    await idle(page);
    const tCall = await title(page);
    await page.getByRole('radio', { name: /Open shove/ }).check();
    await idle(page);
    rec('R-5: Open → Facing → Open keeps the settings hero (no drift to the SB)', (await heroSel(page).inputValue()) === 'settings' && /^BTN shove/.test(await title(page)), `${tCall} | ${await title(page)}`);
    const hatched = await page.locator('.st-grid .st-cell[aria-label$="≈ hoà EV"]').count();
    rec('P-1: some hatched "≈ hoà EV" cells, far fewer than 169', hatched > 0 && hatched < 20, String(hatched));
    await page.locator('.st-villain summary').click();
    const sel = page.getByLabel('Người call');
    const resp = await sel.locator('option').allTextContents();
    rec('P-6: open node villain view offers every responder', resp.join(',') === 'SB,BB', resp.join(','));
    await sel.selectOption({ label: 'SB' });
    rec('P-6: picking the SB shows the SB call range', /SB call vs BTN shove — [\d.]+%/.test(await page.locator('.st-villain summary').textContent()));

    // R-4 + R-1: per-seat stacks (button seat 1: SB = seat 2 all-in on his 0.5bb blind).
    await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill('20, 0.5, 25, 10, 10, 10, 10, 10'); });
    await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
    await heroSel(page).selectOption({ label: 'BTN' });
    await idle(page);
    const eff = await page.locator('.study-spot').getByText(/stack hiệu dụng/).textContent();
    rec('R-4: open node effective stack = min(hero, biggest stack behind) = 20bb', /stack hiệu dụng 20bb/.test(eff), eff);
    rec('per-seat stacks > 20bb: warning shown', (await page.locator('.study-spot .warn').filter({ hasText: /trên 20bb/ }).count()) === 1);
    await page.getByRole('radio', { name: /Facing shove/ }).check();
    await heroSel(page).selectOption({ label: 'BB' });
    await page.getByLabel('Người shove').selectOption({ label: 'BTN' });
    await idle(page);
    const rare = await page.locator('.st-rare').count();
    rec('R-1: BB vs BTN behind a forced SB: "không thể xảy ra", no grid, no borderline list', rare === 1 && (await page.locator('.st-grid').count()) === 0
      && (await page.locator('.st-borderline').count()) === 0 && /không thể xảy ra/.test(await page.locator('.st-rare').textContent()), await title(page));
    await page.getByLabel('Người shove').selectOption({ label: 'SB' });
    await idle(page);
    rec('R-1: BB vs SB is a normal node again', (await page.locator('.st-rare').count()) === 0 && (await page.locator('.st-grid').count()) === 1);
    await settings(page, async (d) => { await field(d, 'Stack từng ghế').fill(''); });
    await idle(page);

    // F-2 / F-3: ICM 9-max solve; switch the node while it runs → the queued node is answered from the cache.
    await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('9'); });
    await page.getByLabel('Mô hình EV').selectOption('icm');
    await idle(page);
    await page.locator('#st-uniform').evaluate((el) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(el, '13.5');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('.study-spot [role=status]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    await page.getByLabel('Người shove').selectOption({ label: 'CO' });
    const t0 = Date.now();
    await idle(page);
    const foot = await page.locator('.study-results > p.small.muted').last().textContent();
    rec('F-3: node switched during the solve → answered from the worker cache (no restart)', /BB call vs CO/.test(await title(page)) && /\(cache\)/.test(foot), `${Date.now() - t0} ms | ${await title(page)} | ${foot}`);
    rec('no page errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    rec('script crashed', false, e.message);
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
