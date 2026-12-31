// Plays 4-player heads-up knockouts on a phone with a simple rule until one reaches the end of the final; checks the chips add up to 4,000 after every hand.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  let bad = 0, hands = 0, ends = [], stuck = 0, shot = false;
  await Promise.all([0, 1, 2, 3].map(async (w) => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    p.on('pageerror', (e) => console.log('ERR', e.message)); p.setDefaultTimeout(15000);
    await p.goto('https://gto-trainer-hazel.vercel.app');
    await p.locator('nav button', { hasText: 'Chơi' }).first().click();
    await p.locator('button', { hasText: 'Giải tay đôi' }).first().click();
    await p.getByLabel('Số người').selectOption({ label: '4 người (2 trận)' }); await p.getByLabel('Tốc độ blind').selectOption({ label: 'Nhanh (4 ván mỗi mức)' });
    await p.locator('button', { hasText: 'Bắt đầu giải' }).click();
    const end = Date.now() + 200e3; let last = '';
    while (Date.now() < end) {
      await p.waitForTimeout(300);
      const btns = await p.locator('main button:visible:enabled').allInnerTexts(); const t = await p.locator('main').innerText();
      const go = async (x) => p.locator('main button:visible:enabled', { hasText: x }).first().click({ timeout: 4000 }).catch(() => {});
      const over = btns.find((x) => /^Đấu giải mới/.test(x));
      if (over) {
        const head = t.split('\n').filter(Boolean).slice(1, 3).join(' / '); ends.push(head);
        if (/vô địch|hạng 2/i.test(head)) { console.log('W', w, t.replace(/\n+/g, ' ').slice(0, 500), '\n...', t.slice(t.indexOf('Tổng kết giải')).replace(/\n+/g, ' ').slice(0, 900)); await p.screenshot({ path: process.argv[2] + `/final-${w}.png`, fullPage: true }); if (shot) return; shot = true; }
        await go(/^Đấu giải mới/); continue;
      }
      const nxt = btns.find((x) => /^(Ván tiếp|Vào trận sau)/.test(x));
      if (nxt) { const m = t.match(/Bạn ([\d.]+)\s+Bot ([\d.]+)/); hands++; if (m) { const s = +m[1].replace(/\./g, '') + +m[2].replace(/\./g, ''); if (s !== 4000) { bad++; console.log('SUM', s, m[0]); } } await go(/^(Ván tiếp|Vào trận sau)/); continue; }
      const x = btns.find((y) => /^Raise 2\.2/.test(y)) ?? btns.find((y) => /^Call/.test(y)) ?? btns.find((y) => /^Check/.test(y)) ?? btns.find((y) => /^All-in/.test(y)); if (x) await go(x);
    }
  }));
  console.log({ hands, bad, ends }); await b.close();
})();
