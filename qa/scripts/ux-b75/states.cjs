const { chromium } = require('playwright');
const OUT = '/home/user/wt-brand/qa/reports/B-75/ux/';
const BASE = 'http://localhost:4175/';
(async () => {
  const browser = await chromium.launch();
  for (const [tag, vp, mob] of [['d', { width: 1280, height: 800 }, false], ['m', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: mob, hasTouch: mob });
    const p = await ctx.newPage();
    await p.goto(BASE); await p.waitForSelector('nav button'); await p.waitForTimeout(600);
    // header crop
    await p.screenshot({ path: OUT + tag + '-10-header.png', clip: { x: 0, y: 0, width: vp.width, height: 130 } });
    // keyboard focus on active tab and primary
    await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
    await p.screenshot({ path: OUT + tag + '-11-focus-tab.png', clip: { x: 0, y: 0, width: vp.width, height: 130 } });
    await p.locator('button.dr-start').focus(); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
    const b = await p.locator('button.dr-start').boundingBox();
    await p.screenshot({ path: OUT + tag + '-12-focus-primary.png', clip: { x: 0, y: Math.max(0, b.y - 60), width: vp.width, height: 160 } });
    // run drill
    await p.locator('button.dr-start').click(); await p.waitForTimeout(2500);
    await p.screenshot({ path: OUT + tag + '-13-drill.png', fullPage: true });
    const acts = p.locator('.dr-actions button');
    if (await acts.count()) { await acts.first().click(); await p.waitForTimeout(1500); }
    await p.screenshot({ path: OUT + tag + '-14-drill-answer.png', fullPage: true });
    // settings drawer
    await p.locator('.settings-btn').click(); await p.waitForTimeout(800);
    await p.screenshot({ path: OUT + tag + '-15-drawer.png' });
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    // glossary
    await p.locator('.hdr-help').click(); await p.waitForTimeout(1200);
    await p.screenshot({ path: OUT + tag + '-16-glossary.png' });
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    // Study preflop
    await p.locator('nav button', { hasText: 'Study' }).click(); await p.waitForTimeout(1500);
    await p.locator('button', { hasText: 'Preflop 15' }).first().click(); await p.waitForTimeout(3000);
    await p.screenshot({ path: OUT + tag + '-17-preflop.png', fullPage: true });
    // Push/Fold solved
    await p.locator('nav button', { hasText: 'Push/Fold' }).click(); await p.waitForTimeout(1200);
    await p.locator('button', { hasText: /^Giải$/ }).first().click(); await p.waitForTimeout(6000);
    await p.screenshot({ path: OUT + tag + '-18-pushfold-solved.png', fullPage: true });
    // Equity computed
    await p.locator('nav button', { hasText: 'Equity' }).click(); await p.waitForTimeout(800);
    await p.locator('button', { hasText: 'Tính equity' }).click(); await p.waitForTimeout(4000);
    await p.screenshot({ path: OUT + tag + '-19-equity-done.png', fullPage: true });
    // computed styles
    console.log(tag, await p.evaluate(() => {
      const cs = (s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { color: c.color, bg: c.backgroundColor, ff: c.fontFamily.slice(0, 20), tt: c.textTransform, fs: c.fontSize }; };
      return { h2: cs('h2'), active: cs('nav button.active'), primary: cs('button.primary'), link: cs('button.link'), range: getComputedStyle(document.querySelector('input[type=range]') || document.body).accentColor, sw: document.documentElement.scrollWidth };
    }));
    await ctx.close();
  }
  await browser.close();
})();
