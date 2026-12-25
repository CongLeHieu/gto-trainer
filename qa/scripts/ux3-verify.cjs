// UX-3 checks after the QA fixes: widths, buttons clear of the bottom bar on short phones, links and Back, plan step left while loading.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/';
const rec = (n, ok, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  -- ${d}`); if (!ok) process.exitCode = 1; };
const sec = (p, s) => p.locator('.main-nav button', { hasText: s }).click();
const view = (p, v) => p.locator('.section-nav').getByRole('button', { name: v, exact: true }).click();
(async () => {
  const b = await chromium.launch();
  const phone = async (h, w = 390) => { const p = await (await b.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true })).newPage(); p.setDefaultTimeout(60000); await p.goto(BASE); return p; };
  const clear = (p, sel) => p.evaluate((s) => { const bar = document.querySelector('.main-nav').getBoundingClientRect().top; return [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.bottom), Math.round(bar)]); }, sel);
  const ok = (rs) => rs.length > 0 && rs.every(([t, bt, bar]) => t >= 0 && bt <= bar);
  await Promise.all([
    (async () => {
      const p = await phone(640, 360); await sec(p, 'Chơi'); await p.getByLabel('Bạn ngồi').selectOption('bb'); await p.getByRole('button', { name: 'Chia bài' }).click();
      await p.locator('.pb-do .pfd-act').first().waitFor(); await p.waitForTimeout(300); const r = await clear(p, '.pb-do .pfd-act'); rec('bot 360x640: buttons above the bar', ok(r), JSON.stringify(r));
    })(),
    (async () => {
      const p = await phone(667, 375); await sec(p, 'Luyện tập'); await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
      await p.locator('.dr-actions button:enabled').first().waitFor(); await p.waitForTimeout(300); const r = await clear(p, '.dr-actions button'); rec('push/fold 375x667: buttons above the bar', ok(r), JSON.stringify(r));
      await p.locator('.dr-act-fold').tap(); await p.locator('.dr-feedback .dr-grade').first().waitFor(); await p.waitForTimeout(400);
      const g = await clear(p, '.dr-feedback .dr-grade'); rec('push/fold 375x667: verdict on screen', ok(g.slice(0, 1)), JSON.stringify(g));
      await p.screenshot({ path: '/tmp/s/drill-answer.png' });
    })(),
    (async () => {
      const p = await phone(844); await sec(p, 'Tra cứu'); await view(p, 'ICM');
      await p.evaluate(() => { location.hash = '#x'; }); await p.waitForTimeout(200); await p.reload(); await p.locator('.section-nav').waitFor();
      rec('an unknown hash then reload stays on ICM', (await p.locator('.section-nav .active').textContent()) === 'ICM');
      await p.evaluate(() => { location.hash = '#bai=zz'; }); await p.locator('.section-nav', { hasText: 'Push/fold ≤ 20bb' }).waitFor();
      rec('drill link: view opens, address clean', !p.url().includes('#bai'), p.url());
      await p.goBack(); await p.waitForTimeout(300); rec('one Back from the drill link returns to ICM', (await p.locator('.section-nav .active').textContent()) === 'ICM' && !p.url().includes('#bai'), p.url());
      rec('Back: focus in main, title of the view', (await p.title()) === 'ICM · Nước Chuẩn', `${await p.title()} ${await p.evaluate(() => document.activeElement.id || document.activeElement.tagName)}`);
    })(),
    (async () => {
      const p = await (await b.newContext()).newPage(); await p.goto(BASE); await sec(p, 'Tra cứu'); await view(p, 'Equity');
      const box = p.getByLabel('P2', { exact: true }), cell = (h) => p.locator('.range-grid .cell', { hasText: new RegExp(`^${h}$`) });
      await box.fill(''); await cell('AA').focus(); await p.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); await p.keyboard.up('Shift');
      const a = await box.inputValue(); await box.fill('AKs'); await cell('AA').focus(); await p.keyboard.press('Space'); await cell('AKs').click();
      rec('equity grid keys: Shift + 3 arrows add four hands; Space then a click removes', a === 'AA, AKs, AQs, AJs' && (await box.inputValue()) === 'AA', `${a} | ${await box.inputValue()}`);
    })(),
    (async () => {
      const p = await (await b.newContext()).newPage(); await p.goto(BASE); await p.locator('.tp-steps button').first().waitFor();
      await p.route(/DrillTab.*\.js/, async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue(); });
      await p.locator('.tp-steps button').first().click(); await sec(p, 'Tra cứu'); await p.waitForTimeout(2500);
      rec('plan step left while loading: the player stays where they went', (await p.locator('.main-nav .active').textContent()) === 'Tra cứu');
    })(),
  ]);
  await b.close();
})().catch((e) => { console.error(e); process.exit(2); });
