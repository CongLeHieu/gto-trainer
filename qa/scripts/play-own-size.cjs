// Types bet sizes of the player's own against the bot: node qa/scripts/play-own-size.cjs [baseUrl] [screenshotDir]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/', SHOTS = process.argv[3];
(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const rec = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
  await Promise.all([['desktop', 1280, 900], ['phone', 390, 844]].map(async ([name, width, height]) => {
    const page = await browser.newPage({ viewport: { width, height } }), errors = [], typed = { Flop: 0, Turn: 0, River: 0 }, boards = new Set();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(BASE);
    await page.locator('.main-nav button', { hasText: 'Chơi' }).click();
    await page.getByRole('button', { name: 'Đấu bot', exact: true }).click();
    await page.getByLabel('Đối thủ').selectOption(name === 'phone' ? 'station' : 'gto');
    await page.getByRole('button', { name: 'Chia bài' }).click();
    const next = page.locator('.pb-do button.primary:enabled', { hasText: 'Ván tiếp' }), option = page.locator('.pb-do .pfd-act');
    for (let h = 0, end = Date.now() + 50000; h < 14 && Date.now() < end; h++) {
      for (let k = 0; ; k++) {
        await option.first().or(next).waitFor({ timeout: 60000 });
        if (await next.isVisible()) break;
        const own = page.locator('#pb-own'), street = (await page.locator('.dr-prompt').textContent()).split(',')[0];
        const log = await page.locator('.pb-log').textContent();
        if ((await own.count()) && k < 6 && (h + k) % 2 === 0) {
          const [lo, hi] = (await own.getAttribute('placeholder')).split('–').map(Number);
          const to = Math.min(hi, Math.round(10 * (lo + 0.12 * (hi - lo))) / 10);
          await own.fill('0.2');
          if (await page.locator('.pb-own button').isEnabled()) rec(`${name}: a size under the minimum is refused`, false);
          await own.fill(String(to));
          const box = await page.locator('.pb-own button').boundingBox();
          if (box.y + box.height > height) rec(`${name}: own size on screen (${street})`, false, `${Math.round(box.y + box.height)}`);
          if (SHOTS && !typed[street]) await page.screenshot({ path: `${SHOTS}/${name}-${street}.png` });
          typed[street]++;
          await own.press('Enter');
        } else {
          const labels = await option.allTextContents(), c = labels.findIndex((l) => /^(Check|Call)/.test(l));
          const jam = labels.findIndex((l) => /^All-in/.test(l));
          await option.nth(h % 5 === 4 && jam >= 0 ? jam : c >= 0 ? c : labels.length > 1 ? 1 : 0).click();
        }
        await page.waitForFunction((x) => document.querySelector('.pb-log').textContent !== x, log, { timeout: 60000 });
        boards.add(5 - (await page.locator('.pb-slot').count()));
      }
      if (SHOTS && h === 0) await page.screenshot({ path: `${SHOTS}/${name}-end.png`, fullPage: true });
      const log = await page.locator('.pb-log').textContent();
      await next.click();
      await page.waitForFunction((x) => document.querySelector('.pb-log').textContent !== x, log, { timeout: 60000 });
    }
    rec(`${name}: own sizes typed on every street`, Object.values(typed).every(Boolean), JSON.stringify(typed));
    rec(`${name}: no page errors`, !errors.length, errors.join(' | '));
  }));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
