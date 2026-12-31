// cycle-2026-12-31 ux-critic: interactive states on production at 390 and 1280.
const { chromium } = require('playwright');
const URL = process.env.URL || 'https://gto-trainer-hazel.vercel.app/', OUT = __dirname + '/../../reports/cycle-2026-12-31/ux/';
const log = [];
async function nav(p, s, i) { await p.locator('.main-nav button', { hasText: s }).click(); if (i != null) await p.locator('.section-nav button').nth(i).click(); await p.waitForTimeout(1500); }
async function shot(p, n, full) { await p.screenshot({ path: OUT + n + '.png', fullPage: !!full }); }
async function btns(p) { return p.evaluate(() => [...document.querySelectorAll('main button')].filter((b) => b.offsetParent).map((b) => b.innerText.replace(/\n/g, ' ').slice(0, 30) + '|' + Math.round(b.getBoundingClientRect().height) + '|' + getComputedStyle(b).backgroundColor).slice(0, 40)); }
(async () => {
  const b = await chromium.launch();
  for (const [w, h, touch] of [[390, 844, true], [1280, 800, false]]) {
    const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    const p = await c.newPage();
    p.on('pageerror', (e) => log.push('PAGEERR ' + e.message));
    await p.goto(URL); await p.waitForSelector('.main-nav');
    const T = (s) => log.push(`[${w}] ${s}`);
    try {
      await nav(p, 'Luyện tập', 0);
      await p.getByRole('button', { name: 'Bắt đầu drill' }).click(); await p.waitForTimeout(2500);
      await shot(p, `pf-hand-${w}`); await shot(p, `pf-hand-${w}-full`, true);
      T('pf buttons ' + JSON.stringify(await btns(p)));
      const ans = p.locator('main button', { hasText: /^(Shove|Fold|Call|All-in)/ }).first();
      await ans.click(); await p.waitForTimeout(1500);
      await shot(p, `pf-answer-${w}`); await shot(p, `pf-answer-${w}-full`, true);
      T('pf after ' + JSON.stringify(await btns(p)));
    } catch (e) { T('pf ERR ' + e.message.slice(0, 200)); }
    try {
      await nav(p, 'Luyện tập', 1);
      await p.getByRole('button', { name: 'Bắt đầu drill' }).click(); await p.waitForTimeout(3000);
      await shot(p, `pre-hand-${w}`); await shot(p, `pre-hand-${w}-full`, true);
      T('pre buttons ' + JSON.stringify(await btns(p)));
      const ans = p.locator('main button', { hasText: /^(Raise|Fold|Call|All-in|Shove|Check|Limp|3-bet|Open)/i }).first();
      await ans.click(); await p.waitForTimeout(1500);
      await shot(p, `pre-answer-${w}-full`, true);
    } catch (e) { T('pre ERR ' + e.message.slice(0, 200)); }
    try {
      await nav(p, 'Chơi', 0);
      await p.getByRole('button', { name: 'Chia bài' }).click(); await p.waitForTimeout(3000);
      await shot(p, `bot-hand-${w}`); await shot(p, `bot-hand-${w}-full`, true);
      T('bot buttons ' + JSON.stringify(await btns(p)));
    } catch (e) { T('bot ERR ' + e.message.slice(0, 200)); }
    try {
      await nav(p, 'Tra cứu', 0);
      await p.getByRole('button', { name: 'Preflop 15–60bb' }).first().click(); await p.waitForTimeout(4000);
      await shot(p, `study-pre-${w}-full`, true);
    } catch (e) { T('studypre ERR ' + e.message.slice(0, 200)); }
    try {
      await nav(p, 'Tra cứu', 3);
      await p.getByRole('button', { name: 'Tính equity' }).click(); await p.waitForTimeout(5000);
      await shot(p, `equity-result-${w}-full`, true);
    } catch (e) { T('eq ERR ' + e.message.slice(0, 200)); }
    try {
      await nav(p, 'Soi hand');
      await p.getByRole('button', { name: 'Phân tích' }).click(); await p.waitForTimeout(800);
      await shot(p, `hands-empty-submit-${w}`);
      await p.locator('textarea').first().fill('hello this is not a hand history'); await p.getByRole('button', { name: 'Phân tích' }).click(); await p.waitForTimeout(1200);
      await shot(p, `hands-garbage-${w}`);
    } catch (e) { T('hands ERR ' + e.message.slice(0, 200)); }
    try {
      await nav(p, 'Tra cứu', 1); await p.getByRole('button', { name: 'Giải', exact: true }).click(); await p.waitForTimeout(800);
      await shot(p, `nash-loading-${w}`); await p.waitForTimeout(8000); await shot(p, `nash-result-${w}-full`, true);
    } catch (e) { T('nash ERR ' + e.message.slice(0, 200)); }
    if (!touch) {
      await nav(p, 'Hôm nay'); await p.mouse.click(5, 790);
      for (let i = 0; i < 4; i++) await p.keyboard.press('Tab');
      await shot(p, 'focus-tab4-1280');
      for (let i = 0; i < 6; i++) await p.keyboard.press('Tab');
      await shot(p, 'focus-tab10-1280');
      T('focused ' + await p.evaluate(() => document.activeElement.outerHTML.slice(0, 160)));
    }
    await c.close();
  }
  await b.close(); console.log(log.join('\n'));
})();
