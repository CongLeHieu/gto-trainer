// Folds every hand of "Chơi cả giải" and prints each blind level change as the header shows it: node ... <start idx> <avg idx> <speed idx> <runs>
const { chromium } = require('playwright'); const OUT = __dirname + '/../reports/realism-1/crosscheck/';
const [,, st, avg, sp, runs] = process.argv.map(Number);
(async () => { const b = await chromium.launch(); let best = 0;
  await Promise.all(Array.from({ length: runs }, async (_, r) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); await p.goto('http://localhost:4174/'); await p.getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
    const sel = (n, i) => p.getByLabel(n).selectOption({ index: i }); 
    try { await sel('Bắt đầu từ', st); await sel('Stack trung bình', avg); await sel('Tốc độ blind', sp); } catch (e) { console.log('SEL', e.message.slice(0, 200)); return; }
    await p.getByLabel(/Luôn chipEV/).check(); await p.getByRole('button', { name: 'Bắt đầu giải', exact: true }).click(); let last = '', hdr = '', out = [];
    for (let i = 0; i < 160; i++) { const f = p.locator('main button:enabled').filter({ hasText: /^Fold/ }), n = p.locator('main button.primary:enabled', { hasText: /Ván tiếp/ }), fin = p.getByRole('button', { name: /Chơi lại cùng/ });
      await f.or(n).or(fin).first().waitFor({ timeout: 60000 }); const t = (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' | '); if (await fin.count()) break; const h = (t.match(/Ván \d+ · Mức.*?(?= \| )/) || [''])[0]; const lv = (h.match(/Mức (\d+)/) || [])[1];
      if (lv !== last) { out.push(`${hdr}\n      => ${h}`); last = lv; const x = +(h.match(/×([\d.,]+)/) || [0, 0])[1]; if (x > best) { best = x; await p.screenshot({ path: OUT + 'run-blind.png' }); } } hdr = h; await f.or(n).first().click(); await p.waitForTimeout(120); }
    console.log(`run ${r}\n` + out.join('\n')); }));
  await b.close(); })();
