// Navigation: widths 320/390/768/1280, focus after a view change, Back + scroll, contrast, drawer, glossary, tooltip.
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4175/', OUT = __dirname + '/../reports/UX-3/ux/';
(async () => {
  const b = await chromium.launch();
  const act = (p) => p.evaluate(() => { const e = document.activeElement; return e.tagName + '#' + e.id + '.' + e.className + ':' + (e.innerText || '').slice(0, 25).replace(/\n/g, ' '); });
  for (const w of [320, 768, 761, 760]) {
    const p = await (await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: w < 800, isMobile: w < 800 })).newPage();
    await p.goto(URL); await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click(); await p.waitForTimeout(700);
    if (w !== 761) await p.evaluate(() => { const c = document.querySelector('.hdr-tools > :last-child'); const d = document.createElement('div'); d.className = 'hdr-auth'; d.innerHTML = '<button>Đăng nhập</button>'; c.replaceWith(d); });
    await p.screenshot({ path: `${OUT}nav-${w}.png` });
    console.log(w, JSON.stringify(await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, hdrH: document.querySelector('header').offsetHeight, over: [...document.querySelectorAll('header *, .section-nav *, .main-nav *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((e) => e.className || e.innerText).slice(0, 5), clip: [...document.querySelectorAll('.main-nav button,.section-nav button')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText), fs: getComputedStyle(document.querySelector('.main-nav button')).fontSize }))));
    await p.close();
  }
  // keyboard, desktop
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); await p.goto(URL); await p.waitForTimeout(800);
  const seq = []; for (let i = 0; i < 11; i++) { await p.keyboard.press('Tab'); seq.push(await act(p)); } console.log('TAB', seq.join(' | '));
  await p.locator('.tp-start button').nth(2).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(800); console.log('after Starter Enter:', await act(p), 'title', await p.title());
  await p.keyboard.press('Tab'); console.log('next Tab:', await act(p));
  await p.locator('.main-nav button', { hasText: 'Tra cứu' }).focus(); await p.keyboard.press('Tab');
  await p.locator('.section-nav button').nth(4).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(700); console.log('after section Enter:', await act(p));
  await p.screenshot({ path: OUT + 'focus-section-1280.png', clip: { x: 0, y: 0, width: 1280, height: 200 } });
  console.log('announce/live regions:', await p.evaluate(() => [...document.querySelectorAll('[aria-live],[role=status]')].map((e) => e.innerText.slice(0, 60))));
  await p.mouse.move(600, 600); await p.waitForTimeout(100);
  const bc = () => p.evaluate(() => getComputedStyle(document.querySelector('.section-nav .active')).borderBottomColor);
  const c0 = await bc(); await p.locator('.section-nav .active').hover(); await p.waitForTimeout(250); console.log('section active underline: rest', c0, 'hover', await bc());
  // back + scroll
  await p.evaluate(() => scrollTo(0, 500)); await p.locator('.main-nav button', { hasText: 'Hôm nay' }).evaluate((e) => e.click()); await p.waitForTimeout(500);
  await p.goBack(); await p.waitForTimeout(900); console.log('back:', await p.evaluate(() => [document.querySelector('.section-nav .active')?.innerText, scrollY]), await act(p));
  // back with the drawer open and with the glossary open
  await p.locator('.settings-btn').click(); await p.waitForTimeout(700); console.log('drawer focus:', await act(p)); await p.screenshot({ path: OUT + 'drawer-1280.png' });
  await p.goBack(); await p.waitForTimeout(600); console.log('Back with drawer open: dialog still open =', await p.locator('.drawer').count(), 'view', await p.locator('.main-nav .active').innerText());
  await p.keyboard.press('Escape'); console.log('Esc focus:', await act(p));
  // contrast
  console.log('contrast', JSON.stringify(await p.evaluate(() => {
    const L = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const cr = (a, b) => { const [x, y] = [L(a), L(b)].sort((m, n) => n - m); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
    const hex = (h) => { const n = parseInt(h.slice(1), 16); return `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`; };
    const M = '#A89A88', B = '#17110E', P = '#211915';
    return { 'muted/bg': cr(hex(M), hex(B)), 'muted/panel': cr(hex(M), hex(P)), 'muted/cell': cr(hex(M), hex('#2C221C')), 'son underline/bg': cr(hex('#A8442B'), hex(B)), 'active vs muted': cr(hex('#EDE3CC'), hex(M)), 'border/bg': cr(hex('#3A2C24'), hex(B)), 'link/panel': cr(hex('#E8D9B5'), hex(P)) };
  })));
  // phone: drawer, glossary, term, keyboard-hide
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage(); m.setDefaultTimeout(8000); await m.goto(URL);
  await m.locator('.settings-btn').tap(); await m.waitForTimeout(700); await m.screenshot({ path: OUT + 'drawer-390.png' });
  await m.evaluate(() => { const d = document.querySelector('.drawer'); d.scrollTop = 1e6; }); await m.waitForTimeout(200); await m.screenshot({ path: OUT + 'drawer-end-390.png' });
  const inp = m.locator('.drawer input[type=number], .drawer input[type=text]').first(); if (await inp.count()) { await inp.focus(); console.log('nav while input focused:', await m.evaluate(() => getComputedStyle(document.querySelector('.main-nav')).display)); }
  await m.keyboard.press('Escape'); await m.waitForTimeout(200);
  await m.locator('.hdr-help').tap(); await m.waitForTimeout(900); await m.screenshot({ path: OUT + 'glossary-390.png' });
  console.log('glossary', await act(m), await m.evaluate(() => { const d = document.querySelector('[role=dialog],dialog'); return d && { cls: d.className, sw: d.scrollWidth, cw: d.clientWidth, text: d.innerText.slice(0, 700) }; }));
  await m.goBack().catch(() => {}); await m.waitForTimeout(400); console.log('Back with glossary open -> url', m.url());
  await m.goto(URL); await m.locator('.main-nav button', { hasText: 'Luyện tập' }).tap(); await m.locator('main button.term').first().tap(); await m.waitForTimeout(400); await m.screenshot({ path: OUT + 'term-390.png' });
  // rapid scroll position after nav by Hôm nay -> long view -> tab
  await m.locator('.main-nav button', { hasText: 'Tra cứu' }).tap(); await m.waitForTimeout(1800); await m.evaluate(() => scrollTo(0, 1e6)); await m.waitForTimeout(200); await m.screenshot({ path: OUT + 'study-end-390.png' });
  await m.locator('.main-nav button', { hasText: 'Tra cứu' }).tap(); await m.waitForTimeout(200); console.log('tap active section at bottom: scrollY', await m.evaluate(() => scrollY));
  await b.close();
})();
