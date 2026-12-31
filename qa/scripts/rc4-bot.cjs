// Realism 4 checker: bot game on screen. Plays N hands against each flawed bot with natural lines and prints every exploit reason with its hand.
const { chromium } = require('playwright'); const N = +(process.argv[2] ?? 8);
const bots = [['Hay bluff', 'BB (bot open)', 'BTN – BB, 40bb'], ['Call quá rộng', 'BB (bot open)', 'SB – BB, 25bb'], ['Call 3-bet nhẹ', 'BB (bot open)', 'CO – BB, 30bb'], ['Fold quá nhiều', 'BTN (bạn open)', 'BTN – BB, 40bb']];
(async () => {
  const b = await chromium.launch();
  await Promise.all(bots.map(async ([bot, seat, table]) => {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(30000); const out = [];
    p.on('pageerror', (e) => out.push('PAGEERROR ' + e.message));
    await p.goto('http://localhost:4177');
    await p.locator('nav button, header button', { hasText: /^Chơi$/ }).first().click();
    await p.getByLabel('Đối thủ').first().selectOption({ label: bot }); await p.getByLabel('Bàn đấu').first().selectOption({ label: table });
    await p.getByLabel('Bạn ngồi').first().selectOption({ label: seat }).catch(() => {});
    await p.locator('button', { hasText: /^Chia bài/ }).click();
    let hands = 0, k = 0;
    while (hands < N && k++ < N * 15) {
      await p.waitForTimeout(400);
      const btns = await p.locator('main button:visible:enabled').allInnerTexts();
      if (btns.some((x) => x.startsWith('Ván tiếp'))) {
        hands++; const t = (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' ');
        const cards = t.match(/Bạn · .*?((?:[2-9TJQKA][♠♥♦♣] ?){2})/), rev = t.slice(t.indexOf('Xem lại ván'));
        const rows = rev.split(/(?=(?:Preflop|Flop|Turn|River) (?:Bạn|Bot):)/).filter((x) => (process.argv[3] ? /Trước bot này tốt nhất/ : /Trước bot này tốt nhất|Khai thác|hiếm khi đi tới/).test(x));
        out.push(`-- hand ${hands} ${(t.match(/(Bạn|Bot) thắng.*?Bot: [^.]*\.|(Bạn|Bot) thắng.*?fold\./) || [''])[0].slice(0, 200)} ${cards ? cards[1] : ''}`); rows.forEach((r) => out.push('   ' + r.slice(0, 620)));
        await p.locator('button', { hasText: /^Ván tiếp/ }).click(); continue;
      }
      const pick = (...re) => { for (const r of re) { const x = btns.find((y) => r.test(y)); if (x) return x; } };
      const c = k % 3 === 0 ? pick(/^Check/, /^Call/, /^Bet/) : pick(/^3-bet/, /^Raise 2/, /^Bet [\d.]+bb/, /^Raise/, /^Call/, /^Check/);
      if (c) await p.locator('main button:visible:enabled', { hasText: c }).first().click().catch(() => {});
    }
    console.log(`\n##### ${bot} ${seat} ${table}\n${out.join('\n')}`); await p.context().close();
  }));
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
