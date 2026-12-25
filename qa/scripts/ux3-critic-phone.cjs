// Phone 390x844 and 375x667: a push/fold drill hand, a preflop drill hand, a bot hand, a tourney run: are decision buttons under the bar?
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4175/', OUT = __dirname + '/../reports/UX-3/ux/';
const probe = () => {
  const nav = document.querySelector('.main-nav').getBoundingClientRect();
  return { y: Math.round(scrollY), H: document.documentElement.scrollHeight, navTop: Math.round(nav.top), focus: (document.activeElement.innerText || document.activeElement.tagName).slice(0, 30),
    btns: [...document.querySelectorAll('main button')].filter((b) => /^(fold|call|check|bet|raise|shove|all|limp|open|3-bet|ván tiếp|tiếp|tay tiếp|chia)/i.test(b.innerText.trim())).map((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [b.innerText.replace(/\n/g, ' ').slice(0, 26), Math.round(r.top) + '-' + Math.round(r.bottom), 'h' + Math.round(r.height), e && b.contains(e) ? 'ok' : e ? 'COVERED:' + (e.closest('.main-nav') ? 'nav' : e.className) : 'OFFSCREEN'].join(' '); }) };
};
(async () => {
  const b = await chromium.launch();
  await Promise.all([[390, 844], [375, 667]].map(async ([width, height]) => {
    const p = await (await b.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true })).newPage(); p.setDefaultTimeout(9000);
    const log = [], shot = async (n) => { log.push(n + ' ' + JSON.stringify(await p.evaluate(probe))); await p.screenshot({ path: `${OUT}play-${n}-${width}.png` }); };
    const dec = p.locator('main button').filter({ hasText: /^(fold|call|check)/i });
    await p.goto(URL); await p.waitForTimeout(500);
    for (const [s, v, start] of [['Luyện tập', 'Push/fold', 'Bắt đầu drill'], ['Luyện tập', 'Preflop', 'Bắt đầu drill'], ['Chơi', 'Đấu bot', 'Chia bài'], ['Chơi', 'cả giải', 'Bắt đầu giải'], ['Chơi', 'tay đôi', 'Bắt đầu giải']]) {
      const n = { 'Push/fold': 'pf', Preflop: 'pre', 'Đấu bot': 'bot', 'cả giải': 'run', 'tay đôi': 'mini' }[v];
      try {
        await p.locator('.main-nav button', { hasText: s }).tap(); await p.locator('.section-nav button', { hasText: v }).tap();
        await p.locator('main button', { hasText: start }).first().tap();
        await dec.first().waitFor(); await p.waitForTimeout(500); await shot(n + '-1');
        await dec.last().tap(); await p.waitForTimeout(1200); await shot(n + '-2');
      } catch (e) { log.push(n + ' ERR ' + e.message.split('\n').slice(0, 5).join(" ")); await shot(n + '-err').catch(() => {}); }
    }
    console.log('=== ' + width + '\n' + log.join('\n'));
  }));
  await b.close();
})();
