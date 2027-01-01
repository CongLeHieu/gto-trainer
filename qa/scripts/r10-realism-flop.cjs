// Opens the first flop of Tra cứu > Sau flop and prints what the page says: TABLE_PORT=9377 node qa/scripts/r10-realism-flop.cjs "<spot>" "<model>" <n>
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); await p.setViewportSize({ width: 1280, height: 1000 });
  const [spot, model, n] = process.argv.slice(2); const s = p.locator('main select'); if (spot) await s.nth(0).selectOption({ label: spot }); await p.waitForTimeout(500);
  const txt = await p.locator('main').innerText(); console.log(txt.split('\n').filter((x) => /Lưu ý|Đầu flop|không có|Trong mô hình/.test(x)).join('\n'));
  if (model) await s.last().selectOption({ label: model }); const cls = await p.locator('main button').evaluateAll((e) => e.map((x) => [x.className, x.innerText.replace(/\n/g, ' ').slice(0, 40)]));
  const i = cls.findIndex((x, k) => /Check \d+%/.test(x[1]) && --process.argv[4] < 0); console.log(cls[i]); await p.locator('main button').nth(i).click(); process.exit(0); })();
