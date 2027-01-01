const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP('http://127.0.0.1:9377'); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); await p.setViewportSize({ width: 1280, height: 1000 });
 await p.getByText('55',{exact:true}).first().click(); await p.waitForTimeout(6000); const t=(await p.locator('main').innerText()); console.log(t.slice(t.indexOf('Bấm một tay')-900).replace(/\n+/g,' · ')); process.exit(0); })();
