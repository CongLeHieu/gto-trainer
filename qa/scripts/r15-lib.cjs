// Helpers of the realism-15 checks (r15-*.cjs).
const { chromium } = require('playwright');
const KEY = 'gto.drillHistory:anon';
exports.KEY = KEY;
exports.open = async (width = 390, storage = null, clock = null) => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (clock) await page.clock.install({ time: clock });
  const url = process.env.URL || 'http://localhost:4173';
  await page.goto(url);
  if (storage) { await page.evaluate((s) => { localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage); await page.goto('about:blank'); await page.goto(url); }
  await page.waitForTimeout(500);
  const skip = page.getByRole('button', { name: 'Bỏ qua', exact: true }); if (await skip.count()) await skip.first().click();
  const nav = (name) => page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true })).first().click();
  const t = async (sel) => (await page.locator(sel).allInnerTexts()).join(' || ').replace(/\s+/g, ' ');
  const ready = () => page.locator('.dr-actions button:not([disabled])').first().waitFor({ timeout: 60000 });
  const ask = async () => { await ready(); await page.waitForTimeout(150); return { spot: await t('.dr-spot'), prompt: await t('.dr-prompt'), buttons: await t('.dr-actions button') }; };
  const bar = async () => (await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.children.length < 6 && /^(Ôn|Luyện điểm yếu).*\d+\/\d+/.test(e.textContent.trim())).map((e) => e.textContent.trim())[0] ?? 'no bar'));
  const plan = async () => { await nav('Hôm nay'); await page.waitForTimeout(1200); return page.locator('li, tr, .tp-step').filter({ hasText: 'từng sai ở Gặp shove và call' }).first(); };
  return { b, page, errors, nav, t, ask, bar, plan, url, rows: () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '[]'), KEY), dump: () => page.evaluate(() => ({ ...localStorage })) };
};
