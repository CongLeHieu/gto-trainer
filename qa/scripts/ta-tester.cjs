// T-A tester (T-2 levels + T-4 session report / Drill lại) in the browser. Usage: node qa/scripts/ta-tester.cjs [baseUrl]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 220) : ''}`);
};
const T = 90000;
const LEVEL_KEY = 'gto.drillLevel:anon';
const HIST_KEY = 'gto.drillHistory:anon';

async function newPage(browser, opts = {}, init) {
  const ctx = await browser.newContext(opts);
  if (init) await ctx.addInitScript(init.fn, init.arg);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('h2');
  return { ctx, page };
}
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const blur = (page) => page.locator('body').click({ position: { x: 2, y: 2 } });
// UX-1 B-52: Cấu hình is closed by default (and on start): open it before using its controls.
const openCfg = async (page) => { if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click(); };
const seats = (page) => page.locator('.dr-seat').allTextContents();
const fbHand = async (page) => (await page.locator('.dr-feedback').textContent()).match(/^\s*\w+\s+(\S+):/)?.[1];

(async () => {
  const browser = await chromium.launch();
  let { ctx, page } = await newPage(browser);

  // ---------------- AC 1: default level, open shove ----------------
  const sel = page.getByLabel('Độ khó');
  rec('AC1: Độ khó default Cấp 1, Tự động on', (await sel.inputValue()) === '1' && await page.getByLabel('Tự động lên/xuống cấp').isChecked());
  rec('AC1: Tay khó slider disabled under a level, note shown', await page.locator('#dr-hard').isDisabled()
    && /Do cấp độ quyết định: chỉ open shove, tay rõ ràng\. Giai đoạn, stack, mô hình EV và PKO vẫn theo cấu hình\./.test(await page.locator('.dr-config').textContent()));
  await openCfg(page);
  await page.getByLabel('Số ghế').selectOption('6');
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
  rec('AC1: first spot is an open shove', /Shove hay fold\?/.test(await page.locator('.dr-prompt').textContent()));
  rec('level select does not set the "Áp dụng" state', (await page.getByRole('button', { name: 'Chia lại' }).count()) === 1);

  // ---------------- Force a mistake at Cấp 1 (answer against the solver) ----------------
  let mistake = null;
  for (let i = 0; i < 25 && !mistake; i++) {
    await blur(page);
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    const fb = await page.locator('.dr-feedback').textContent();
    rec(`hand ${i + 1}: open shove at Cấp 1`, /bạn chọn fold/.test(fb));
    if (/^\s*(Inaccuracy|Mistake|Blunder)/.test(fb)) mistake = { hand: await fbHand(page), seats: await seats(page) };
    else {
      await page.keyboard.press('Space');
      await spotReady(page);
    }
  }
  rec('a mistake was made (fold of a clear shove)', !!mistake, mistake && mistake.hand);
  const n0 = +(await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
  rec('progress line counts the answers at Cấp 1', new RegExp(`Cấp 1 · ${Math.min(n0, 30)}/30 quyết định`).test(await page.locator('.dr-session').textContent()));
  const st = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY));
  rec('AC4: level state saved to localStorage', st && st.v === 1 && st.level === 1 && st.auto === true && st.window.length === Math.min(n0, 30), JSON.stringify(st).slice(0, 120));

  // ---------------- AC 5 / 9: report of the current session ----------------
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3');
  let rep = await page.locator('.dr-report').textContent();
  rec('report title', new RegExp(`Báo cáo phiên — .* · ${n0} quyết định · (\\d+|< 1) phút`).test(rep), rep.slice(0, 100));
  rec('report sections', ['Theo giai đoạn', 'Theo loại tình huống', 'Theo vị trí', 'Theo stack hiệu dụng', 'Theo cấp độ', 'lỗi nặng nhất'].every((t) => rep.includes(t)));
  const firstWorst = await page.locator('.dr-worst tbody tr').first().locator('td').allTextContents();
  // QA T-A P-9 (fixer): Vietnamese action words, the poker term in brackets.
  rec('worst list: the forced mistake is listed (hand, bỏ (fold) → tất tay (shove))', firstWorst[1] === mistake?.hand && /bỏ \(fold\) → tất tay \(shove\)/.test(firstWorst[6]), firstWorst.join(' | '));
  rec('per level: Cấp 1 group', /Cấp 1/.test(await page.locator('.dr-report table').nth(4).textContent()));
  // Keyboard: the report does not steal S / F / Space (focus is on the report heading, not a control).
  await page.keyboard.press('Space');
  await spotReady(page);
  rec('AC9: Space deals the next spot with the report open', (await page.locator('.dr-report').count()) === 1);
  await page.keyboard.press('KeyS');
  await page.waitForSelector('.dr-feedback');
  rec('AC9: S answers with the report open', /bạn chọn shove/.test(await page.locator('.dr-feedback').textContent()));
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click(); // re-render with the new decision
  await page.waitForSelector('.dr-report h3');

  // ---------------- AC 6: Drill lại ----------------
  const worstCount = await page.locator('.dr-worst tbody tr').count();
  const btn = page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
  const k = +(await btn.textContent()).match(/\d+/)[0];
  rec('Drill lại k = rebuilt mistakes', k === worstCount, `k=${k} rows=${worstCount}`);
  // QA T-A P-4 (fixer): the bounty structure also comes from the current settings.
  rec('honest note under the button', /Dựng lại đúng stack, vị trí, số bounty và tay; payout và cấu trúc bounty \(tỉ lệ, progressive\) theo thiết lập giải hiện tại, nên EV\s+có thể khác lúc chơi\./.test(await page.locator('.dr-report').textContent()));
  await btn.click();
  await spotReady(page);
  rec('report closes on replay', (await page.locator('.dr-report').count()) === 0);
  rec('replay banner "Drill lại lỗi 1/k"', (await page.locator('.dr-replay-banner').textContent()).trim() === `Drill lại lỗi 1/${k}`, await page.locator('.dr-replay-banner').textContent());
  // The first replay item is the worst mistake; it is the forced one when that is the worst.
  const replaySeats = await seats(page);
  await blur(page);
  await page.keyboard.press('KeyF');
  await page.waitForSelector('.dr-feedback');
  const rh = await fbHand(page);
  const stored = JSON.parse(await page.evaluate((key) => localStorage.getItem(key), HIST_KEY));
  const last = stored[stored.length - 1];
  const worstRec = stored.filter((r) => !r.spot.replay && ['inaccuracy', 'mistake', 'blunder'].includes(r.grade)).sort((a, b) => b.ev_loss_bb - a.ev_loss_bb)[0];
  rec('replay: same hand class as the worst mistake', rh === worstRec.hand && last.hand === worstRec.hand, `${rh} vs ${worstRec.hand}`);
  rec('replay: same node, stacks, bounties, ante, seat', last.node === worstRec.node && JSON.stringify([last.spot.stacks, last.spot.hero, last.spot.opener, last.spot.bounties, last.spot.ante])
    === JSON.stringify([worstRec.spot.stacks, worstRec.spot.hero, worstRec.spot.opener, worstRec.spot.bounties, worstRec.spot.ante]));
  if (worstRec.hand === mistake.hand) rec('replay: table shows the same seats / stacks as the mistake', JSON.stringify(replaySeats) === JSON.stringify(mistake.seats), replaySeats.join('|'));
  rec('replay record saved with spot.replay = true, no level', last.spot.replay === true && !('level' in last.spot));
  const st2 = JSON.parse(await page.evaluate((key) => localStorage.getItem(key), LEVEL_KEY));
  rec('replay answers are not in the adaptive window', st2.window.length === st.window.length + 1, `${st.window.length} -> ${st2.window.length}`); // +1 = the S answer above
  for (let i = 1; i < k; i++) {
    await page.keyboard.press('Space');
    await spotReady(page);
    if (!(await page.locator('.dr-replay-banner').count())) break;
    await blur(page);
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
  }
  await page.keyboard.press('Space');
  await spotReady(page);
  rec('after the replay: normal drilling (no banner)', (await page.locator('.dr-replay-banner').count()) === 0);
  const ses = await page.locator('.dr-session').textContent();
  rec('session panel: "Drill lại xong: g/k Best/Correct."', /Drill lại xong: \d+\/\d+ Best\/Correct\./.test(ses), ses.slice(0, 160));
  await blur(page);
  await page.keyboard.press('KeyF');
  await page.waitForSelector('.dr-feedback');

  // ---------------- AC 3 (UI): manual level change, Tự chọn ----------------
  await sel.selectOption('2');
  rec('manual change to Cấp 2 clears the window', /Cấp 2 · 0\/30/.test(await page.locator('.dr-session').textContent()));
  rec('Cấp 2 shows its promotion rule (T-B: Cấp 3 exists)', /Lên cấp nếu ≥ 75% sau 20 tay khó\./.test(await page.locator('.dr-session').textContent()));
  rec('Cấp 2: node checkboxes enabled, slider disabled', !(await page.locator('.dr-config input[type=checkbox]').first().isDisabled()) && await page.locator('#dr-hard').isDisabled());
  rec('level change keeps "Chia lại" (no re-solve needed)', (await page.getByRole('button', { name: 'Chia lại' }).count()) === 1);
  await sel.selectOption('custom');
  rec('Tự chọn: Tự động disabled, no progress line', await page.getByLabel('Tự động lên/xuống cấp').isDisabled() && !/Cấp \d · \d+\/30/.test(await page.locator('.dr-session').textContent()));
  await sel.selectOption('1');

  // ---------------- AC 7: past session report from history (signed out) ----------------
  await page.getByRole('button', { name: 'Phiên mới' }).click();
  await page.locator('.dr-history').getByRole('button', { name: 'Báo cáo' }).first().click();
  await page.waitForSelector('.dr-report h3');
  rep = await page.locator('.dr-report').textContent();
  rec('AC7: past session report opens from history (local records)', /Báo cáo phiên — /.test(rep) && /Theo vị trí/.test(rep), rep.slice(0, 100));
  await page.getByRole('button', { name: 'Đóng báo cáo' }).click();

  // ---------------- AC 4: reload keeps the level ----------------
  await sel.selectOption('2');
  await page.getByLabel('Tự động lên/xuống cấp').uncheck();
  await page.reload();
  await page.waitForSelector('h2');
  rec('AC4: reload keeps level and Tự động', (await page.getByLabel('Độ khó').inputValue()) === '2' && !(await page.getByLabel('Tự động lên/xuống cấp').isChecked()));
  await ctx.close();

  // ---------------- AC 4: malformed storage; AC 8: old records ----------------
  {
    const old = {
      session_id: 'old-b6', stage: 'early', node: 'open', hand: '72o', action: 'shove', grade: 'blunder', ev_loss_bb: 2.5, stake_bb: 2.5, ev_loss_icm: null,
      spot: { n: 6, stacks: [10, 12, 8, 15, 9, 11], hero: 3, opener: 3, mode: 'chipEV', ante: { type: 'bb', amount: 1 }, playersLeft: 900, fieldSize: 1000, hard: false },
      created_at: '2026-12-01T10:00:00.000Z',
    };
    ({ ctx, page } = await newPage(browser, {}, { fn: ([lk, hk, h]) => { localStorage.setItem(lk, '{"v":1,"level":7,"auto":"x"}'); localStorage.setItem(hk, h); }, arg: [LEVEL_KEY, HIST_KEY, JSON.stringify([old])] }));
    rec('AC4: malformed level state → default Cấp 1', (await page.getByLabel('Độ khó').inputValue()) === '1');
    await page.waitForSelector('.dr-history');
    await page.locator('.dr-history').getByRole('button', { name: 'Báo cáo' }).first().click();
    await page.waitForSelector('.dr-report h3');
    rep = await page.locator('.dr-report').textContent();
    rec('AC8: B-6 record (no level) shows under "Không rõ" in "Theo cấp độ"', /Không rõ/.test(await page.locator('.dr-report table').nth(4).textContent()), rep.slice(0, 120));
    rec('AC8: B-6 record listed in the worst mistakes', (await page.locator('.dr-worst tbody tr').first().locator('td').nth(1).textContent()) === '72o');
    await page.getByRole('button', { name: /^Drill lại 1 lỗi này$/ }).click();
    await spotReady(page);
    rec('AC6: old record replays (banner 1/1, BTN at 6 seats)', (await page.locator('.dr-replay-banner').textContent()).trim() === 'Drill lại lỗi 1/1' && (await page.locator('.dr-seat').count()) === 6
      && /BTN15bbbạn/.test((await seats(page)).join('')), (await seats(page)).join('|'));
    await ctx.close();
  }

  // ---------------- AC 6: a record that does not rebuild is skipped ----------------
  {
    const bad = {
      session_id: 'bad', stage: 'early', node: 'open', hand: 'AKs', action: 'fold', grade: 'blunder', ev_loss_bb: 3, stake_bb: 3, ev_loss_icm: null,
      spot: { n: 6, stacks: [10, 12, 8, 15, 9, 11], hero: 7, opener: 7, mode: 'chipEV', ante: { type: 'bb', amount: 1 }, playersLeft: 900, fieldSize: 1000 },
      created_at: '2026-12-01T10:00:00.000Z',
    };
    ({ ctx, page } = await newPage(browser, {}, { fn: ([hk, h]) => localStorage.setItem(hk, h), arg: [HIST_KEY, JSON.stringify([bad])] }));
    await page.waitForSelector('.dr-history');
    await page.locator('.dr-history').getByRole('button', { name: 'Báo cáo' }).first().click();
    await page.waitForSelector('.dr-report h3');
    rep = await page.locator('.dr-report').textContent();
    rec('AC6: unbuildable record → button disabled with the skipped note', await page.getByRole('button', { name: 'Drill lại 0 lỗi này' }).isDisabled()
      && /Bỏ qua 1 tình huống: với thiết lập hiện tại không còn là quyết định thật\./.test(rep));
    await ctx.close();
  }

  // ---------------- AC 10: mobile 390px ----------------
  {
    ({ ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
    const ov = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    rec('AC10 mobile: config row with Độ khó does not overflow', (await ov()) <= 0, `overflow=${await ov()}`);
    await openCfg(page);
    await page.getByLabel('Số ghế').selectOption('9');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await spotReady(page);
    for (let i = 0; i < 3; i++) {
      await page.locator('.dr-spot button', { hasText: 'Fold (F)' }).tap();
      await page.waitForSelector('.dr-feedback');
      if (i < 2) { await page.locator('.dr-spot button', { hasText: 'Tiếp (Space)' }).tap(); await spotReady(page); }
    }
    await page.getByRole('button', { name: 'Báo cáo phiên' }).tap();
    await page.waitForSelector('.dr-report h3');
    rec('AC10 mobile: report does not overflow horizontally', (await ov()) <= 0, `overflow=${await ov()}`);
    rec('AC10 mobile: report tables in .scroll-x', (await page.locator('.dr-report table').count()) === (await page.locator('.dr-report .scroll-x table').count()));
    await ctx.close();
  }

  rec('AC10: no page errors / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
