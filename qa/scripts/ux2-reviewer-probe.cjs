// Reviewer probe UX-2: grid pointer / touch / keyboard, coarse sizes. Usage: node ux2-reviewer-probe.cjs [url]
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:4177/';
const log = (n, v) => console.log(n + ': ' + JSON.stringify(v));
(async () => {
  const b = await chromium.launch();
  for (const mode of ['desktop', 'touch']) {
    const ctx = await b.newContext(mode === 'touch' ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000);
    p.on('pageerror', (e) => log('PAGEERROR', e.message)); p.on('console', (m) => m.type() === 'error' && log('console', m.text().slice(0, 200)));
    await p.goto(URL); await p.waitForSelector('header nav button');
    const tab = (n) => p.locator('header nav button', { hasText: n }).first().click();
    const small = async (n) => log(`${mode} ${n} short controls`, await p.evaluate(() => [...new Set([...document.querySelectorAll('button:not(.cell),select,input')].filter((e) => e.offsetParent && e.offsetHeight < 40 && !['checkbox', 'radio', 'range', 'file'].includes(e.type)).map((e) => `${e.className || e.tagName}|${(e.textContent || '').slice(0, 18)}|${e.offsetWidth}x${e.offsetHeight}`))].slice(0, 14)));
    const grids = async (n) => log(`${mode} ${n} grids`, await p.evaluate(() => [...document.querySelectorAll('.grid')].map((g) => { const c = g.querySelector('.cell'); const cr = c && c.getBoundingClientRect(); return { l: g.getAttribute('aria-label'), w: g.offsetWidth, c: c && [Math.round(cr.width * 10) / 10, Math.round(cr.height * 10) / 10, getComputedStyle(c).fontSize], stops: g.querySelectorAll('[tabindex="0"]').length, over: [...g.querySelectorAll('.cell')].filter((x) => x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1).length }; })));
    if (mode === 'touch') await small('Trainer');
    await tab('Ranges'); await p.waitForSelector('.grid .cell');
    const w = (h) => p.evaluate((x) => [...document.querySelectorAll('.cell')].find((c) => c.textContent === x).querySelector('.fill').style.width, h);
    const cell = (h) => p.locator('.cell', { hasText: new RegExp(`^${h}$`) });
    if (mode === 'touch') { await cell('AKs').tap(); await cell('QQ').tap(); log('touch tap', [await w('AKs'), await w('QQ'), await w('KK')]); await small('Ranges'); }
    else {
      const c = async (h) => { const r = await cell(h).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      await p.mouse.move(...await c('AA')); await p.mouse.down(); await p.mouse.move(...await c('ATs'), { steps: 20 }); await p.mouse.up(); await p.mouse.move(...await c('KK'));
      log('drag', [await w('AA'), await w('AJs'), await w('ATs'), await w('KK')]);
      await cell('22').focus(); await p.keyboard.press('Shift+Home'); log('Shift+Home 22,32o,42o,A2o', [await w('22'), await w('32o'), await w('42o'), await w('A2o')]);
    }
    await grids('Ranges');
    await tab('Study'); await p.waitForSelector('.pf-grid, .st-grid', { timeout: 60000 }).catch(() => log('no study grid', 1));
    await p.waitForTimeout(1500); await grids('Study'); if (mode === 'touch') await small('Study');
    log('titles', await p.locator('h3.pf-title').allTextContents());
    for (const s of await p.locator('main select').all()) log('select', (await s.locator('option').allTextContents()).join(',').slice(0, 150));
    log('buttons', (await p.locator('main button:not(.cell)').allTextContents()).slice(0, 40));
    await tab('Push/Fold'); await p.waitForTimeout(3000); await grids('PushFold'); log('buttons', (await p.locator('main button:not(.cell)').allTextContents()).slice(0, 30));
    await ctx.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
