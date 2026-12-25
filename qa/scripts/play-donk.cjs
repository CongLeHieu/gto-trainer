// The player in the BB chooses on every street (donk bets, all-in over a raise): node qa/scripts/play-donk.cjs [baseUrl] [screenshotDir]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/', SHOTS = process.argv[3], HANDS = 6;
(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const rec = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
  for (const [name, width, height] of [['desktop', 1280, 900], ['phone', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.locator('.main-nav button', { hasText: 'Chơi' }).click();
    await page.getByRole('button', { name: 'Đấu bot', exact: true }).click();
    await page.getByLabel('Đối thủ').selectOption('gto');
    await page.getByLabel('Bàn đấu').selectOption('btn40');
    await page.getByLabel('Bạn ngồi').selectOption('bb');
    await page.getByRole('button', { name: 'Chia bài' }).click();
    const next = page.locator('.pb-do button.primary:enabled', { hasText: 'Ván tiếp' }), option = page.locator('.pb-do .pfd-act');
    const flops = [], raised = [];
    let auto = 0;
    for (let h = 0; h < HANDS; h++) {
      for (;;) {
        await option.first().or(next).waitFor({ timeout: 60000 });
        if (await next.isVisible()) break;
        const labels = await option.allTextContents(), board = 5 - (await page.locator('.pb-slot').count());
        const box = await option.last().boundingBox();
        if (box.y + box.height > height) rec(`${name}: buttons on screen`, false, labels.join(', '));
        const bet = labels.findIndex((l) => l.startsWith('Bet')), call = labels.findIndex((l) => /^(Call|Check)/.test(l));
        if (board === 3) (bet >= 0 ? flops : raised).push(labels.join(', '));
        if (SHOTS && board === 3 && flops.length === 1 && bet >= 0) await page.screenshot({ path: `${SHOTS}/${name}-donk.png` });
        await option.nth(board >= 3 && bet >= 0 ? bet : Math.max(call, 0)).click();
      }
      auto += ((await page.locator('.two-col').textContent()).match(/tự động/g) || []).length;
      if (h < HANDS - 1) await next.click();
    }
    rec(`${name}: the BB can check or bet the flop first`, flops.length > 0 && flops.every((x) => /^Check.*Bet/.test(x)), flops[0]);
    rec(`${name}: a raised bet can be answered with an all-in`, raised.every((x) => /All-in/.test(x)), raised[0] || 'never raised');
    rec(`${name}: no check made for the player`, auto === 0, String(auto));
    rec(`${name}: no page errors`, errors.length === 0, errors.join(' | '));
    await page.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
