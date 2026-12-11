// FIX-3 poker-critic probe: where the "xấp xỉ" disclosure sits in each view (port 4175).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:4175/'); await p.locator('nav button', { hasText: 'Study' }).click();
  await p.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await p.locator('.pfs-results, .pf-title').first().waitFor({ timeout: 30000 });
  const info = await p.evaluate(() => {
    const y = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; };
    const title = document.querySelector('.pf-title')?.textContent;
    return { title, titleY: y('.pf-title'), whyY: y('details.pfs-why'), whyOpen: document.querySelector('details.pfs-why')?.open,
      pageH: document.body.scrollHeight, approxInView: [...document.querySelectorAll('main *')].filter((e) => e.children.length === 0 && /xấp xỉ/.test(e.textContent) && e.getBoundingClientRect().top < innerHeight).map((e) => e.textContent.slice(0, 60)) };
  });
  console.log('preflop', JSON.stringify(info));
  await p.getByRole('radio', { name: 'Gặp open shove', exact: true }).check(); await p.waitForTimeout(1500);
  console.log('vsJam title', await p.locator('.pf-title').first().textContent());
  await p.locator('nav button', { hasText: 'Push/Fold' }).click(); await p.waitForTimeout(800);
  console.log('pf tab text has Giải-related:', (await p.locator('main').innerText()).split('\n').filter((l) => /giải/i.test(l)).slice(0, 8));
  console.log('console errors', errs.length);
  await b.close();
})();
