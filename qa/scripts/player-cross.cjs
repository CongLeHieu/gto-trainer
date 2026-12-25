// Interactive player session. `serve` keeps one browser open; `do '<js>'` runs JS with page, S(name) screenshot, T(sel) text.
const { chromium } = require('playwright');
const OUT = __dirname + '/../reports/realism-1/crosscheck/';
(async () => {
  if (process.argv[2] === 'serve') {
    const b = await chromium.launchServer({ args: ['--remote-debugging-port=9344'] });
    const c = await chromium.connectOverCDP('http://127.0.0.1:9344');
    const p = await c.contexts()[0]?.newPage() ?? await (await c.newContext()).newPage();
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.goto('http://localhost:4174/');
    console.log('ready'); await new Promise(() => b);
  }
  const c = await chromium.connectOverCDP('http://127.0.0.1:9344');
  const page = c.contexts().flatMap((x) => x.pages()).find((p) => p.url().includes('4174'));
  page.setDefaultTimeout(15000);
  const S = (n, o = {}) => page.screenshot({ path: OUT + n + '.png', ...o });
  const T = async (s = 'main') => (await page.locator(s).allInnerTexts()).join('\n---\n');
  const sleep = (ms) => page.waitForTimeout(ms);
  try { const r = await eval(`(async()=>{${process.argv[3]}})()`); if (r !== undefined) console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1)); }
  catch (e) { console.log('ERR', e.message.slice(0, 600)); }
  process.exit(0);
})();
