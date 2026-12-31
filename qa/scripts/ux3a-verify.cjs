// UX-3a: Back closes panels and restores the scroll, the plan bar stays, drill settings fold on a phone. node qa/scripts/ux3a-verify.cjs [baseUrl] [shotDir]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4175/', SHOTS = process.argv[3];
const rec = (n, ok, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  -- ${typeof d === 'string' ? d : JSON.stringify(d)}`); if (!ok) process.exitCode = 1; };
const sec = (p, s) => p.locator('.main-nav button', { hasText: s }).click();
const view = (p, v) => p.locator('.section-nav').getByRole('button', { name: v, exact: true }).click();
const at = (p) => p.evaluate(() => [document.querySelector('.main-nav .active')?.textContent, document.querySelector('.section-nav .active')?.textContent].filter(Boolean).join('/'));
const y = (p) => p.evaluate(() => Math.round(scrollY));
(async () => {
  const b = await chromium.launch();
  const phone = async () => { const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); p.setDefaultTimeout(30000); p.on('pageerror', (e) => rec('no page error', false, e.message)); await p.goto(BASE); return p; };
  const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });
  const run = (f) => f().catch((e) => rec('script finished', false, e.message.slice(0, 300)));
  await Promise.all([
    async () => {
      const p = await phone(); await sec(p, 'Tra cứu'); await view(p, 'ICM');
      const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      await p.locator('.settings-btn').click(); await d.waitFor(); await p.goBack(); await d.waitFor({ state: 'detached' });
      rec('Back closes the settings, the view stays', (await at(p)) === 'Tra cứu/ICM', await at(p));
      await p.locator('.settings-btn').click(); await d.getByRole('button', { name: 'Huỷ' }).click(); await d.waitFor({ state: 'detached' });
      await p.locator('.hdr-help').click(); await p.locator('dialog.gl').waitFor(); await p.goBack(); await p.locator('dialog.gl').waitFor({ state: 'detached' });
      rec('Back closes the glossary', (await at(p)) === 'Tra cứu/ICM', await at(p));
      await p.locator('.settings-btn').click(); await d.getByRole('button', { name: 'Lưu' }).click(); await d.waitFor({ state: 'detached' });
      await p.goBack(); await p.waitForTimeout(400); rec('after a panel was closed by its button, one Back leaves the view', (await at(p)) === 'Tra cứu/Lời giải', await at(p));
      await p.goForward(); await p.waitForTimeout(300); rec('Forward returns', (await at(p)) === 'Tra cứu/ICM', await at(p));
      // The glossary over the open settings: Back closes them one by one.
      await p.locator('.settings-btn').click(); await d.waitFor(); await p.evaluate(() => document.querySelector('.hdr-help').click()); await p.locator('dialog.gl').waitFor();
      await p.goBack(); await p.locator('dialog.gl').waitFor({ state: 'detached' }); const under = await d.isVisible(); await p.waitForTimeout(200); await p.goBack(); await d.waitFor({ state: 'detached' });
      rec('two panels: Back closes the top one, then the other', under && (await at(p)) === 'Tra cứu/ICM', await at(p));
      await p.locator('.settings-btn').click(); await d.getByRole('button', { name: 'Huỷ' }).click(); await sec(p, 'Chơi'); await p.waitForTimeout(200); await p.goBack(); await p.waitForTimeout(400);
      rec('panel closed, then another section at once: one Back returns', (await at(p)) === 'Tra cứu/ICM', await at(p));
    },
    async () => {
      const p = await phone(); await sec(p, 'Tra cứu'); await view(p, 'ICM'); await p.locator('.icm-table').first().waitFor(); await p.waitForTimeout(800);
      await p.evaluate(() => scrollTo(0, 500)); await shot(p, 'icm'); await sec(p, 'Hôm nay'); await p.waitForTimeout(300); rec('a new view opens at its top', (await y(p)) === 0, await y(p));
      await p.goBack(); await p.waitForTimeout(1200); rec('Back returns to the scroll position', Math.abs((await y(p)) - 500) < 3, await y(p));
      await p.reload(); await p.waitForTimeout(2000); rec('a reload too', Math.abs((await y(p)) - 500) < 3, `${await at(p)} ${await y(p)}`);
    },
    async () => {
      const p = await phone(); await p.locator('.tp-steps button').first().click(); await p.locator('.tp-bar').waitFor(); await p.locator('.dr-actions button:enabled').first().waitFor();
      const h = await p.evaluate(() => ({ setup: document.querySelector('.dr-setup').offsetHeight, line: document.querySelector('.dr-setup-line').textContent, cards: Math.round(document.querySelector('.dr-spot').getBoundingClientRect().top + scrollY) }));
      rec('push/fold: settings are one line above the hand', h.setup === 0 && h.cards < 480, h); await shot(p, 'pushfold');
      await p.getByRole('button', { name: 'Chơi tay đầu tiên' }).click(); rec('"Chơi tay đầu tiên" with folded settings goes to the hand', await p.evaluate(() => !!document.activeElement.closest('.dr-actions')));
      await p.getByRole('button', { name: 'Đổi cài đặt' }).click(); rec('they open again', (await p.locator('.dr-setup').isVisible()) && (await p.locator('.dr-start').isVisible())); await shot(p, 'pushfold-open');
      await p.locator('.tp-bar button').click(); await p.locator('.tp-steps').waitFor(); await p.goBack(); await p.waitForTimeout(400);
      rec('plan, then Back: the bar is still there', (await p.locator('.tp-bar').count()) === 1, await at(p));
      await p.goBack(); await p.waitForTimeout(300); await p.goForward(); await p.waitForTimeout(400); rec('Back and Forward: still there', (await p.locator('.tp-bar').count()) === 1, await at(p));
      await view(p, 'Preflop 15–60bb'); await p.locator('.dr-start').click(); await p.locator('.dr-actions button:enabled').first().waitFor();
      rec('preflop: folded as well', (await p.evaluate(() => document.querySelector('.dr-setup').offsetHeight)) === 0); await shot(p, 'preflop');
    },
    async () => {
      const p = await phone(); const bad = [];
      for (const [s, v] of [['Hôm nay'], ['Luyện tập', 'Push/fold ≤ 20bb'], ['Luyện tập', 'Preflop 15–60bb'], ['Tra cứu', 'Lời giải'], ['Tra cứu', 'Bảng push/fold'], ['Tra cứu', 'Range'], ['Tra cứu', 'Equity'], ['Tra cứu', 'ICM']]) {
        await sec(p, s); if (v) await view(p, v); await p.waitForTimeout(700); await shot(p, 'v-' + (v || s).replace(/\W+/g, '_'));
        bad.push(...await p.evaluate((n) => [...document.querySelectorAll('summary, .hdr-help, .intro button:not(.term), .tp-start button.link, .row > button.link')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 34).map((e) => `${n}: ${e.textContent.slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}`), v || s));
        const o = await p.evaluate(() => document.documentElement.scrollWidth); if (o > 390) bad.push(`${v || s}: ${o}px wide`);
        if (!(await p.locator('main h2').count())) bad.push(`${v || s}: no title`);
      }
      rec('views: titles, touch targets, no sideways scroll', !bad.length, bad);
      await p.setViewportSize({ width: 320, height: 640 }); await p.waitForTimeout(300); // it fits at 390
      rec('no sideways scroll at 320 px', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 320);
      rec('ICM table fades at the right edge', await p.evaluate(() => { const e = document.querySelector('.scroll-x'); return e.scrollWidth > e.clientWidth && parseFloat(getComputedStyle(e).getPropertyValue('--more')) > 0; }));
    },
  ].map(run));
  await b.close();
})();
