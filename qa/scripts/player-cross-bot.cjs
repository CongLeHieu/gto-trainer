// Cross-check of poker-critic-play on the real screen: node ... <spot> <seat|-> <bot> <hands> <aggro|call|jam|3bet> ; logs what each decision offers, screenshots the telling ones, ends a hidden session with a guess
const { chromium } = require('playwright');
const [,, spot, seat, bot, hands, style] = process.argv, OUT = __dirname + '/../reports/realism-1/crosscheck/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:4174/');
  await p.getByRole('button', { name: 'Đấu bot', exact: true }).click();
  await p.getByLabel('Đối thủ').selectOption(bot); await p.getByLabel('Bàn đấu').selectOption(spot);
  const s = p.getByLabel('Bạn ngồi'); if (seat !== '-' && await s.isEnabled()) await s.selectOption(seat).catch(async () => console.log('SEATS', await s.innerHTML()));
  await p.getByRole('button', { name: 'Chia bài' }).click();
  const act = p.locator('.pb-do .pfd-act:enabled'), next = p.locator('.pb-do button.primary:enabled', { hasText: 'Ván tiếp' });
  const shots = {}; const snap = async (k) => { if ((shots[k] = (shots[k] || 0) + 1) <= 1) await p.screenshot({ path: `${OUT}bot-${spot}-${bot}-${k}.png`, fullPage: true }); };
  for (let h = 1; h <= +hands; h++) {
    for (let step = 0; ; step++) {
      const t0 = Date.now(); await act.first().or(next).waitFor({ timeout: 90000 }); const ms = Date.now() - t0;
      const t = (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' | ').replace(/^.*?(Bot · )/, '$1');
      if (await next.isVisible()) { console.log(`H${h} END ${ms}ms :: ${t.slice(0, 1100)}`); break; }
      const L = (await act.allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
      const board = 5 - await p.locator('.pb-slot').count();
      const kind = board === 0 ? 'pre' : board === 3 ? 'flop' : board === 4 ? 'turn' : 'river';
      const facing = L.some((l) => /^Call/.test(l)), ai = L.some((l) => /^All-in/.test(l)), raise = L.some((l) => /^Raise/.test(l));
      const tag = `${kind}${facing ? '-facing' : ''}${facing && !raise && !ai ? '-NOREraise' : ''}${ai ? '-ai' : ''}`;
      console.log(`H${h} ${tag} [${L.join(' / ')}] ${ms}ms :: ${t.slice(0, 420)}`); await snap(tag);
      const r = L.map((l, i) => [l, i]).filter(([l]) => /^(Raise|Bet|3-bet)/.test(l)).map((x) => x[1]), c = L.findIndex((l) => /^(Check|Call)/.test(l)), j = L.findIndex((l) => /^All-in/.test(l));
      let i = c < 0 ? (r[0] ?? j) : c;
      if ((style === "aggro" || style === "hid") && r.length && !(kind === 'pre' && c >= 0)) i = r[0];
      if (style === '3bet' && r.length) i = r[0];
      if (style === 'jam' && j >= 0 && h % 2) i = j;
      await act.nth(i).click(); await p.waitForTimeout(250);
    }
    if (bot === 'hidden' || h < +hands) { if (h < +hands) { await next.click(); await p.waitForTimeout(300); } }
  }
  if (bot === 'hidden') {
    await p.screenshot({ path: OUT + 'hidden-notes.png', fullPage: true }); console.log('NOTES', await p.locator('main').innerText());
    await p.locator('.pb-types input').nth(+(process.argv[7] || 1)).check(); await p.getByRole('button', { name: 'Đoán và xem đáp án' }).click(); await p.waitForTimeout(500);
    await p.screenshot({ path: OUT + 'hidden-answer.png', fullPage: true }); console.log('ANSWER', await p.locator('main').innerText());
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
