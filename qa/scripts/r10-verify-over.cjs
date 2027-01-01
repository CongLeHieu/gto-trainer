// "Gặp shove và call" on screen: prompt, feedback and seat texts. TABLE_PORT=9444 node qa/scripts/r10-verify-over.cjs <n> [stage label]
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); await p.setViewportSize({ width: 1280, height: 1000 }); p.setDefaultTimeout(60000);
  if (process.argv[3]) { await p.locator('.tr-run-config select').first().selectOption({ label: process.argv[3] }); await p.getByRole('button', { name: 'Bắt đầu luyện' }).click(); }
  for (let i = 0; i < +process.argv[2]; i++) { await p.waitForFunction(() => document.querySelector('.dr-actions button:not([disabled])') && !document.querySelector('.tr-result')); const one = async (s) => (await p.locator(s).first().innerText()).replace(/\s+/g, ' ');
    const seats = (await p.locator('.dr-seat').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' ; ');
    console.log(`\n#${i} [${seats}]\n${await one('.hand')} ${await one('.dr-prompt')}`); await p.keyboard.press(i % 3 === 2 ? 'f' : 'c'); await p.locator('.tr-result').waitFor(); const t = (await p.locator('main').innerText()).replace(/\s+/g, ' '); const k = t.search(/Equity của|Giá call|Ước lượng:/); console.log('=>', t.slice(Math.max(0, k - 250), k + 700)); await p.keyboard.press('Space'); await p.waitForTimeout(400); }
  process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
