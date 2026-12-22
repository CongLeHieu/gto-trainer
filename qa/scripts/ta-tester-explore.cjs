// T-A tester: manual exploration (adaptive promotion / demotion from seeded state, report with 0/1/many decisions,
// replay cancel / config change / level change mid-replay, keys with the report open, mobile). Usage:
// node qa/scripts/ta-tester-explore.cjs [baseUrl]
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const LEVEL_KEY = 'gto.drillLevel:anon';
const HIST_KEY = 'gto.drillHistory:anon';
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  -- ' + String(detail).slice(0, 300) : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${String(detail).slice(0, 400)}`);

async function newPage(browser, seed = {}, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, seed);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('h2');
  return { ctx, page };
}
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')
  && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const blur = (page) => page.locator('body').click({ position: { x: 2, y: 2 } });
const startDrill = async (page, seats = '6') => {
  // UX-1 B-52: Cấu hình is closed by default (and on start).
  if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click();
  await page.getByLabel('Số ghế').selectOption(seats);
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await spotReady(page);
};
const answer = async (page, key = 'KeyF') => {
  await blur(page);
  await page.keyboard.press(key);
  await page.waitForSelector('.dr-feedback');
};
const nextSpot = async (page) => { await blur(page); await page.keyboard.press('Space'); await spotReady(page); };
const session = (page) => page.locator('.dr-session').textContent();
const lvState = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), LEVEL_KEY);
const hist = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), HIST_KEY);
const state = (level, auto, window) => JSON.stringify({ v: 1, level, auto, window });
const W = (n, e) => Array.from({ length: n }, () => e);

const mk = (hand, action, grade, loss, at, hero = 3) => ({
  session_id: 'seeded-3', stage: 'early', node: 'open', hand, action, grade, ev_loss_bb: loss, stake_bb: loss, ev_loss_icm: null,
  spot: { n: 6, stacks: [10, 12, 8, 15, 9, 11], hero, opener: hero, mode: 'chipEV', ante: { type: 'bb', amount: 1 }, playersLeft: 900, fieldSize: 1000, hard: false, level: 1 },
  created_at: at,
});
const seeded3 = JSON.stringify([
  mk('72o', 'shove', 'blunder', 2.5, '2026-12-01T10:00:00.000Z'),
  mk('AA', 'fold', 'blunder', 9, '2026-12-01T10:01:00.000Z', 4),
  mk('KK', 'fold', 'blunder', 8, '2026-12-01T10:02:00.000Z', 2),
]);
// Three mistakes at three different games (other stacks): one solve each (the replay groups items by game).
const mkAt = (stacks, ...a) => { const r = mk(...a); r.spot.stacks = stacks; return r; };
const seeded3games = JSON.stringify([
  mkAt([10, 12, 8, 15, 9, 11], '72o', 'shove', 'blunder', 2.5, '2026-12-01T10:00:00.000Z'),
  mkAt([11, 13, 9, 14, 10, 12], 'AA', 'fold', 'blunder', 9, '2026-12-01T10:01:00.000Z', 4),
  mkAt([12, 9, 10, 13, 11, 8], 'KK', 'fold', 'blunder', 8, '2026-12-01T10:02:00.000Z', 2),
]);
const openPastReport = async (page) => {
  await page.waitForSelector('.dr-history');
  await page.locator('.dr-history').getByRole('button', { name: 'Báo cáo' }).first().click();
  await page.waitForSelector('.dr-report h3');
};

