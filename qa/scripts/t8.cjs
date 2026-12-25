// T-8 browser check: training plan from real answers of "yesterday" (hands are played, then dated one day back): review
// steps, leak drills in both views, progress after a reload, phone layout.
// Usage: node qa/scripts/t8.cjs [url] [screenshot dir]
const { chromium } = require('playwright');
const url = process.argv[2] ?? 'http://localhost:4173';
const shots = process.argv[3];
let failed = 0;
const rec = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }); };
  const tab = (name) => page.getByRole('button', { name, exact: true }).click();
  const dealt = () => page.waitForFunction(() => document.querySelector('.dr-actions button:not([disabled])') && !document.querySelector('.dr-feedback, .pfd-busy'), null, { timeout: 25000 });
  const play = async (n, key) => {
    for (let i = 0; i < n; i++) {
      await dealt();
      await page.keyboard.press(key);
      await page.locator('.dr-feedback').waitFor({ timeout: 5000 });
      if (i < n - 1) await page.keyboard.press('Space');
    }
  };
  const steps = () => page.locator('.tp-steps > li').allTextContents();
  const step = (re) => page.locator('.tp-steps > li').filter({ hasText: re }).first();

  await page.goto(url);
  await tab('Kế hoạch luyện');
  await page.locator('.tp-steps').waitFor();
  rec('a new player gets free hands in both drills', (await steps()).length === 2 && (await steps()).every((t) => /Chơi 15 tay/.test(t)), (await steps()).join(' | '));
  await shot('empty');
  await page.locator('.tp-steps button').first().click();
  rec('a free step opens its drill with the plan bar', /0\/15/.test(await page.locator('.tp-bar').textContent()));
  await play(8, 'f'); // it starts by itself
  rec('the plan bar counts the answers', /8\/15/.test(await page.locator('.tp-bar').textContent()));
  await tab('Preflop 15–60bb');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await play(8, 'f');

  await page.waitForTimeout(1300); // debounced writes
  await page.goto('about:blank');
  await page.goto(url);
  const moved = await page.evaluate(() => {
    let n = 0;
    for (const k of ['gto.drillHistory:anon', 'gto.pfDrillHistory:anon']) {
      const day = JSON.parse(localStorage.getItem(k));
      n += day.length;
      // Yesterday, and the same answers in five earlier sessions: enough hands per group for a leak.
      const rows = [5, 4, 3, 2, 1, 0].flatMap((i) => day.map((r) => ({ ...r, session_id: `${r.session_id}-${i}`, created_at: new Date(Date.parse(r.created_at) - 86400000 - i * 3600000).toISOString() })));
      localStorage.setItem(k, JSON.stringify(rows));
    }
    for (const k of Object.keys(localStorage)) if (k.startsWith('gto.dailyPlan')) localStorage.removeItem(k);
    return n;
  });
  rec('16 answers were stored', moved === 16, String(moved));
  await page.reload();
  await tab('Kế hoạch luyện');
  await page.locator('.tp-steps').waitFor();
  const plan = await steps();
  rec('the plan reviews yesterday\'s mistakes and drills a leak', plan.some((t) => /Ôn \d+ tay/.test(t)) && plan.some((t) => /Luyện điểm yếu/.test(t)), plan.join(' | '));
  await shot('plan');

  for (const [re, name] of [[/Ôn \d+ tay.*Push/, 'push/fold'], [/Ôn \d+ tay.*Preflop/, 'preflop']]) {
    const li = step(re);
    if (!(await li.count())) { rec(`review ${name}: step exists`, false); continue; }
    const n = +(await li.textContent()).match(/Ôn (\d+)/)[1];
    await li.locator('button').click();
    await page.locator('.dr-replay-banner').waitFor({ timeout: 60000 });
    await play(n, name === 'preflop' ? 'a' : 'f');
    const bar = await page.locator('.tp-bar').textContent();
    rec(`review ${name}: every card is replayed and counted`, bar.includes(`${n}/${n}`) && bar.includes('Xong'), bar);
    await page.locator('.tp-bar button').click();
    rec(`review ${name}: the step is done in the plan`, /Xong/.test(await step(re).textContent()));
  }

  const focus = page.locator('.tp-leaks > li > button');
  const leaks = await page.locator('.tp-leaks > li').allTextContents();
  rec('leaks are listed', leaks.length > 0, leaks.join(' | '));
  for (const src of ['Push/fold', 'Preflop 15–60bb']) {
    const i = leaks.findIndex((t) => t.includes(src));
    if (i < 0) { console.log(`SKIP leak drill ${src}: no leak of it this time`); continue; }
    await focus.nth(i).click();
    await dealt();
    rec(`leak drill ${src}: runs as its own drill`, (await page.locator('.dr-custom').count()) === 1, await page.locator('.dr-custom').textContent());
    await play(2, 'f');
    await shot(`leak-${src[1]}`);
    await tab('Kế hoạch luyện');
  }
  const before = await steps();
  await page.waitForTimeout(1300);
  await page.reload();
  await page.locator('.tp-steps').waitFor();
  rec('plan and progress survive a reload (the view too)', JSON.stringify(await steps()) === JSON.stringify(before), (await steps()).join(' | '));
  for (const s of await page.locator('.tp details summary').all()) await s.click();
  await shot('plan-open');
  // Leaving a leak drill drops the bar; coming back from the bar focuses the next step.
  await focus.first().click();
  await dealt();
  await page.getByRole('button', { name: 'Thoát bài' }).click();
  rec('Thoát bài ends the leak drill and its bar', !(await page.locator('.tp-bar').count()) && !(await page.locator('.dr-spot').count()));
  await tab('Kế hoạch luyện');

  await page.setViewportSize({ width: 390, height: 844 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  rec('phone: no horizontal overflow', over <= 0, `${over}px`);
  await shot('phone');
  const w = await page.locator('.tp-weeks').evaluate((t) => t.scrollWidth - t.parentElement.clientWidth);
  rec('phone: the weekly table fits', w <= 0, `${w}px`);
  await focus.first().click();
  await play(1, 'f');
  const box = await page.locator('.tp-bar').boundingBox();
  rec('phone: the plan bar stays on screen', !!box && box.y >= 0 && box.y < 844, box && `y ${box.y}`);
  if (shots) await page.screenshot({ path: `${shots}/phone-bar.png` });
  await page.locator('.tp-bar button').click();
  rec('back in the plan the next step has the focus', await page.evaluate(() => !!document.activeElement?.closest('.tp-steps')));
  rec('no console errors', !errors.length, errors.join(' | '));
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
