// Renders the brand PNGs of public/ from public/favicon.svg and the brand tokens of src/styles.css: og.png (1200×630
// share image), apple-touch-icon.png (180), icon-192.png and icon-512.png (home screen). Run by hand when the brand
// changes: node scripts/brand-images.cjs (needs Playwright, not a dependency of the project; the PNGs are committed).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const logo = read('public/favicon.svg');
const css = read('src/styles.css');
const token = (name) => css.match(new RegExp(`--${name}: ([^;]+);`))[1];
const font = (family, weight, subset) => {
  const f = path.join(root, `node_modules/@fontsource/${family}/files/${family}-${subset}-${weight}-normal.woff2`);
  return `@font-face { font-family: ${family}; font-weight: ${weight}; src: url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format('woff2'); unicode-range: ${subset === 'vietnamese' ? 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB' : 'U+0000-00FF'}; }`;
};

// Decoration: a porcelain plate as the table, its rim painted with lotus petals, and a hand on it.
const at = (r, t) => `${(300 + r * Math.sin(t)).toFixed(1)} ${(300 - r * Math.cos(t)).toFixed(1)}`;
const PETALS = 34, STEP = (2 * Math.PI) / PETALS;
const petal = (i) => {
  const [a, b, m] = [i * STEP, (i + 1) * STEP, (i + 0.5) * STEP];
  return `<path d="M${at(236, a)}Q${at(270, a)} ${at(290, m)}Q${at(270, b)} ${at(236, b)}" fill="none" stroke="${token('brand')}" stroke-width="3"/>
  <path d="M${at(240, a + STEP * 0.3)}Q${at(262, a + STEP * 0.2)} ${at(275, m)}Q${at(262, b - STEP * 0.2)} ${at(240, b - STEP * 0.3)}Z" fill="${token('brand')}"/>`;
};
const ring = (r, w) => `<circle cx="300" cy="300" r="${r}" fill="none" stroke="${token('brand')}" stroke-width="${w}"/>`;
const plate = `<svg class="plate" viewBox="0 0 600 600"><circle cx="300" cy="300" r="297" fill="${token('panel')}"/>${ring(296, 5)}${Array.from({ length: PETALS }, (_, i) => petal(i)).join('')}${ring(229, 2.5)}${ring(221, 5)}</svg>`;
const og = `<style>
${font('phudu', 700, 'latin')}${font('phudu', 700, 'vietnamese')}${font('be-vietnam-pro', 400, 'latin')}${font('be-vietnam-pro', 400, 'vietnamese')}${font('be-vietnam-pro', 600, 'latin')}
* { box-sizing: border-box; } body { margin: 0; }
.og { position: relative; width: 1200px; height: 630px; overflow: hidden; color: ${token('text')}; background: ${token('bg')}; font-family: be-vietnam-pro, sans-serif; }
.chip { position: absolute; left: 72px; top: 84px; width: 132px; height: 132px; }
.name { position: absolute; left: 68px; top: 236px; margin: 0; font: 700 150px/1 phudu; text-transform: uppercase; }
.tag { position: absolute; left: 72px; top: 412px; width: 400px; font-size: 38px; line-height: 1.3; }
.plate { position: absolute; right: -90px; top: -35px; width: 700px; height: 700px; }
.cards { position: absolute; right: 142px; top: 205px; display: flex; gap: 14px; }
.cards span { width: 112px; height: 158px; border-radius: 12px; background: #FCFBF8; border: 2px solid #D0CBC0; display: grid; place-items: center; align-content: center; font-size: 62px; line-height: 1.1; font-weight: 600; }
.cards svg { width: 46px; height: 46px; }
</style><div class="og">${plate}
<div class="cards"><span style="color:#14713A">K<svg viewBox="0 0 24 24"><path fill="#14713A" d="M12 2a4.6 4.6 0 0 0-3.9 7A4.6 4.6 0 1 0 11 16.5L9.5 22h5L13 16.5A4.6 4.6 0 1 0 15.9 9 4.6 4.6 0 0 0 12 2Z"/></svg></span><span style="color:#16181D">J<svg viewBox="0 0 24 24"><path fill="#16181D" d="M12 2C9 7 3 10 3 15a4.5 4.5 0 0 0 8 2.6L9.5 22h5L13 17.6a4.5 4.5 0 0 0 8-2.6C21 10 15 7 12 2Z"/></svg></span></div>
<div class="chip">${logo}</div><p class="name">Inlay</p>
<div class="tag">Tìm nước đi chuẩn ở mọi mức stack</div></div>`;
// Home-screen icons: the platform masks the corners, so the chip sits on a full porcelain square.
const icon = (px) => `<style>body{margin:0}div{width:${px}px;height:${px}px;padding:${px * 0.1}px;box-sizing:border-box;background:${token('bg')}}svg{display:block;width:100%;height:100%}</style><div>${logo}</div>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, html, w, h] of [['og.png', og, 1200, 630], ['apple-touch-icon.png', icon(180), 180, 180], ['icon-192.png', icon(192), 192, 192], ['icon-512.png', icon(512), 512, 512]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(root, 'public', file) });
  }
  await browser.close();
})();