(async () => {
  const browser = await chromium.launch();
  let ctx, page;

  // ---------- S1: promotion 1 -> 2 on the 30th counted answer (29 seeded Best with a big stake) ----------
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: state(1, true, W(29, { g: 'best', l: 0, s: 10 })) }));
  rec('S1 seeded window restored: progress 29/30', /Cấp 1 · 29\/30/.test(await session(page)), await session(page));
  await startDrill(page);
  await answer(page);
  let banner = await page.locator('.dr-level-banner').textContent().catch(() => '');
  rec('S1 promotion banner (role=status) on the 30th answer', banner === 'Lên Cấp 2 — Trung bình: tay sát ngưỡng hơn và có cả tình huống gặp shove.', banner);
  rec('S1 select shows Cấp 2, window cleared', (await page.getByLabel('Độ khó').inputValue()) === '2' && /Cấp 2 · 0\/30/.test(await session(page)), await session(page));
  let ls = await lvState(page);
  rec('S1 stored state level 2, window []', ls.level === 2 && ls.window.length === 0, JSON.stringify(ls));
  rec('S1 Cấp 2 promotion rule shown (T-B: Cấp 3 exists)', /Lên cấp nếu ≥ 75% sau 20 tay khó\./.test(await session(page)));
  await nextSpot(page);
  rec('S1 banner still shown until the next answer', (await page.locator('.dr-level-banner').count()) === 1);
  await answer(page);
  rec('S1 banner gone after the next answer', (await page.locator('.dr-level-banner').count()) === 0);
  let h = await hist(page);
  info('S1 recorded levels', h.map((r) => `${r.node}:${r.spot.level}`).join(','));
  rec('S1 the hand shown after promotion is dealt at Cấp 2', h[1].spot.level === 2, h[1].spot.level);
  rec('S1 window now 1/30 at Cấp 2', /Cấp 2 · 1\/30/.test(await session(page)), await session(page));
  await ctx.close();

  // ---------- S2: demotion 2 -> 1 once 20 hard decisions are in the window (QA T-A P-1 / P-8, fixer) ----------
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: state(2, true, W(20, { g: 'mistake', l: 1, s: 2, h: true })) }));
  await startDrill(page);
  await answer(page);
  banner = await page.locator('.dr-level-banner').textContent().catch(() => '');
  rec('S2 demotion banner on the next answer (20 hard mistakes seeded)', banner === 'Xuống Cấp 1 — Cơ bản: luyện lại các tay rõ ràng trước đã.', banner);
  rec('S2 select Cấp 1, progress 0/30', (await page.getByLabel('Độ khó').inputValue()) === '1' && /Cấp 1 · 0\/30/.test(await session(page)));
  const nodes = [];
  for (let i = 0; i < 6; i++) {
    await nextSpot(page);
    nodes.push(/Shove hay fold\?/.test(await page.locator('.dr-prompt').textContent()) ? 'open' : 'call');
    await answer(page);
  }
  info('S2 node types of the 6 hands after the demotion (≤ 3 call spots accepted by spec)', nodes.join(','));
  rec('S2 at most 3 call spots after demotion, then only open', nodes.slice(3).every((n) => n === 'open'), nodes.join(','));
  h = await hist(page);
  rec('S2 records after the demotion carry level 1', h.slice(1).every((r) => r.spot.level === 1), h.map((r) => r.spot.level).join(','));
  await ctx.close();

  // ---------- S3: auto off never changes the level; window still updates ----------
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: state(2, false, W(20, { g: 'mistake', l: 1, s: 2, h: true })) }));
  await startDrill(page);
  await answer(page);
  rec('S3 auto off: still Cấp 2, window 21/30, note shown, no banner', (await page.getByLabel('Độ khó').inputValue()) === '2'
    && /Cấp 2 · 21\/30.*Tự động đang tắt/.test(await session(page)) && (await page.locator('.dr-level-banner').count()) === 0, await session(page));
  // Turning auto back on does not change the level by itself (only after the next counted answer).
  await page.getByLabel('Tự động lên/xuống cấp').check();
  rec('S3 auto on: no immediate change', (await page.getByLabel('Độ khó').inputValue()) === '2');
  await nextSpot(page);
  await answer(page);
  rec('S3 auto on: next answer demotes (≥ 20 hard mistakes)', (await page.getByLabel('Độ khó').inputValue()) === '1');
  await ctx.close();

  // ---------- S4: Tự chọn answers are not counted; report per-level "Tự chọn" ----------
  ({ ctx, page } = await newPage(browser, { [LEVEL_KEY]: state(null, true, []) }));
  rec('S4 Tự chọn: auto disabled, slider + node checkboxes enabled', await page.getByLabel('Tự động lên/xuống cấp').isDisabled()
    && !(await page.locator('#dr-hard').isDisabled()) && (await session(page)).indexOf('Cấp ') < 0);
  rec('S4 Báo cáo phiên disabled with 0 decisions', await page.getByRole('button', { name: 'Báo cáo phiên' }).isDisabled());
  await startDrill(page);
  await answer(page);
  ls = await lvState(page);
  h = await hist(page);
  rec('S4 Tự chọn: window unchanged, record level null', ls.window.length === 0 && h[0].spot.level === null, JSON.stringify(ls) + ' ' + h[0].spot.level);
  // Report with 1 decision.
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3');
  let rep = await page.locator('.dr-report').textContent();
  rec('S4 report with 1 decision: title (< 1 phút, QA T-A P-9)', /Báo cáo phiên — .+ · 1 quyết định · < 1 phút/.test(rep), rep.slice(0, 80));
  const tables = await page.locator('.dr-report table:not(.dr-worst)').evaluateAll((ts) => ts.map((t) => [...t.querySelectorAll('tbody tr')].map((tr) => +tr.children[1].textContent).reduce((a, b) => a + b, 0)));
  rec('S4 report with 1 decision: each breakdown sums to 1', tables.length === 5 && tables.every((x) => x === 1), JSON.stringify(tables));
  rec('S4 per level: Tự chọn group', /Tự chọn/.test(await page.locator('.dr-report table').nth(4).textContent()));
  const worstOrNone = rep.includes('lỗi nặng nhất') || rep.includes('Không có lỗi nào mất từ 0.05bb trở lên trong phiên này.');
  rec('S4 worst list or the no-mistakes line', worstOrNone);
  if (!rep.includes('lỗi nặng nhất')) rec('S4 no mistakes: no Drill lại button, no honest note', (await page.getByRole('button', { name: /Drill lại/ }).count()) === 0);
  // Live update while open: answer another hand.
  await nextSpot(page);
  await answer(page);
  rep = await page.locator('.dr-report').textContent();
  rec('S4 current-session report updates live (2 decisions)', /· 2 quyết định ·/.test(rep), rep.slice(0, 80));
  // Phiên mới closes the current report.
  await page.getByRole('button', { name: 'Phiên mới' }).click();
  rec('S4 Phiên mới closes the current report', (await page.locator('.dr-report').count()) === 0);
  await ctx.close();

  // ---------- S5: manual level change between show and answer ----------
  ({ ctx, page } = await newPage(browser));
  await startDrill(page);
  await page.getByLabel('Độ khó').selectOption('2');
  // Keyboard straight after choosing a level (focus is still on the select).
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(300);
  const fbAfterSelect = await page.locator('.dr-feedback').count();
  info('S5 F pressed while the Độ khó select keeps focus', fbAfterSelect ? 'answered' : 'ignored (select is a TEXT_ENTRY target)');
  if (!fbAfterSelect) await answer(page);
  ls = await lvState(page);
  h = await hist(page);
  rec('S5 hand shown at Cấp 1, answered after switching to Cấp 2: record level 1, not counted at Cấp 2', h[0].spot.level === 1 && ls.window.length === 0 && ls.level === 2, `${h[0].spot.level} ${JSON.stringify(ls)}`);
  await ctx.close();

  // ---------- S6: replay of 3 seeded mistakes: full run, keys, result line ----------
  ({ ctx, page } = await newPage(browser, { [HIST_KEY]: seeded3 }));
  await openPastReport(page);
  rep = await page.locator('.dr-report').textContent();
  const worstHands = await page.locator('.dr-worst tbody tr td:nth-child(2)').allTextContents();
  rec('S6 past report: worst order by EV lost (AA 9, KK 8, 72o 2.5)', worstHands.join(',') === 'AA,KK,72o', worstHands.join(','));
  rec('S6 past report: 3 decisions · 2 phút', /3 quyết định · 2 phút/.test(rep), rep.slice(0, 90));
  rec('S6 past report: no ICM pool line / buy-ins', !/buy-in/.test(rep));
  await page.getByRole('button', { name: 'Drill lại 3 lỗi này' }).click();
  await spotReady(page);
  const seen = [];
  for (let i = 0; i < 3; i++) {
    seen.push((await page.locator('.dr-replay-banner').textContent().catch(() => '')).trim());
    await answer(page, i === 0 ? 'KeyS' : 'KeyF');
    seen[i] += ' ' + (await page.locator('.dr-feedback').textContent()).match(/^\s*\w+\s+(\S+):/)?.[1];
    await nextSpot(page);
  }
  rec('S6 replay banners 1/3..3/3 with the recorded hands in order', seen.join('|') === 'Drill lại lỗi 1/3 AA|Drill lại lỗi 2/3 KK|Drill lại lỗi 3/3 72o', seen.join('|'));
  rec('S6 after the run: no banner, result line', (await page.locator('.dr-replay-banner').count()) === 0 && /Drill lại xong: \d\/3 Best\/Correct\./.test(await session(page)), (await session(page)).slice(0, 200));
  h = await hist(page);
  const reps = h.filter((r) => r.spot.replay === true);
  rec('S6 3 replay records saved (replay true, no level), window untouched', reps.length === 3 && reps.every((r) => !('level' in r.spot)) && (await lvState(page) ?? { window: [] }).window.length === 0, reps.length);
  // Report of the current session: replays under "Drill lại".
  await answer(page);
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3');
  const lvTable = await page.locator('.dr-report table').nth(4).textContent();
  rec('S6 per-level table: Drill lại 3 + Cấp 1 1', /Drill lại3/.test(lvTable) && /Cấp 11/.test(lvTable), lvTable);
  // Keys with the report open: focus on a report button -> letters still answer, Space activates the button.
  await nextSpot(page);
  await page.getByRole('button', { name: 'Đóng báo cáo' }).focus();
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(200);
  rec('S6 F answers while a report button has focus', (await page.locator('.dr-feedback').count()) === 1);
  // UX-1 B-51: the answer moves focus to "Tiếp" (only text fields and the settings dialog keep it), so Space deals the
  // next hand and the report stays open (was: Space activated the still-focused "Đóng báo cáo").
  rec('S6 UX-1: after F, focus moves from "Đóng báo cáo" to Tiếp', (await page.evaluate(() => document.activeElement?.textContent)) === 'Tiếp (Space)');
  await page.keyboard.press('Space');
  await spotReady(page);
  rec('S6 UX-1: Space then deals the next hand, the report stays open', (await page.locator('.dr-report').count()) === 1 && (await page.locator('.dr-feedback').count()) === 0);
  await ctx.close();

  // ---------- S7: cancel mid-replay (three games: item 2 needs its own solve) ----------
  ({ ctx, page } = await newPage(browser, { [HIST_KEY]: seeded3games }));
  await openPastReport(page);
  await page.getByRole('button', { name: 'Drill lại 3 lỗi này' }).click();
  await spotReady(page);
  await answer(page);
  // The next item is being pre-solved; press Space then Huỷ immediately.
  await blur(page);
  await page.keyboard.press('Space');
  const huy = page.locator('.drill [role=status] button', { hasText: 'Huỷ' });
  let cancelled = false;
  try { await huy.click({ timeout: 1500 }); cancelled = true; } catch { /* already landed */ }
  info('S7 Huỷ clicked while loading the replay item', cancelled);
  if (cancelled) {
    rec('S7 cancel shows "Đã huỷ" with Thử lại', /Đã huỷ/.test(await page.locator('.drill').first().textContent()));
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await spotReady(page);
    const b = await page.locator('.dr-replay-banner').count();
    // QA T-A R-2 / T-1 (fixer): Thử lại resumes the replay with its unfinished items.
    rec('S7 after Thử lại: the replay resumes (banner 2/3)', b === 1 && (await page.locator('.dr-replay-banner').textContent()).trim() === 'Drill lại lỗi 2/3',
      await page.locator('.dr-replay-banner').textContent().catch(() => 'none'));
    info('S7 session panel after cancel + Thử lại', (await session(page)).slice(0, 200));
  } else {
    info('S7 replay item 2 already pre-solved, landed instantly (banner)', await page.locator('.dr-replay-banner').textContent().catch(() => 'none'));
    // Cancel while the item after is being solved: Huỷ only shows while loading; use Chia lại instead.
  }
  await ctx.close();

  // ---------- S8: change config / level mid-replay ----------
  ({ ctx, page } = await newPage(browser, { [HIST_KEY]: seeded3 }));
  await openPastReport(page);
  await page.getByRole('button', { name: 'Drill lại 3 lỗi này' }).click();
  await spotReady(page);
  await page.getByLabel('Độ khó').selectOption('2');
  await answer(page);
  await nextSpot(page);
  rec('S8 level change mid-replay: replay continues (2/3)', (await page.locator('.dr-replay-banner').textContent().catch(() => '')).trim() === 'Drill lại lỗi 2/3');
  await page.locator('.dr-config summary').click();
  await page.getByLabel('Giai đoạn').selectOption({ index: 2 });
  const btn = await page.locator('.drill .row button.primary').first().textContent();
  rec('S8 config change mid-replay shows Áp dụng & chia lại', btn === 'Áp dụng & chia lại', btn);
  await page.getByRole('button', { name: 'Áp dụng & chia lại' }).click();
  await spotReady(page);
  const sess8 = await session(page);
  info('S8 after Áp dụng mid-replay: banner', await page.locator('.dr-replay-banner').count());
  info('S8 after Áp dụng mid-replay: session panel', sess8.slice(0, 220));
  rec('S8 after Áp dụng mid-replay: replay run ended', (await page.locator('.dr-replay-banner').count()) === 0);
  rec('S8 after Áp dụng mid-replay: result line for the abandoned replay', /Drill lại dừng: \d\/1 Best\/Correct\. Còn 2 lỗi chưa drill lại\./.test(sess8), sess8.slice(0, 220));
  await ctx.close();

  // ---------- S9: mobile 390px with progress line, banner and report with mistakes ----------
  ({ ctx, page } = await newPage(browser, { [HIST_KEY]: seeded3, [LEVEL_KEY]: state(1, true, W(29, { g: 'best', l: 0, s: 10 })) },
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
  const ov = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await startDrill(page, '9');
  await page.locator('.dr-spot button', { hasText: 'Fold (F)' }).tap();
  await page.waitForSelector('.dr-level-banner');
  rec('S9 mobile: banner + progress line, no overflow', (await ov()) <= 0, `overflow=${await ov()}`);
  await page.waitForSelector('.dr-history');
  await page.locator('.dr-history').getByRole('button', { name: 'Báo cáo' }).last().click();
  await page.waitForSelector('.dr-report h3');
  rec('S9 mobile: past report with worst table, no overflow', (await ov()) <= 0 && (await page.locator('.dr-worst').count()) === 1, `overflow=${await ov()}`);
  // Inside a horizontal scroll container (.scroll-x, or the B-70 scrollable tab strip `header nav`, overflow-x: auto)
  // overflow is by design; anything else past the right edge sticks out.
  const wide = await page.evaluate(() => {
    const scrolled = (e) => !!e.parentElement?.closest('.scroll-x, header nav');
    return [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !scrolled(e)).map((e) => e.tagName + '.' + e.className).slice(0, 5);
  });
  rec('S9 mobile: no element outside a horizontal scroll container sticks out', wide.length === 0, wide.join(','));
  await ctx.close();

  // ---------- S10: other tabs unaffected after drilling ----------
  ({ ctx, page } = await newPage(browser));
  await startDrill(page);
  await answer(page);
  const tabs = await page.locator('nav button, [role=tab]').allTextContents();
  for (const t of tabs) {
    await page.locator('nav button, [role=tab]', { hasText: t }).first().click();
    await page.waitForTimeout(400);
  }
  info('S10 tabs visited', tabs.join(' | '));
  rec('S10 tab switching after drilling: no errors so far', errors.length === 0, errors.join(' | '));
  await ctx.close();

  rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); console.error(errors.join('\n')); process.exit(2); });
