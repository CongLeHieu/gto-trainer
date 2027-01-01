// Plays hands against the bot in a headless browser: node qa/scripts/play-bot.cjs [baseUrl] [hands] [screenshotDir] ; the spots take turns over the viewports: SPOTS=btn40,co30 ; so do the opponents: BOTS=floater,light3bet (bots.ts ids, or hidden: ends with a guess)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/', HANDS = +(process.argv[3] || 4), SHOTS = process.argv[4];
(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const rec = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
  const spots = (process.env.SPOTS || 'btn40').split(',');
  for (const [k, [name, width, height]] of [['desktop', 1280, 900], ['phone', 390, 844]].entries()) {
    const bot = (process.env.BOTS || 'gto').split(','), id = bot[k % bot.length];
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(BASE);
    await page.locator('.main-nav button', { hasText: 'Chơi' }).click();
    await page.getByRole('button', { name: 'Đấu bot', exact: true }).click();
    await page.getByLabel('Đối thủ').selectOption(id);
    await page.getByLabel('Bàn đấu').selectOption(spots[k % spots.length]);
    await page.getByRole('button', { name: 'Chia bài' }).click();
    const ends = [], waits = [];
    let deepest = 0;
    for (let h = 0; h < HANDS; h++) {
      // enabled only: the finished hand stays on screen, its button disabled, until the next one is dealt
      const next = page.locator('.pb-do button.primary:enabled', { hasText: 'Ván tiếp' });
      const option = page.locator('.pb-do .pfd-act');
      let asked = 0;
      for (;;) {
        const t0 = Date.now();
        await option.first().or(next).waitFor({ timeout: 60000 });
        waits.push(Date.now() - t0);
        if (await next.isVisible()) break;
        const backs = await page.locator('.pb-table .ov-cards').count();
        if (backs !== 1) rec(`${name}: bot cards hidden while playing`, false, String(backs));
        if (SHOTS && asked === 1 && h === 0) await page.screenshot({ path: `${SHOTS}/${name}-play.png`, fullPage: true });
        const box = await option.last().boundingBox();
        if (box.y + box.height > height) rec(`${name}: buttons on screen`, false, `${Math.round(box.y + box.height)} > ${height}`);
        asked++;
        const labels = await option.allTextContents();
        const calls = labels.findIndex((l) => /^(Check|Call)/.test(l));
        const raise = labels.findIndex((l) => /^(Raise|Bet)/.test(l));
        const i = labels[0].startsWith('Fold') && calls < 0 ? raise : (h + asked) % 3 === 0 && raise >= 0 && asked > 1 ? raise : Math.max(calls, 0);
        await option.nth(i).click();
      }
      deepest = Math.max(deepest, await page.locator('.ov-board .card:not(.ov-slot)').count());
      ends.push((await page.locator('.pb-outcome').textContent()).trim());
      if (SHOTS && (await page.locator('.ov-board .card:not(.ov-slot)').count()) === 5) await page.screenshot({ path: `${SHOTS}/${name}-end.png`, fullPage: true });
      if ((await page.locator('.pb-table .ov-cards').count()) !== 0) rec(`${name}: bot cards shown after the hand`, false);
      if (id === 'hidden' && (await page.locator('.pb-two').count())) rec(`${name}: the type stays hidden`, false);
      const lines = await page.locator('.pb-setup').count();
      if (lines !== 1) rec(`${id}: one setup line after hand ${h + 1}`, false, `${lines}`);
      if (h < HANDS - 1 || id !== 'hidden') await next.click();
    }
    if (id === 'hidden') {
      await page.locator('.pb-types input').nth(1).check();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-guess.png`, fullPage: true });
      await page.reload(); // an open session survives
      await page.locator('.main-nav button', { hasText: 'Chơi' }).click();
    await page.getByRole('button', { name: 'Đấu bot', exact: true }).click();
      await page.locator('.pb-types input').nth(1).check();
      rec(`${name}: the session survives a reload`, new RegExp(`${HANDS} ván`).test(await page.locator('.pb-hidden').textContent()) && (await page.getByLabel('Bàn đấu').isDisabled()));
      await page.getByRole('button', { name: 'Đoán và xem đáp án' }).click();
      rec(`${name}: the answer is shown and has the focus`, /đối thủ là/.test(await page.evaluate(() => document.activeElement.textContent)), await page.locator('.pb-hidden h3').textContent());
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-answer.png`, fullPage: true });
    }
    rec(`${name}: ${HANDS} hands played to the end`, ends.length === HANDS, ends.join(' | '));
    if (id !== 'gto' && id !== 'hidden') rec(`${name}: exploit grades against ${id}`, /cách khai thác tốt nhất/.test(await page.locator('.two-col').textContent()));
    rec(`${name}: a hand reached the river`, deepest === 5);
    rec(`${name}: longest wait for the bot`, Math.max(...waits) < 30000, `${Math.max(...waits)} ms`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    rec(`${name}: no sideways scroll`, over <= 0, String(over));
    rec(`${name}: no console errors`, errors.length === 0, errors.join(' | '));
    await page.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
