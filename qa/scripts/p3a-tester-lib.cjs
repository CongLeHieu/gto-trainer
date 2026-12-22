// Shared helpers for the P3-1a tester exploration scripts. Usage: required by p3a-tester-*.cjs.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 300) : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${detail}`);

async function open(viewport = { width: 1280, height: 1000 }) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  return { browser, page };
}

/** Edit settings via the drawer. o: { table, event, ante, anteAmt, stage, open, sb, hero, button } */
async function setSettings(page, o) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const field = (t) => d.locator('label.field', { hasText: t });
  if (o.table !== undefined) await field('Số ghế mỗi bàn').locator('select').selectOption(String(o.table));
  if (o.event !== undefined) await field('Loại giải').locator('select').selectOption(o.event);
  if (o.ante !== undefined) await d.locator('label.field').filter({ has: page.locator('select') }).filter({ hasText: /^Ante/ }).locator('select').selectOption(o.ante);
  if (o.anteAmt !== undefined) await field('Mức ante (bb)').locator('input').fill(String(o.anteAmt));
  if (o.stage !== undefined) await field('Giai đoạn').locator('select').selectOption(o.stage);
  if (o.open !== undefined) await field('Open size (bb)').locator('input').fill(String(o.open));
  if (o.sb !== undefined) await d.locator('label.field').filter({ hasText: /^SB/ }).locator('select').selectOption(o.sb);
  if (o.hero !== undefined) await field('Ghế của bạn (hero)').locator('input').fill(String(o.hero));
  if (o.button !== undefined) await field('Ghế button').locator('input').fill(String(o.button));
  const save = d.getByRole('button', { name: 'Lưu' });
  if (await save.isDisabled()) {
    const errs = await d.locator('.settings-errors').textContent().catch(() => '');
    await d.getByRole('button', { name: 'Huỷ' }).click();
    throw new Error('settings invalid: ' + errs);
  }
  await save.click();
  await d.waitFor({ state: 'detached' });
}

async function gotoPreflop(page) {
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.locator('.pfs-spot').waitFor({ timeout: 30000 });
}

/** Waits until no solve is running and a (fresh) result is shown or a rare / error message. */
async function idle(page, timeout = 120000) {
  await page.waitForTimeout(50);
  await page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]')
    && ((document.querySelector('.pfs-results') && !document.querySelector('.pfs-results > .warn')) || document.querySelector('.pfs-spot .error')), null, { timeout });
}
// The node title without the P3-1b source badge (.pf-source "Dữ liệu tính sẵn" / "Giải trực tiếp", B-85).
const title = async (page) => ((await page.locator('h3.pf-title').evaluate((h) => {
  const c = h.cloneNode(true);
  c.querySelectorAll('.pf-source').forEach((b) => b.remove());
  return c.textContent;
}).catch(() => '')) || '').replace(/\s*xấp xỉ\s*$/, '').trim();
const text = async (page, sel) => ((await page.locator(sel).first().textContent({ timeout: 2000 }).catch(() => '')) || '').trim();
const quick = (page, s) => page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: String(s), exact: true }).click();
/**
 * Sets the stack of the spot (B-85: the P3-1b controls). A quick stack → its button; otherwise on the shipped grid
 * "Stack khác" + Enter (the snapping slider only holds the grid stacks), off the grid the 15..60 slider.
 */
async function setStack(page, s) {
  // = PF_QUICK_STACKS (src/lib/preflopStudy.ts)
  if ([15, 20, 25, 30, 40, 50, 60].includes(+s))
    return quick(page, s);
  const other = page.getByLabel('Stack khác (bb)');
  if (await other.count()) { await other.fill(String(s)); return other.press('Enter'); }
  return page.locator('#pfs-stack').fill(String(s));
}
/** The stack shown by the controls ("Stack mỗi người: X bb"), e.g. "57". */
const stackShown = async (page) => ((await page.locator('label[for=pfs-stack] b').textContent()) || '').replace(/\s*bb$/, '').trim();
const options = (page, label) => page.getByLabel(label).locator('option').allTextContents();

function finish(browser, outFile) {
  rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (outFile) require('fs').writeFileSync(outFile, JSON.stringify({ results, errors }, null, 2));
  return browser.close().then(() => { process.exitCode = failed.length ? 1 : 0; });
}

module.exports = { BASE, results, errors, rec, info, open, setSettings, gotoPreflop, idle, title, text, quick, setStack, stackShown, options, finish };
