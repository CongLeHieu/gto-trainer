// UX-1 tester probe: sticky drawer footer — the strip below it, and focused controls hidden behind it.
// Usage: node qa/scripts/ux1-tester-drawer-probe.cjs [baseUrl] [shotsDir]
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:4175/';
const SHOTS = process.argv[3] || null;
(async () => {
  const browser = await chromium.launch();
  for (const [W, H, touch] of [[390, 844, true], [1280, 800, false]]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, ...(touch ? { isMobile: true, hasTouch: true } : {}) });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.locator('button.settings-btn').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Lưu' }).waitFor();
    await page.locator('.drawer').evaluate((d) => { d.scrollTop = 0; });
    const strip = await page.evaluate(() => {
      const d = document.querySelector('.drawer'); const f = document.querySelector('.drawer-footer');
      const fr = f.getBoundingClientRect(); const dr = d.getBoundingClientRect();
      const x = dr.left + 40; const out = [];
      for (let y = fr.bottom + 2; y < dr.bottom; y += 6) { const e = document.elementFromPoint(x, y); out.push(`${Math.round(y)}:${e.tagName}.${e.className}${e.textContent ? '"' + e.textContent.trim().slice(0, 25) + '"' : ''}`); }
      return { footerBottom: fr.bottom, drawerBottom: dr.bottom, pad: getComputedStyle(d).paddingBottom, mb: getComputedStyle(f).marginBottom, strip: out };
    });
    console.log(`${W}: strip below the footer at scrollTop 0:`, JSON.stringify(strip));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `drawer-${W}-top.png`) });
    if (!touch) {
      // Tab from the close button; record how much of each focused control the footer hides.
      await page.getByRole('dialog').getByRole('button', { name: 'Đóng' }).focus();
      const seen = [];
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        const r = await page.evaluate(() => {
          const a = document.activeElement; const f = document.querySelector('.drawer-footer');
          if (f.contains(a)) return null;
          const b = a.getBoundingClientRect(); const fb = f.getBoundingClientRect();
          const hidden = Math.max(0, Math.min(b.bottom, fb.bottom) - Math.max(b.top, fb.top));
          const lab = a.getAttribute('aria-label') || a.closest('label')?.textContent.trim().slice(0, 30) || a.tagName;
          return { lab, h: Math.round(b.height), hiddenPx: Math.round(hidden), pct: Math.round(100 * hidden / b.height) };
        });
        if (r && r.hiddenPx > 0) seen.push(r);
        if (r && r.pct === 100 && seen.filter((x) => x.pct === 100).length === 1 && SHOTS) await page.screenshot({ path: path.join(SHOTS, `drawer-${W}-focus-hidden.png`) });
      }
      console.log(`${W}: focused controls overlapped by the footer:`, JSON.stringify(seen));
    }
    await ctx.close();
  }
  await browser.close();
})();
