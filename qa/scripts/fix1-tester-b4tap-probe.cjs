// FIX-1 tester probe: why does b4-tester "mobile second tap switches info" (tap 22 after QJs) show J7s on a 390 phone?
// Usage: node qa/scripts/fix1-tester-b4tap-probe.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(BASE);
  await p.locator('nav button', { hasText: 'Push/Fold' }).first().click();
  const btn = p.getByRole('button', { name: 'Nash chart', exact: true });
  await btn.click();
  await p.getByLabel('Số người ở bàn').waitFor({ timeout: 30000 });
  await p.waitForSelector('.nc-grid', { timeout: 30000 });
  const cell = (l) => p.locator('.nc-grid .nc-cell', { has: p.locator('.nc-hand', { hasText: new RegExp(`^${l}$`) }) });
  const dump = async (tag) => console.log(tag, JSON.stringify(await p.evaluate(() => {
    const h = document.querySelector('header'); const hs = getComputedStyle(h);
    const c = [...document.querySelectorAll('.nc-grid .nc-cell')].find((e) => e.querySelector('.nc-hand').textContent === '22');
    const r = c.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { scrollY: window.scrollY, headerPos: hs.position, headerBottom: h.getBoundingClientRect().bottom, c22: [r.x, r.y, r.width, r.height].map(Math.round), atCenter: at && (at.closest('.nc-cell')?.getAttribute('aria-label') || at.tagName + '.' + at.className), info: document.querySelector('.nc-info')?.textContent.slice(0, 40) };
  })));
  await dump('before');
  await cell('QJs').tap();
  await dump('after QJs');
  if (process.argv[3] === 'scroll') { await cell('22').scrollIntoViewIfNeeded(); await dump('after scroll 22'); }
  p.on('console', (m) => console.log('console', m.text()));
  await p.evaluate(() => ['pointerdown', 'pointerup', 'pointerover', 'pointerenter', 'mouseover', 'mousemove', 'click', 'touchstart', 'touchend', 'focusin', 'scroll'].forEach((t) => document.addEventListener(t, (e) => console.log(t, e.target.closest?.('.nc-cell')?.getAttribute('aria-label') ?? (e.target.tagName || 'doc'), e.clientX ?? '', e.clientY ?? '', 'scrollY', window.scrollY), true)));
  await cell('22').tap();
  await dump('after tap 22 (no explicit scroll unless argv[3]=scroll)');
  await b.close();
})();
