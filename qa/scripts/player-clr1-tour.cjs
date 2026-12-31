// CLR-1 player: drive "Chơi cả giải" to its finish line (volume only, after hand-played hands).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9444');
  const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
  await p.setViewportSize({ width: 1280, height: 800 });
  const t0 = Date.now();
  for (let i = 0; i < 400; i++) {
    const main = await p.locator('main').innerText();
    if (/Hết giải|Bạn bị loại|vô địch|Kết quả giải/i.test(main) && !(await p.getByRole('button', { name: /Ván tiếp/ }).isVisible().catch(() => false))) break;
    const next = p.getByRole('button', { name: /Ván tiếp/ });
    if (await next.isVisible().catch(() => false) && await next.isEnabled()) { await next.click(); await p.waitForTimeout(150); continue; }
    const btns = await p.locator('main button:visible:enabled').allInnerTexts();
    const shove = btns.find((x) => /^(All-in|Shove|Call)/.test(x));
    const fold = btns.find((x) => /^Fold/.test(x));
    if (!shove && !fold) { await p.waitForTimeout(300); continue; }
    const want = Math.random() < 0.45 ? shove : fold;
    await p.getByRole('button', { name: want ?? fold ?? shove }).first().click();
    await p.waitForTimeout(150);
  }
  console.log('seconds', (Date.now() - t0) / 1000);
  process.exit(0);
})();
