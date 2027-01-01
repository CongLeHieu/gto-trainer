// helper: TABLE page; raise small preflop with any hand, stop at the first flop decision or finished hand with a notable text
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP('http://127.0.0.1:9377'); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); await p.setViewportSize({ width: 1280, height: 1000 });
 const max = +process.argv[2];
 for (let i = 0; i < max; i++) { await p.waitForFunction(() => document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled), null, { timeout: 90000 });
  const t = await p.locator('main').innerText(); if (/(Flop|Turn|River), bạn ở/.test(t)) { console.log('POSTFLOP'); break; }
  const rv = await p.locator('.rt-review').count();
  if (await p.locator('.dr-actions button:not([disabled])').count()) { const l = await p.locator('.dr-actions button').allInnerTexts(); const ask = (await p.locator('.dr-prompt').first().innerText()); const call = +(ask.match(/thêm ([\d.]+)bb/) || [0, 0])[1]; const k = call <= 1.01 && l.some((x) => x.startsWith('Raise')) ? l.findIndex((x) => x.startsWith('Raise')) : call <= 5 ? l.findIndex((x) => /^(Call|Check)/.test(x)) : 0; console.log('  ', (t.match(/\n([2-9TJQKA][^\w\s]\n[2-9TJQKA][^\w\s])\n(?:Preflop|Flop)/) || ['', ''])[1].replace('\n', ''), ask.slice(0, 110), '->', l[Math.max(0, k)]); await p.locator('.dr-actions button').nth(Math.max(0, k)).click(); }
  else { if (rv) console.log('REVIEW', (await p.locator('.tr-result').innerText()), '|', (await p.locator('.rt-review').innerText()).replace(/\n+/g, ' . ').slice(0, 900)); await p.keyboard.press('Space'); }
  await p.waitForTimeout(500); }
 process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
