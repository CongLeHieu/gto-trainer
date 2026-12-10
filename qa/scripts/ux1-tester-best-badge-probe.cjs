// UX-1 tester probe: rendered contrast of "✓ tốt nhất" on the best action button when the user chose the other action
// (the best button is disabled, opacity .5). Measures the actual pixels of an element screenshot (darkest vs the
// background mode). Usage: node qa/scripts/ux1-tester-best-badge-probe.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/';
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.locator('.dr-start').click();
  const ready = () => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout: 90000 });
  const out = {};
  for (let i = 0; i < 30 && Object.keys(out).length < 2; i++) {
    await ready();
    await page.keyboard.press(i % 2 ? 'KeyF' : 'KeyS');
    await page.waitForSelector('.dr-feedback');
    const best = page.locator('.dr-spot .dr-actions button:has(.dr-best)');
    const chosenIsBest = await best.evaluate((b) => b.classList.contains('dr-chosen'));
    const which = (await best.evaluate((b) => b.className)).includes('dr-play') ? 'play' : 'fold';
    if (!chosenIsBest && !out[which]) {
      const png = await page.locator('.dr-spot .dr-best').screenshot();
      const px = await page.evaluate(async (b64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data; const counts = new Map(); const all = [];
        for (let k = 0; k < d.length; k += 4) { const key = `${d[k]},${d[k + 1]},${d[k + 2]}`; counts.set(key, (counts.get(key) || 0) + 1); all.push([d[k], d[k + 1], d[k + 2]]); }
        const bg = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
        return { bg, all };
      }, png.toString('base64'));
      // Text colour = the pixel farthest (in contrast) from the background.
      let best2 = 1, fg = px.bg;
      for (const p of px.all) { const r = ratio(p, px.bg); if (r > best2) { best2 = r; fg = p; } }
      out[which] = { bg: px.bg, fg, rendered: +best2.toFixed(2), opacity: await best.evaluate((b) => getComputedStyle(b).opacity) };
    }
    await page.keyboard.press('Space');
  }
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
