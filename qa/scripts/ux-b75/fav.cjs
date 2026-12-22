const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ deviceScaleFactor: 4 })).newPage();
  await p.goto('http://localhost:4175/'); await p.setContent(`<body style="margin:0;background:#dee1e6;padding:8px;display:flex;gap:12px;align-items:center"><img src="/favicon.svg" width=16 height=16><img src="/favicon.svg" width=32 height=32><span style="background:#35363a;padding:6px"><img src="/favicon.svg" width=16 height=16></span></body>`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: '/home/user/wt-brand/qa/reports/B-75/ux/z-favicon.png', clip: { x: 0, y: 0, width: 120, height: 50 } });
  await b.close();
})();
