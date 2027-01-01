// Full-page or element screenshot of the page opened with table.cjs: TABLE_PORT=9377 node qa/scripts/r10-realism-shot.cjs <file> [css]
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); await p.setViewportSize({ width: 1280, height: 1100 });
  const [f, css] = process.argv.slice(2); if (css) await p.locator(css).first().screenshot({ path: f }); else await p.screenshot({ path: f, fullPage: true }); process.exit(0); })();
