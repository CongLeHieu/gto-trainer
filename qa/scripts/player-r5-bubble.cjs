// how many hands does the "Bubble" start last? folds every turn until "Vào tiền"
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP('http://127.0.0.1:9333'); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); p.on('dialog', (d) => d.accept()); p.setDefaultTimeout(20000);
  const end = Date.now() + 85000;
  while (Date.now() < end) { await p.getByRole('button', { name: 'Bắt đầu giải' }).click(); let left = [];
    for (let i = 1; i < 20 && Date.now() < end; i++) { await p.getByText(`Ván ${i} ·`).first().waitFor(); await p.waitForFunction(() => [...document.querySelectorAll('button')].some((e) => /^(Fold|Ván tiếp)/.test(e.innerText) && !e.disabled));
      const f = p.getByRole('button', { name: /^Fold/ }); if (await f.count() && await f.first().isEnabled()) await f.first().click(); await p.getByRole('button', { name: /^Ván tiếp/ }).waitFor();
      const t = await p.locator('main').innerText(); left.push(t.match(/ở bàn khác \(còn (\d+)\)/)?.[1] ?? t.match(/còn (\d+)/)[1]); if (/Vào tiền: còn/.test(t)) break; await p.keyboard.press('Space'); }
    console.log('left after each hand', left.join(' ')); await p.getByText('Bỏ giải này').click(); await p.waitForTimeout(400); }
  process.exit(0); })().catch((e) => { console.log(e.message); process.exit(1); });
