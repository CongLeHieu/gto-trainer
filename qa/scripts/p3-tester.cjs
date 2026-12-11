// Browser checks of the preflop Study (B-42, Phase 3 batch 1a). Usage: node qa/scripts/p3-tester.cjs [baseUrl]
// Expects a `vite preview` of the build (default http://localhost:4177/). Writes nothing under qa/reports.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4177/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const COLORS = ['rgb(43, 54, 66)', 'rgb(0, 158, 115)', 'rgb(230, 159, 0)', 'rgb(204, 121, 167)'];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).waitFor();
  rec('switch: push/fold view is the default (aria-pressed)', (await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).getAttribute('aria-pressed')) === 'true');
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();

  const idle = () => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results') && !document.querySelector('.pfs-results .warn'), null, { timeout: 120000 });
  const title = async () => (await page.locator('h3.pf-title').textContent()).trim();
  const footer = async () => (await page.locator('.pf-footer').textContent()).trim();
  /** Watches for a solve during `fn` (a [role=status] or a footer change): true when none happened. */
  const noSolve = async (fn) => {
    await page.evaluate(() => {
      window.__pfSolve = false;
      window.__pfObs = new MutationObserver(() => { if (document.querySelector('.pfs-spot [role=status]')) window.__pfSolve = true; });
      window.__pfObs.observe(document.body, { childList: true, subtree: true });
    });
    const before = await footer();
    await fn();
    await page.waitForTimeout(400);
    const solved = await page.evaluate(() => { window.__pfObs.disconnect(); return window.__pfSolve; });
    return !solved && (await footer()) === before;
  };

  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 60000 });
  await idle();
  // B-43: the title carries the source badge (the default spot is on the shipped grid); the slider snaps to grid stacks.
  rec('default: hero from settings (BTN), RFI, 25bb, chipEV', (await title()) === 'BTN open (RFI) — 25bb — chipEV Dữ liệu tính sẵn', await title());
  rec('default: slider at 25 and quick button 25 pressed', (await page.locator('#pfs-stack').getAttribute('aria-valuetext')) === '25 bb'
    && (await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '25', exact: true }).getAttribute('aria-pressed')) === 'true');
  const settingsLine = await page.locator('.pf-settings').textContent();
  rec('settings line: 8-max · BB ante 1bb · open 2bb · SB open 3bb (chỉ raise) + Thiết lập giải', /8-max · BB ante 1bb · open 2bb · SB open 3bb \(chỉ raise\)/.test(settingsLine)
    && (await page.locator('.pf-settings').getByRole('button', { name: 'Thiết lập giải' }).count()) === 1, settingsLine);
  const notices = (await page.locator('.pf-notice').allTextContents()).join(' | ');
  rec('notices: PKO → chipEV only (ICM / bounty later); SB limp setting → SB raise-only', /PKO.*chưa tính ICM \/ bounty/.test(notices) && /SB chỉ raise trong đợt này/.test(notices), notices);
  rec('honest labels (FIX-3): one "xấp xỉ" disclosure, the "Vì sao xấp xỉ?" summary, no badge', (await page.locator('details.pfs-why summary').textContent()).trim() === 'Vì sao xấp xỉ?'
    && (await page.locator('.pf-approx').count()) === 0);
  const why = await page.locator('details.pfs-why').textContent();
  rec('"Vì sao xấp xỉ?" open at first, realization / one-caller / chipEV text', await page.locator('details.pfs-why').evaluate((d) => d.open)
    && /IP ×1\.05/.test(why) && /OOP ×0\.88/.test(why) && /kéo giãn/.test(why) && /Chỉ BB được call/.test(why) && /Chỉ chipEV/.test(why) && /all-in tính chính xác/.test(why)
    && /tỉ lệ all-in \(3-bet jam và 4-bet jam\) cao hơn thực tế/.test(why) && /gặp reshove quá thường xuyên vì chỉ một người được theo \(BTN 25bb: ≈ 42%/.test(why) && /87s–54s bị fold/.test(why) && /B-49 \(và B-44 \/ B-47\)/.test(why) && !/BB defend có thể quá rộng/.test(why), why);
  await page.locator('details.pfs-why summary').click();
  await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.locator('details.pfs-why').waitFor();
  rec('"Vì sao xấp xỉ?" state remembered across view switches', !(await page.locator('details.pfs-why').evaluate((d) => d.open)));
  await idle();

  // Grid, legend, colours
  {
    const lg = await page.locator('.pf-legend').textContent();
    rec('RFI legend: Fold, Raise 2bb, All-in 25bb (actions present only)', /Fold/.test(lg) && /Raise 2bb/.test(lg) && /All-in 25bb/.test(lg) && !/Call|3-bet/.test(lg), lg);
    const sw = await page.locator('.pf-legend .nc-swatch').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
    const bars = await page.locator('.pf-grid .pf-bars > span').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).backgroundColor))]);
    rec('colours: legend and bars use the 4 action colours (Okabe–Ito based)', sw.every((c) => COLORS.includes(c)) && bars.length >= 2 && bars.every((c) => COLORS.includes(c)), `${sw.join(' ')} | ${bars.join(' ')}`);
    const aa = await page.locator('.pf-grid .pf-cell').first().getAttribute('aria-label');
    rec('cells: hand label + action mix in the accessible name', /^AA: /.test(aa) && /%/.test(aa), aa);
    await page.getByRole('group', { name: 'Lọc tay bài' }).getByRole('button', { name: 'Suited' }).click();
    rec('filter Suited dims the 91 other classes', (await page.locator('.pf-grid .pf-cell.st-dim').count()) === 91);
    await page.getByRole('group', { name: 'Lọc tay bài' }).getByRole('button', { name: 'Tất cả' }).click();
    const sum = await page.locator('.pf-summary').textContent();
    rec('RFI summary: Raise % (combos) · All-in % · Fold % · hỗn hợp', /^Raise [\d.]+% \(\d+\/1326 combo\) · All-in [\d.]+% · Fold [\d.]+% · hỗn hợp: \d+ loại tay$/.test(sum.trim()), sum);
    rec('footer: exploitability per reach of the opener (after rounding), build iterations', /^Dữ liệu tính sẵn · exploitability 0\.00\d+ bb \/ khi fold tới BTN \(sau làm tròn\) · giải trước \d+ vòng lặp$/.test(await footer()), await footer());
    await page.locator('.pf-grid .pf-cell').nth(13 * 12 + 11).hover(); // 32o
    const det = await page.locator('.pf-detail').textContent();
    rec('detail: "32o (12 combo)", fold row +0.00bb, best action marked', /32o \(12 combo\)/.test(det) && /Fold[\d.]+%\+0\.00bb/.test(det.replace(/\s/g, '')) && /★ tốt nhất/.test(det), det.slice(0, 160));
  }

  // Facing nodes; switching hero within the same opener or raise ↔ all-in needs no solve.
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await page.getByLabel('Người open').selectOption({ label: 'BTN' });
  await idle();
  rec('facing raise: BB vs BTN open 2bb', /^BB vs BTN open 2bb — 25bb — chipEV/.test(await title()), await title());
  rec('facing raise summary: Defend = Call · 3-bet · All-in · Fold', /^Defend [\d.]+% = Call [\d.]+% · 3-bet [\d.]+% · All-in [\d.]+% · Fold [\d.]+%/.test((await page.locator('.pf-summary').textContent()).trim()));
  rec('switch hero BB → SB (same opener BTN): no new solve', await noSolve(async () => {
    await page.getByLabel('Vị trí hero').selectOption({ label: 'SB' });
    await page.getByLabel('Người open').selectOption({ label: 'BTN' });
    await page.waitForFunction(() => /^SB vs BTN open/.test(document.querySelector('h3.pf-title')?.textContent || ''));
  }), await title());
  rec('non-BB responder: no flat call (fold / 3-bet / all-in)', !/Call/.test(await page.locator('.pf-legend').textContent()) && /3-bet 8bb/.test(await page.locator('.pf-legend').textContent()));
  rec('vs raise → vs all-in (same opener): no new solve', await noSolve(async () => {
    await page.getByRole('radio', { name: 'Gặp open shove', exact: true }).check();
    await page.waitForFunction(() => /^SB vs BTN shove/.test(document.querySelector('h3.pf-title')?.textContent || ''));
  }), await title());
  await page.locator('.pf-grid .pf-cell').first().hover();
  rec('facing all-in detail: equity vs the all-in range', /Equity vs range shove của BTN: [\d.]+%/.test(await page.locator('.pf-detail').textContent()));
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await page.getByLabel('Người open').selectOption({ label: 'UTG' });
  await idle();
  const rare = await page.locator('.pfs-results [role=note]').textContent().catch(() => '');
  rec('rare node: UTG (almost) never jams 25bb → message, no grid', /UTG gần như không open shove ở 25bb \([\d.]+% tay\) — tình huống hiếm/.test(rare) && (await page.locator('.pf-grid').count()) === 0, rare);

  // Stack off the grid (B-43: "Stack khác" + "Giải 57bb") + progress / Huỷ
  await page.getByRole('radio', { name: 'Open (RFI)' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' });
  await idle();
  await page.getByLabel('Stack khác (bb)').fill('57');
  await page.getByRole('button', { name: 'Giải 57bb' }).click();
  await page.getByRole('status').waitFor({ timeout: 10000 });
  const status = await page.getByRole('status').textContent();
  rec('progress: "Đang giải… i/cap vòng lặp" while solving', /Đang giải…( \d+\/2000 vòng lặp)?/.test(status), status);
  await page.getByRole('button', { name: 'Huỷ' }).click({ force: true, timeout: 5000 });
  await page.waitForTimeout(200);
  rec('Huỷ stops the solve: no status, Solve button offered', (await page.getByRole('status').count()) === 0 && (await page.getByRole('button', { name: 'Giải', exact: true }).count()) === 1);
  await page.getByRole('button', { name: 'Giải', exact: true }).click();
  await idle();
  rec('Stack khác: 57bb solves after Solve', /^UTG open \(RFI\) — 57bb/.test(await title()), await title());
  rec('above 20bb: no push/fold link', (await page.getByRole('button', { name: /Mở Study push\/fold/ }).count()) === 0);

  // 15–20bb: link to the push/fold Study with the same node and stack
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '20', exact: true }).click();
  await idle();
  const note = await page.locator('.pf-pushfold-note').textContent();
  rec('20bb note: small 3-bets only ≤ 1/3 stack, all-in / fold exact', /Ở 20bb 3-bet nhỏ chỉ có khi ≤ 1\/3 stack; phần all-in \/ fold được giải chính xác/.test(note), note);
  await page.getByRole('button', { name: 'Mở Study push/fold 20bb' }).click();
  await page.waitForSelector('h3.st-title', { timeout: 60000 });
  await page.waitForFunction(() => /20bb/.test(document.querySelector('h3.st-title')?.textContent || ''), null, { timeout: 60000 });
  rec('"Mở Study push/fold 20bb" → push/fold view, UTG open shove at 20bb', /^UTG shove khi được fold tới — 20bb/.test((await page.locator('h3.st-title').textContent()).trim())
    && (await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).getAttribute('aria-pressed')) === 'true', await page.locator('h3.st-title').textContent());

  // Push/fold view: > 20bb warning links to the preflop view
  await page.locator('button.settings-btn').click();
  {
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Stack từng ghế' }).locator('input, textarea').first().fill('30, 25, 22, 40, 18, 35, 28, 26');
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  }
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  const deep = page.getByRole('button', { name: 'Xem Preflop 15–60bb' });
  await deep.waitFor({ timeout: 10000 });
  rec('push/fold > 20bb warning has "Xem Preflop 15–60bb"', (await deep.count()) === 1);
  await deep.click();
  await page.locator('h3.pf-title').waitFor({ timeout: 60000 });
  rec('"Xem Preflop 15–60bb" opens the preflop view', (await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).getAttribute('aria-pressed')) === 'true');

  rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((x) => !x.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
