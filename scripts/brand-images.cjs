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
const token = (name) => css.match(new RegExp(`--${name}: ([^;]+|url\\("[^"]+"\\));`))[1];
const band = (name) => css.match(new RegExp(`--${name}: (url\\("[^"]+"\\))`))[1];
const font = (weight, subset) => {
  const f = path.join(root, `node_modules/@fontsource/phudu/files/phudu-${subset}-${weight}-normal.woff2`);
  return `@font-face { font-family: Phudu; font-weight: ${weight}; src: url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format('woff2'); unicode-range: ${subset === 'vietnamese' ? 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB' : 'U+0000-00FF'}; }`;
};

// Decoration: the top corner of the hand grid with a made-up pattern, not a range of the solver.
const HANDS = ['AA', 'AKs', 'AQs', 'AJs', 'ATs', 'AKo', 'KK', 'KQs', 'KJs', 'KTs', 'AQo', 'KQo', 'QQ', 'QJs', 'QTs', 'AJo', 'KJo', 'QJo', 'JJ', 'JTs', 'ATo', 'KTo', 'QTo', 'JTo', 'TT'];
const og = `<style>
${font(700, 'latin')}${font(700, 'vietnamese')}
* { box-sizing: border-box; } body { margin: 0; }
.og { position: relative; width: 1200px; height: 630px; overflow: hidden; color: ${token('text')}; font-family: Inter, system-ui, sans-serif;
  background: radial-gradient(90% 120% at 0% 0%, rgba(110, 42, 28, .55), transparent 60%), ${token('bg')}; }
.chip { position: absolute; left: 72px; top: 92px; width: 148px; height: 148px; }
.name { position: absolute; left: 68px; top: 262px; margin: 0; font: 700 124px/1 Phudu; text-transform: uppercase; color: ${token('brand')}; text-shadow: 7px 7px 0 #A8442B; white-space: nowrap; }
.tag { position: absolute; left: 72px; top: 416px; font-size: 34px; }
.sub { position: absolute; left: 72px; top: 470px; font-size: 25px; color: ${token('muted')}; }
.cells { position: absolute; right: -52px; top: 60px; width: 420px; display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; transform: rotate(6deg); }
.cells span { aspect-ratio: 1; border-radius: 6px; display: grid; place-items: center; font-size: 23px; font-weight: 700; background: ${token('cell')}; color: ${token('muted')}; border: 1px solid ${token('border')}; }
.cells .on { background: ${token('brand')}; color: ${token('bg')}; }
.band { position: absolute; left: 0; right: 0; bottom: 0; height: 40px; background: ${band('inlay-band')} 0 8px / 288px 24px repeat-x, ${token('lacquer')}; }
</style><div class="og">
<div class="cells">${HANDS.map((h, i) => `<span class="${i % 5 <= 4 - Math.floor(i / 5) || i % 6 === 0 ? 'on' : ''}">${h}</span>`).join('')}</div>
<div class="chip">${logo}</div><p class="name">Nước Chuẩn</p>
<div class="tag">Tìm nước đi chuẩn ở mọi mức stack</div>
<div class="sub">Luyện poker giải đấu: push/fold, ICM, PKO, preflop</div><div class="band"></div></div>`;
// Home-screen icons: the platform masks the corners, so the chip sits on a full lacquer square.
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
