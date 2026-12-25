// Cross-check of poker-critic-play P-6, P-7, P-8, P-10, P-11 in Giải tay đôi: node ... <players idx> <runs> <seed0>; Math.random is seeded for the start so that runs repeat
const { chromium } = require('playwright');
const OUT = __dirname + '/../reports/realism-1/crosscheck/';
(async () => {
  const b = await chromium.launch(); const shots = {};
  for (let run = 0; run < +process.argv[3]; run++) {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    const snap = async (k) => { if (!shots[k]) { shots[k] = 1; await p.screenshot({ path: `${OUT}mini-${k}.png`, fullPage: true }); } };
    await p.goto('http://localhost:4174/');
    await p.getByRole('button', { name: 'Giải tay đôi', exact: true }).click();
    await p.getByLabel('Số người').selectOption({ index: +process.argv[2] }); await p.getByLabel('Tốc độ blind').selectOption({ index: 1 });
    await p.evaluate((s) => { const r = Math.random; let one = true; Math.random = () => (one ? ((one = false), s / 2 ** 32) : r()); }, +process.argv[4] + run);
    await p.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const act = p.locator('.pb-do .pfd-act:enabled'), next = p.locator('.pb-do button.primary:enabled'), end = p.locator('.pm-finish');
    for (let h = 1; h < 120; h++) {
      let asked = 0, done = false;
      for (;;) {
        await act.first().or(next).or(end).first().waitFor({ timeout: 90000 });
        const t = (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' | ').replace(/^.*?Kế hoạch luyện \| /, '').replace(/Xem lại ván.*/, '');
        if (await end.count()) { console.log(`R${run} FIN ${t.slice(0, 500)}`); await snap('fin'); done = true; break; }
        if (await next.count()) { console.log(`R${run} H${h} END${asked ? '' : ' UNASKED'} ${t.slice(0, 620)}`); if (!asked) await snap('unasked'); break; }
        asked++; const L = (await act.allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
        const mine = +(t.match(/Bạn · [^|]* \| còn ([\d.]+)bb/) || [])[1], jam = L.find((l) => /^All-in/.test(l)), jv = jam && +jam.match(/[\d.]+/)[0];
        console.log(`R${run} H${h} [${L.join(' / ')}] mine=${mine} ${jam && jv < mine - 3 ? 'SHORTJAM' : ''} :: ${t.slice(0, 330)}`);
        if (jam && jv < mine - 3) await snap('shortjam'); if (jam && L.length === 2) await snap('pushfold');
        const c = L.findIndex((l) => /^(Check|Call)/.test(l)), ai = L.findIndex((l) => /^All-in/.test(l)), r = L.findIndex((l) => /^(Raise|Bet)/.test(l));
        const i = /Preflop, pot/.test(t) ? (h % 3 === 0 && ai >= 0 ? ai : r >= 0 ? r : L.length === 2 && ai >= 0 ? ai : c >= 0 && h % 2 ? c : 0) : (h + asked) % 3 === 0 && r >= 0 ? r : c;
        const was = await p.locator('.pb-slot').count();
        await act.nth(Math.max(i, 0)).click();
        // sample the screen while the hand runs on: does the board come street by street after an all-in?
        if (/^(All-in|Call)/.test(L[Math.max(i, 0)])) { const seen = [was]; const t0 = Date.now(); while (Date.now() - t0 < 700) { const n = await p.locator('.pb-slot').count(); if (n !== seen.at(-1)) seen.push(n); } if (seen.length > 1) console.log(`   board cards seen: ${seen.map((x) => 5 - x).join(' -> ')}`); }
        await p.waitForTimeout(120);
      }
      if (done) break; await next.first().click(); await p.waitForTimeout(150);
    }
    await p.close();
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
