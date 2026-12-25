// One full "Giải tay đôi" run with a simple human-ish policy; logs every decision. node ... <players> <screens dir>
const { chromium } = require('playwright');
const PL = process.argv[2] || '2', OUT = __dirname + '/../reports/realism-1/player/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:4174/');
  await p.getByRole('button', { name: 'Giải tay đôi', exact: true }).click();
  await p.getByLabel('Số người').selectOption({ label: { 2: '2 người (1 trận)', 4: '4 người (2 trận)' }[PL] }).catch((e) => console.log('sel', e.message.slice(0, 80)));
  await p.getByLabel('Tốc độ blind').selectOption({ index: 1 });
  await p.getByRole('button', { name: 'Bắt đầu giải' }).click();
  const act = p.locator('.pb-do .pfd-act:enabled'), next = p.locator('.pb-do button.primary:enabled'), end = p.locator('.pm-finish');
  for (let h = 1; h < 200; h++) {
    for (;;) {
      await act.first().or(next).or(end).first().waitFor({ timeout: 90000 });
      const m = (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' | ').replace(/^.*?(Bán kết|Chung kết|Tứ kết)/, '$1').replace(/(Xem lại ván|Tổng kết giải).*/, '');
      if (await end.count()) { console.log('FIN', (await p.locator('main').innerText()).slice(100, 2600)); await p.screenshot({ path: OUT + 'mini-end.png', fullPage: true }); await b.close(); return; }
      if (await next.count()) { console.log(`END${h} ${m}`); break; }
      const L = await act.allInnerTexts();
      const cards = m.match(/Bạn · \w+ \| còn [\d.]+bb \| (.). \| (.)./) || [];
      const v = (c) => '23456789TJQKA'.indexOf(c), [x, y] = [v(cards[1]), v(cards[2])].sort((a, b) => b - a);
      const good = x === y || x + y >= 17 || x === 12;
      const find = (re) => L.findIndex((l) => re.test(l));
      const pre = /\| Preflop, pot/.test(m);
      let i;
      if (pre) { const r = find(/^Raise/), ai = find(/^All-in/), c = find(/^Call/), short = L.length === 2;
        if (r >= 0) i = x + y >= 7 ? r : 0; else if (short && ai >= 0) i = x + y >= 9 || x === y ? ai : 0; else i = good ? (c >= 0 ? c : ai) : (x + y >= 12 && L.length > 2 && c >= 0 ? c : 0); }
      else { const c = find(/^(Check|Call)/), bet = find(/^(Bet|All-in)/), paired = m.includes('Fold (F)') ? false : true;
        const bd = m.match(/\| .[♠♥♦♣](?= \|)/g).map((z) => z[2]); const hit = new Set(bd).size < bd.length; // rough: someone paired
        i = paired ? (hit && bet >= 0 && h % 2 ? bet : c) : hit && (+(L[c].match(/[\d.]+/)||[0])[0] < 6 || h % 3 === 0) ? c : 0; }
      console.log(` ? ${m.slice(0, 520)}\n    -> ${L[i]}`);
      await act.nth(i).click(); await p.waitForTimeout(250);
    }
    await next.first().click(); await p.waitForTimeout(400);
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
