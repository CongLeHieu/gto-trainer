const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP('http://127.0.0.1:9333'); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); p.on('dialog', (d) => d.accept()); p.setDefaultTimeout(15000);
  const r = [];
  for (let i = 0; i < 10; i++) { await p.getByRole('button', { name: 'Bắt đầu giải' }).click(); await p.getByText('Ván 1 ·').first().waitFor(); await p.waitForTimeout(300);
    const t = await p.locator('main').innerText(); const s = [...t.matchAll(/^([\d.]+)bb$/gm)].slice(0, 8).map((m) => +m[1]); r.push(s); console.log(t.match(/TB [\d.]+bb/)[0], s.join(' '), 'mean', (s.reduce((a, c) => a + c, 0) / s.length).toFixed(1));
    await p.getByText('Bỏ giải này').click(); await p.waitForTimeout(300); }
  process.exit(0); })().catch((e) => { console.log(e.message); process.exit(1); });
