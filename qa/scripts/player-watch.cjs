// Reading aid for playing by hand next to table.cjs: optional click, then wait until the page asks for something; prints the time waited and the table panel.
//   node qa/scripts/player-watch.cjs ["<button text>"]    (TABLE_PORT as for table.cjs)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PORT = process.env.TABLE_PORT ?? '9333';
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.setViewportSize(JSON.parse(fs.readFileSync(path.join(require('os').tmpdir(), `table-${PORT}`, 'size.json'), 'utf8')));
  const read = () => page.evaluate(() => {
    const m = document.querySelector('main');
    const t = m.innerText.replace(/\n{2,}/g, '\n');
    const btn = [...m.querySelectorAll('button')].filter((e) => e.offsetParent).map((e) => (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ') + (e.disabled ? '(off)' : ''));
    return { t: t.split('Giải này\n')[0], btn };
  });
  const a = process.argv[2];
  if (a) {
    const all = page.locator('main button:visible, main summary:visible');
    const tx = await all.evaluateAll((e) => e.map((x) => `${x.innerText} ${x.getAttribute('aria-label') ?? ''}`.trim().replace(/\s+/g, ' ')));
    const i = [tx.indexOf(a), tx.findIndex((t) => t.startsWith(a)), tx.findIndex((t) => t.includes(a))].find((x) => x >= 0);
    if (i === undefined) { console.log('NO BUTTON', a, tx.join(' | ')); process.exit(1); }
    await all.nth(i).click();
  }
  const s = Date.now(); let last = '', r, still = 0;
  while (Date.now() - s < 120000) {
    await page.waitForTimeout(150); r = await read();
    const key = r.t + r.btn; if (key !== last) { last = key; still = Date.now(); }
    const live = r.btn.filter((x) => !/off\)$/.test(x) && !/Đấu bot|Giải tay đôi|Chơi cả giải|Accuracy|EV mất|Bỏ giải|Thiết lập|Chuẩn.Ổn|Lượt không chấm|^pool$|^ICM|^FGS|Cách chấm/.test(x));
    if (live.length && Date.now() - still > 900) break;
  }
  console.log(`[waited ${((still - s) / 1000).toFixed(1)}s]\n${r.t}\n--- ${r.btn.join(' | ')}`);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
