// B-45b browser check: preflop drill levels, session report, "Drill lại", Study link, RNG + timebank, history after a reload.
// Usage: node qa/scripts/b45b.cjs [url] [screenshot dir]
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
  const open = async () => {
    await page.goto(url);
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.waitForSelector('text=Drill preflop 15–60bb');
  };
  const dealt = () => page.waitForFunction(() => document.querySelector('.pfd-act:not([disabled])') && !document.querySelector('.dr-feedback, .pfd-busy'), null, { timeout: 60000 });
  const play = async (key) => { await dealt(); await page.keyboard.press(key); await page.locator('.dr-feedback').waitFor({ timeout: 5000 }); };

  await open();
  const level = page.getByLabel('Độ khó');
  rec('a new player starts at Cấp 1', (await level.inputValue()) === '1');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  for (let i = 0; i < 6; i++) { await play('a'); if (i < 5) await page.keyboard.press('Space'); }
  await shot('cap1-feedback');
  rec('progress line counts the answers', (await page.locator('.dr-level').textContent()).includes('6/30'));

  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.locator('.dr-report h3').waitFor();
  await shot('report');
  const again = page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
  const n = +(await again.textContent()).match(/\d+/)[0];
  const worst = await page.locator('.dr-report .dr-worst tbody tr').first().locator('td').nth(1).textContent();
  await again.click();
  await page.locator('.dr-replay-banner').waitFor();
  await dealt();
  rec('Drill lại starts with the worst mistake', (await page.locator('.dr-replay-banner').textContent()).includes(`1/${n}`), `${worst}, ${n} lỗi`);
  for (let i = 0; i < n; i++) { await play('f'); if (i === 0) rec('the replayed hand is the recorded one', (await page.locator('.dr-feedback thead').textContent()).includes(worst)); await page.keyboard.press('Space'); }
  await dealt();
  rec('after the last mistake the drill goes on', !(await page.locator('.dr-replay-banner').count()) && /Drill lại xong: \d+\/\d+/.test(await page.locator('.dr-session').textContent()));

  await level.selectOption('4');
  await page.keyboard.press('Tab');
  await play('f'); // the hand on screen was dealt at Cấp 1
  await page.keyboard.press('Space');
  await page.locator('.dr-timer').waitFor({ timeout: 60000 });
  rec('Cấp 4 shows the roll and a 15 s timebank', (await page.locator('.dr-rng').count()) === 1 && (await page.locator('.dr-timer').getAttribute('aria-label')).includes('15 giây'));
  await shot('cap4');
  await page.locator('.dr-feedback').waitFor({ timeout: 20000 });
  rec('the timebank folds the hand', (await page.locator('.dr-feedback').textContent()).includes('Hết giờ, tự fold.'));

  const title = (await page.locator('.dr-summary').textContent()).split(' — ')[0];
  const hand = (await page.locator('.dr-feedback thead th').nth(1).textContent()).replace('Solver chơi ', '');
  await page.getByRole('button', { name: 'Xem trong Study' }).click();
  await page.waitForFunction((t) => document.querySelector('main').textContent.includes(t), title, { timeout: 60000 }).catch(() => {});
  const main = await page.locator('main').textContent();
  rec('Xem trong Study opens the same spot and hand', main.includes(title) && main.includes(hand), `${title}, ${hand}`);
  await shot('study');
  await page.getByRole('button', { name: 'Trainer', exact: true }).click();
  rec('back in the Trainer the answered hand is still there', (await page.locator('.dr-feedback').count()) === 1);

  await page.waitForTimeout(1200); // debounced writes
  await open();
  const rows = await page.locator('.dr-history tbody tr').allTextContents();
  rec('history and level survive a reload', (await page.getByLabel('Độ khó').inputValue()) === '4' && rows.length > 3 && !(await page.locator('.dr-history').textContent()).includes('Chưa có'), rows[1]);
  await page.locator('.dr-history').getByRole('button', { name: 'Báo cáo' }).first().click();
  rec('a past session opens its report', /quyết định/.test(await page.locator('.dr-report h3').textContent()));

  await page.setViewportSize({ width: 390, height: 844 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  rec('phone: no horizontal overflow', over <= 0, `${over}px`);
  await page.locator('.dr-config summary').click();
  await shot('phone');
  rec('no console errors', !errors.length, errors.join(' | '));
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
