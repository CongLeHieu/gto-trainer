// All 12 views at two sizes: screenshots, overflow, small touch targets, headings.
const { chromium } = require('playwright');
const URL = process.env.URL || 'https://gto-trainer-hazel.vercel.app/', OUT = __dirname + '/../../reports/cycle-2026-12-31/ux/';
const S = { 'Hôm nay': ['plan'], 'Luyện tập': ['pushfold', 'preflop'], 'Chơi': ['bot', 'mini', 'run'], 'Tra cứu': ['study', 'nash', 'ranges', 'equity', 'icm'], 'Soi hand': ['hands'] };
(async () => {
  const b = await chromium.launch();
  await Promise.all([[390, 844, true], [1280, 800, false]].map(async ([width, height, hasTouch]) => {
    const c = await b.newContext({ viewport: { width, height }, hasTouch, isMobile: hasTouch, deviceScaleFactor: 1 });
    const p = await c.newPage(); const out = [];
    p.on('console', (m) => m.type() === 'error' && out.push('CONSOLE ' + m.text().slice(0, 200)));
    p.on('pageerror', (e) => out.push('PAGEERR ' + e.message));
    await p.goto(URL); await p.waitForSelector('.main-nav');
    for (const [s, vs] of Object.entries(S)) {
      await p.locator('.main-nav button', { hasText: s }).click();
      for (let i = 0; i < vs.length; i++) {
        if (vs.length > 1) await p.locator('.section-nav button').nth(i).click();
        await p.waitForTimeout(2200);
        await p.screenshot({ path: `${OUT}${vs[i]}-${width}.png` });
        await p.screenshot({ path: `${OUT}${vs[i]}-${width}-full.png`, fullPage: true });
        out.push(vs[i] + ' ' + JSON.stringify(await p.evaluate((touch) => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; };
          const small = [...document.querySelectorAll('button,a,input,select,summary')].filter(vis).map((e) => { const r = e.getBoundingClientRect(); const l = e.closest('label'); const lr = l && l.getBoundingClientRect(); return [e.tagName + ':' + (e.innerText || e.getAttribute('aria-label') || e.type || '').slice(0, 28).replace(/\n/g, ' ') + '.' + e.className, Math.round(r.width), Math.round(Math.max(r.height, lr ? lr.height : 0))]; });
          return { scrollW: document.documentElement.scrollWidth, H: document.documentElement.scrollHeight, heads: [...document.querySelectorAll('h1,h2,h3')].filter(vis).map((h) => h.tagName + ' ' + h.innerText).slice(0, 14), primary: [...document.querySelectorAll('button.primary')].filter(vis).map((e) => e.innerText.slice(0, 40) + '@' + Math.round(e.getBoundingClientRect().top + scrollY)), small: touch ? [...new Set(small.filter((x) => x[2] < 40 && !/term|cell/.test(x[0])).map((x) => x.join(' ')))].slice(0, 14) : undefined };
        }, hasTouch)));
      }
    }
    console.log('=== ' + width + '\n' + out.join('\n')); await c.close();
  }));
  await b.close();
})();
