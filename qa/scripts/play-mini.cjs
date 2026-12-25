// Plays the mini-tournament in a headless browser: node qa/scripts/play-mini.cjs [baseUrl] [hands] [screenshotDir]
// Desktop plays normally; the phone run starts from a stored short-stacked final (push/fold, then the end of the tournament).
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/', HANDS = +(process.argv[3] || 6), SHOTS = process.argv[4];
const KEY = 'gto.miniTourney';
(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const rec = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
  await Promise.all([['desktop', 1280, 900], ['phone', 390, 844]].map(async ([name, width, height]) => {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const shot = (x) => (SHOTS ? page.screenshot({ path: `${SHOTS}/mini-${name}-${x}.png`, fullPage: true }) : null);
    const open = async () => { await page.goto(BASE); await page.getByRole('button', { name: 'Trainer', exact: true }).click().catch(() => {}); await page.getByRole('button', { name: 'Giải tay đôi', exact: true }).click(); };
    await open();
    await shot('setup');
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const next = page.locator('.pb-do button.primary:enabled'), option = page.locator('.pb-do .pfd-act'), end = page.locator('.pm-finish');
    const chips = async () => (await page.locator('.pm-chips b').allTextContents()).map((x) => +x.replace('.', ''));
    let hand = 0, asked = 0, deepest = 0, longest = 0;
    const play = async () => { // one hand to its end
      for (;;) {
        const t0 = Date.now();
        await option.first().or(next).or(end).first().waitFor({ timeout: 60000 });
        longest = Math.max(longest, Date.now() - t0);
        if ((await next.count()) || (await end.count())) break;
        const box = await option.last().boundingBox();
        if (box && box.y + box.height > height) rec(`${name}: buttons on screen`, false, `${Math.round(box.y + box.height)} > ${height}`);
        const labels = await option.allTextContents(), calls = labels.findIndex((l) => /^(Check|Call)/.test(l));
        if (++asked === 2) await shot('play');
        await option.nth(calls >= 0 && (asked % 4 || name === 'phone') ? calls : labels.length - (/^All-in/.test(labels[labels.length - 1]) && labels.length > 2 ? 2 : 1)).click();
      }
      hand++;
      deepest = Math.max(deepest, 5 - (await page.locator('.pb-slot').count()));
    };
    if (name === 'desktop') {
      for (let h = 0; h < HANDS && !(await end.count()); h++) {
        await play();
        if (await end.count()) break;
        const c = await chips();
        if (c[0] + c[1] !== 4000) rec(`${name}: chips add up`, false, c.join('/'));
        if (deepest === 5) await shot('hand');
        if (h < HANDS - 1) await next.click();
      }
      rec(`${name}: ${hand} hands, a board of ${deepest}`, hand > 0, `longest wait ${longest} ms`);
      const before = await page.evaluate((k) => localStorage.getItem(k), KEY);
      await open();
      await option.first().or(next).or(end).first().waitFor({ timeout: 60000 });
      const after = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY));
      rec(`${name}: the tournament survives a reload`, after.matches[0].hands >= JSON.parse(before).matches[0].hands);
    } else {
      await page.waitForFunction((k) => localStorage.getItem(k), KEY);
      await page.evaluate((k) => {
        const s = JSON.parse(localStorage.getItem(k));
        s.round = 1; s.matches[0].won = true; s.matches[0].hands = 20; s.matches[1].hands = 52; s.chips = { hero: 1500, bot: 2500 };
        localStorage.setItem(k, JSON.stringify(s));
      }, KEY);
      await open();
      await play();
      rec(`${name}: a short stack plays push/fold`, !/Raise/.test(await page.locator('.pb-log').textContent()) && /Chung kết/.test(await page.locator('.two-col').textContent()));
      await shot('hand');
      for (let h = 0; h < 40 && !(await end.count()); h++) { await next.click(); await play(); }
      rec(`${name}: the tournament ends`, (await end.count()) === 1, (await end.count()) ? await end.locator('h3').textContent() : '');
      await shot('end');
      await page.getByRole('button', { name: 'Đấu giải mới' }).click();
      await page.locator('.pm-head').waitFor();
      rec(`${name}: a new one starts`, (await chips()).join() === '2000,2000');
    }
    rec(`${name}: no overflow, no console errors`, errors.length === 0 && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), errors.join(' | '));
    await page.close();
  }));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
