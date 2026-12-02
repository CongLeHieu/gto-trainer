// QA B-3 verify: extra browser checks not in b3-fixer-ui.cjs (PKO off after per-seat stacks removed, HU solve survives
// the HU/multi toggle, a fresh solve after Huỷ, 390px layout). Usage: node qa/scripts/b3-verify-extra.cjs <fixtures.json> [baseUrl]
const { chromium } = require('playwright');
const fx = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const BASE = process.argv[3] || 'http://localhost:4173/';
const TAB = 'Push/Fold 8–9 người';
const results = [];
const rec = (n, p, d = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
async function open(browser, settings, vp) {
  const ctx = await browser.newContext(vp ? { viewport: vp } : {});
  if (settings) await ctx.addInitScript((v) => { if (!sessionStorage.getItem('x')) { localStorage.setItem('gto.tournamentSettings:anon', v); sessionStorage.setItem('x', '1'); } }, settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: TAB }).first().click();
  await page.waitForSelector('input[name=pf-stack]');
  return { ctx, page, errors };
}
(async () => {
  const browser = await chromium.launch();
  {
    const { ctx, page, errors } = await open(browser, fx.pko);
    const box = page.getByLabel('Tính bounty PKO');
    await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
    rec('PKO on with settings stacks', await box.isChecked());
    await page.locator('.settings-btn').click();
    const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    const inp = dlg.locator('label.field', { hasText: 'Stack từng ghế' }).locator('input');
    await inp.waitFor();
    await inp.fill('');
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await page.waitForTimeout(500);
    const uni = await page.getByRole('radio', { name: /Mọi người cùng stack/ }).isChecked();
    const setDis = await page.getByRole('radio', { name: /Stack từng ghế/ }).isDisabled();
    rec('stacks removed -> uniform selected, settings radio disabled', uni && setDis, `uniform=${uni} disabled=${setDis}`);
    rec('stacks removed -> PKO off', !(await box.isChecked()));
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.locator('.pf-summary').waitFor({ timeout: 120000 });
    const s = await page.locator('.pf-summary').textContent();
    rec('solve after stack removal uses uniform stacks', /mỗi người/.test(s), s.slice(0, 120));
    await page.reload(); await page.locator('nav button', { hasText: TAB }).first().click();
    await page.waitForSelector('input[name=pf-stack]');
    rec('after reload: PKO still off, uniform', !(await box.isChecked()) && await page.getByRole('radio', { name: /Mọi người cùng stack/ }).isChecked());
    rec('no errors (pko removal)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open(browser, fx.bub);
    // Cancel then fresh solve: no stale result, new solve completes.
    await page.getByRole('radio', { name: /ICM/ }).first().check().catch(() => {});
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await page.waitForTimeout(3000);
    rec('after Huỷ + 3s: no late result appears', (await page.locator('.pf-results').count()) === 0);
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.locator('.pf-summary').waitFor({ timeout: 120000 });
    rec('fresh solve after Huỷ completes', true);
    // HU solve survives toggle + tab switch.
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.getByRole('button', { name: /Nhiều người/ }).click();
    await page.locator('nav button', { hasText: 'Ranges' }).first().click();
    await page.waitForTimeout(200);
    await page.locator('nav button', { hasText: TAB }).first().click();
    rec('multi result kept after HU toggle + tab switch', (await page.locator('.pf-summary').count()) === 1);
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    await page.getByRole('button', { name: 'Solve', exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Solve' && !b.disabled), null, { timeout: 60000 });
    const huTxt = await page.locator('main').innerText();
    rec('HU solve started before toggle shows its result', /SB|BB/.test(huTxt) && (await page.locator('.two-col').count()) > 0);
    rec('no errors (bubble)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open(browser, fx.pko, { width: 390, height: 844 });
    await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.locator('.pf-summary').waitFor({ timeout: 120000 });
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    rec('mobile 390: no horizontal page overflow', ov <= 1, `overflow ${ov}px`);
    await page.screenshot({ path: 'qa/reports/B-3/verify/mobile-390.png', fullPage: true });
    rec('mobile 390: no errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  const f = results.filter((r) => !r.p).length;
  console.log(`${results.length - f}/${results.length} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
