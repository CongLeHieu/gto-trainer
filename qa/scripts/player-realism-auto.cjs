// Plays Đấu bot hands across tables/seats/bots, logs every decision with pot/stack totals. node ... <spot> <seat> <bot> <hands> [style]
const { chromium } = require('playwright');
const [,, spot, seat, bot, hands, style = 'mix'] = process.argv;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:4174/');
  await p.getByRole('button', { name: 'Đấu bot', exact: true }).click();
  await p.getByLabel('Đối thủ').selectOption(bot);
  await p.getByLabel('Bàn đấu').selectOption(spot);
  if (await p.getByLabel('Bạn ngồi').isEnabled()) await p.getByLabel('Bạn ngồi').selectOption(seat); else console.log('seat locked:', await p.getByLabel('Bạn ngồi').inputValue());
  await p.getByRole('button', { name: 'Chia bài' }).click();
  const act = p.locator('.pb-do .pfd-act:enabled'), next = p.locator('.pb-do button.primary:enabled', { hasText: 'Ván tiếp' });
  let n = 0;
  for (let h = 1; h <= +hands; h++) {
    console.log(`\n== ${spot}/${seat}/${bot} hand ${h}`);
    for (;;) {
      const t0 = Date.now();
      await act.first().or(next).waitFor({ timeout: 90000 });
      const ms = Date.now() - t0;
      const panel = (await p.locator('.panel, section, .card').filter({ has: p.locator('.pb-do') }).last().innerText().catch(() => p.locator('main').innerText())).replace(/\s*\n\s*/g, ' | ');
      const num = (re) => [...panel.matchAll(re)].map((m) => +m[1].replace(',', '.'));
      const st = num(/còn ([\d.,]+)bb/g), pot = num(/Pot ([\d.,]+)bb/g)[0];
      const total = (st[0] + st[1] + pot).toFixed(1);
      if (await next.isVisible()) { console.log(`END total=${total} ${ms}ms :: ${panel.replace(/^.*?Bot ·/, 'Bot ·').slice(0, 900)}`); break; }
      const L = await act.allInnerTexts();
      console.log(`? total=${total} ${ms}ms :: ${panel.replace(/^.*?(Bot · \w+ \| còn)/, '$1').slice(0, 700)}`);
      n++;
      const find = (re) => L.findIndex((l) => re.test(l));
      const r = L.map((l, i) => [l, i]).filter(([l]) => /^(Raise|Bet|3-bet|4-bet|Open)/.test(l)).map((x) => x[1]);
      const c = find(/^(Check|Call)/), ai = find(/^All-in/);
      let i = c < 0 ? (r[0] ?? 0) : c;
      if (style === 'aggro' && r.length) i = r[n % r.length];
      if (style === 'mix' && r.length && n % 3 === 0) i = r[n % r.length];
      if (style === 'jam' && ai >= 0) i = ai;
      console.log('   -> ' + L[i].replace(/\s+/g, ' '));
      await act.nth(i).click(); await p.waitForTimeout(350);
    }
    if (h < +hands) { await next.click(); await p.waitForTimeout(500); }
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
