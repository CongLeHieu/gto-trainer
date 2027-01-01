const { chromium } = require('playwright'); const fs=require('fs');
(async () => { const b = await chromium.connectOverCDP('http://127.0.0.1:9377'); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); await p.setViewportSize({ width: 1280, height: 1000 });
 await p.locator('textarea.hh-paste').fill(process.argv.slice(2).map(f=>fs.readFileSync(f,'utf8')).join('\n\n')); process.exit(0); })();
