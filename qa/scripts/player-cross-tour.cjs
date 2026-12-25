// One "Chơi cả giải" run: counts what the player really decides vs what is played for them. node ... [autofold 0|1] [maxHands]
const { chromium } = require('playwright');
const AUTO = process.argv[2] === '1', MAX = +(process.argv[3] || 150), OUT = __dirname + '/../reports/realism-1/crosscheck/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:4174/');
  await p.getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
  const cb = p.getByLabel(/Tự fold tay rác/); if ((await cb.isChecked()) !== AUTO) await cb.click();
  await p.getByRole('button', { name: 'Bắt đầu giải', exact: true }).click();
  let dec = 0, forced = 0, last = '', t0 = Date.now(), shot = 0;
  for (;;) {
    const act = p.locator('main button:enabled').filter({ hasText: /^(Shove|All-in|Call|Fold)/i }), next = p.locator('main button.primary:enabled', { hasText: /Ván tiếp/ });
    const fin = p.getByRole('button', { name: /giải mới|Chơi lại/i });
    await act.first().or(next).or(fin).first().waitFor({ timeout: 120000 });
    const t = (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' | ').replace(/^.*?push\/fold \| /, '');
    const hand = +(t.match(/Ván (\d+)/) || [])[1];
    if (await fin.count()) { console.log('FIN', dec, 'decisions,', forced, 'played by model;', t.slice(0, 1800)); await p.screenshot({ path: OUT + 'tour-end.png', fullPage: true }); break; }
    if (hand > MAX) { console.log('STOP', dec, forced, hand); break; }
    if (await next.count()) { if (/mô hình chơi thay bạn/.test(t)) { forced++; console.log(`AUTO ${t.split('| Giải này')[0].slice(0, 560)}`); } else console.log(`   res ${t.split('| Giải này')[0].slice(-260)}`); await next.click(); }
    else { dec++; const L = await act.allInnerTexts(); console.log(`? ${Date.now() - t0}ms ${t.split('| Giải này')[0].slice(0, 520)} [${L.join('/')}]`);
      if (shot < 1) { shot++; await p.screenshot({ path: OUT + 'tour-decision.png' }); }
      const c = t.match(/\| ([2-9TJQKA])[♠♥♦♣] \| ([2-9TJQKA])[♠♥♦♣]/) || []; const v = (x) => '23456789TJQKA'.indexOf(x), s = v(c[1]) + v(c[2]);
      const go = c[1] === c[2] || s >= 17 || (s >= 12 && v(c[1]) + v(c[2]) >= 14); const i = L.findIndex((l) => go ? !/^Fold/i.test(l) : /^Fold/i.test(l)); await act.nth(Math.max(i, 0)).click(); }
    t0 = Date.now(); await p.waitForTimeout(250);
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
