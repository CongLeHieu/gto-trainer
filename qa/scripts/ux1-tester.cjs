// UX-1 tester (B-50..B-57, B-9: dogfood 2026-12-10 quick wins) in the browser, desktop 1280×800 and a 390×844 touch
// phone. Usage: node qa/scripts/ux1-tester.cjs [baseUrl]   (expects `npx vite preview --port 4173`, or pass the URL)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const T = 90000;
const results = [];
const errors = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 240) : ''}`);
};
const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM'];
const ALLIN = 'rgb(204, 121, 167)';
const CALL = 'rgb(0, 158, 115)';
const GRADE_OUTLINE = { best: 'rgb(63, 182, 139)', correct: 'rgb(63, 182, 139)', inaccuracy: 'rgb(224, 176, 64)', mistake: 'rgb(229, 72, 77)', blunder: 'rgb(229, 72, 77)' };

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('.dr-start');
  return { ctx, page };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const spotReady = (page) => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback')
  && !document.querySelector('.drill [role=status] button'), null, { timeout: T });
const session = async (page) => +(await page.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1];
const cards = (page) => page.locator('.dr-spot .hand').textContent();
const openCfg = async (page) => { if (!(await page.locator('.dr-config').evaluate((d) => d.open))) await page.locator('.dr-config summary').click(); };
const css = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth);
const active = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return a ? { tag: a.tagName, cls: a.className, text: (a.textContent || '').trim().slice(0, 40), id: a.id } : null;
});
const inView = (b, w, h) => !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 0.5 && b.y + b.height <= h + 0.5;
/** Answers the shown hand with `key`, returns the grade class and the best action word. */
async function answer(page, key) {
  await page.keyboard.press(key);
  await page.waitForSelector('.dr-feedback');
  const grade = (await page.locator('.dr-feedback').getAttribute('class')).match(/dr-g-(\w+)/)[1];
  return grade;
}

async function desktop(browser) {
  const W = 1280, H = 800;
  let { ctx, page } = await newPage(browser, { viewport: { width: W, height: H } });

  // ---------------- B-52 landing ----------------
  const start = page.locator('.dr-start');
  rec('B-52: 1280×800 "Bắt đầu drill" fully above the fold', inView(await start.boundingBox(), W, H), JSON.stringify(await start.boundingBox()));
  rec('B-52: start is the first .drill .row button.primary, class primary dr-start, ≥ 48px',
    (await page.locator('.drill .row button.primary').first().getAttribute('class')) === 'primary dr-start'
      && (await start.boundingBox()).height >= 48 && (await start.textContent()) === 'Bắt đầu drill');
  const order = await page.locator('.drill > .panel').first().evaluate((p) => Array.from(p.children).slice(0, 5).map((c) => `${c.tagName}.${c.className}`));
  rec('B-52: order h2 → intro → start row → Cấu hình → Cách chấm điểm', order.join(' ') === 'H2. P.muted small DIV.row DETAILS.dr-config DETAILS.dr-grading', order.join(' '));
  const intro = await page.locator('.drill > .panel > p.muted').first().textContent();
  rec('B-52: one intro sentence', intro.trim().split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length === 1, intro);
  rec('B-52: Cấu hình closed by default, summary is the collapsed state', (await page.locator('details.dr-config').getAttribute('open')) === null
    && /^Cấu hình: Đầu giải \(early\).*8-max, 5–15bb, chipEV/.test((await page.locator('.dr-config summary').textContent()).trim()), await page.locator('.dr-config summary').textContent());
  const grading = page.locator('details.dr-grading');
  rec('B-52: Cách chấm điểm closed, holds "Bậc chấm" and "Accuracy tính theo EV"', (await grading.getAttribute('open')) === null
    && (await grading.locator('summary').textContent()) === 'Cách chấm điểm' && /Bậc chấm/.test(await grading.textContent()) && /Accuracy tính theo EV/.test(await grading.textContent())
    && !/Bậc chấm/.test(await page.locator('.dr-config').textContent()) && !/Accuracy tính theo EV/.test(await page.locator('.dr-session').textContent()));
  rec('B-52: RNG note and level paragraph stay in Cấu hình', /Do cấp độ quyết định/.test(await page.locator('.dr-config').textContent())
    && /Push\/fold Nash gần như thuần/.test(await page.locator('.dr-config').textContent()));
  const sess = await page.locator('.dr-session').textContent();
  rec('B-52: 0 decisions → "Accuracy: —", "EV mất: —", Quyết định: 0', /Quyết định: 0 · Accuracy: — · EV mất: —/.test(sess) && !/100\.0\/100/.test(sess) && !/bb\/100 quyết định/.test(sess), sess.slice(0, 120));
  const titles = await page.locator('.dr-session button:not(.term)').evaluateAll((bs) => bs.map((b) => [b.textContent, b.disabled, b.title]));
  rec('B-52: disabled Báo cáo phiên / Phiên mới explain why', titles.length === 2 && titles.every(([, d, t]) => d && t === 'Cần ít nhất 1 quyết định'), JSON.stringify(titles));
  await page.setViewportSize({ width: 1440, height: 900 });
  rec('B-52: 1440×900 "Bắt đầu drill" fully above the fold', inView(await start.boundingBox(), 1440, 900));
  await page.setViewportSize({ width: W, height: H });

  // ---------------- B-54 landmarks, skip link, focus ring ----------------
  rec('B-54: <nav aria-label="Mục chính">, active tab aria-current="page"', (await page.locator('nav[aria-label="Mục chính"] [aria-current="page"]').allTextContents()).join() === 'Trainer');
  await page.keyboard.press('Tab');
  let a = await active(page);
  const skip = page.locator('a.skip-link');
  rec('B-54: skip link "Bỏ qua tới nội dung" is the first focusable element and visible on focus', a.tag === 'A' && a.text === 'Bỏ qua tới nội dung'
    && inView(await skip.boundingBox(), W, H) && parseFloat(await css(skip, 'outlineWidth')) >= 2, JSON.stringify(a));
  await page.keyboard.press('Enter');
  a = await active(page);
  rec('B-54: skip link focuses <main id="main" tabIndex=-1>, URL hash untouched', a.tag === 'MAIN' && a.id === 'main' && (await page.evaluate(() => location.hash)) === '');
  // Tab from the top through the header and the drill landing: every focused control shows a ≥ 2px ring.
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  const rings = [];
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press('Tab');
    rings.push(await page.evaluate(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      return { what: `${el.tagName}${el.getAttribute('aria-label') ? '[' + el.getAttribute('aria-label') + ']' : ''} ${(el.textContent || '').trim().slice(0, 18)}`, w: parseFloat(s.outlineWidth), style: s.outlineStyle };
    }));
  }
  // BODY: Tab went past the last control of the page.
  const bad = rings.filter((r) => !r.what.startsWith('BODY') && !(r.w >= 2 && r.style !== 'none'));
  rec('B-54: Tab through header + drill landing: every focused control has outline ≥ 2px', bad.length === 0, bad.length ? JSON.stringify(bad) : rings.map((r) => r.what).join(' | '));
  // Email label (only rendered with Supabase configured; the label itself is unit-tested in tests/ux1.test.ts).
  const email = page.getByLabel('Email');
  if (await page.locator('header input[type=email]').count()) rec('B-54: getByLabel("Email") resolves to the email input', (await email.count()) === 1 && (await email.getAttribute('type')) === 'email');
  else rec('B-54: email field (local mode: no sign-in form; label covered by tests/ux1.test.ts)', /Local mode/.test(await page.textContent('header')));
  // Tokens
  rec('B-54: input / select borders use --border-input #607084', (await css(page.getByLabel('Độ khó'), 'borderTopColor')) === 'rgb(96, 112, 132)');

  // ---------------- B-56 stage note ----------------
  await openCfg(page);
  const nearest = await page.locator('.dr-config p.dr-stage-note').textContent();
  rec('B-56: settings "mid" → nearest note next to Giai đoạn', nearest === 'Thiết lập giải: Giữa giải (mid) — drill chưa có giai đoạn này, dùng gần nhất: Đầu giải (early)', nearest);
  await page.getByLabel('Giai đoạn').selectOption('bubble');
  const ov = await page.locator('.dr-config span.dr-stage-note').textContent();
  rec('B-56: another stage → "(khác thiết lập giải: Giữa giải (mid))" + Theo thiết lập giải, also in the summary',
    /^\(khác thiết lập giải: Giữa giải \(mid\)\)\s*Theo thiết lập giải$/.test(ov.trim()) && /khác thiết lập giải: Giữa giải \(mid\)/.test(await page.locator('.dr-config summary').textContent()), ov);
  await page.getByRole('button', { name: 'Theo thiết lập giải' }).click();
  rec('B-56: "Theo thiết lập giải" resets the drill stage to drillStageOf(settings)', (await page.getByLabel('Giai đoạn').inputValue()) === 'early'
    && (await page.locator('.dr-config span.dr-stage-note').count()) === 0);
  // An edited draft does not follow a later settings stage change: the override note shows instead.
  await page.getByLabel('Số ghế').selectOption('6');
  await page.locator('button.settings-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await dialog.getByLabel('Giai đoạn').selectOption('itm');
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  await openCfg(page);
  rec('B-56: after a user edit, a settings stage change shows the override note (drill stays early)', (await page.getByLabel('Giai đoạn').inputValue()) === 'early'
    && /khác thiết lập giải: ITM/.test(await page.locator('.dr-config span.dr-stage-note').textContent()));
  await page.getByRole('button', { name: 'Theo thiết lập giải' }).click();
  rec('B-56: untouched mapping ITM → ITM: no note', (await page.getByLabel('Giai đoạn').inputValue()) === 'itm' && (await page.locator('.dr-stage-note').count()) === 0);
  // Back to the default settings for the drill checks.
  await page.locator('button.settings-btn').click();
  await dialog.getByRole('button', { name: /^Mặc định/ }).click();
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  await ctx.close();

  // ---------------- B-51: Space after start, focus, marking ----------------
  ({ ctx, page } = await newPage(browser, { viewport: { width: W, height: H } }));
  await page.locator('.dr-start').click();
  await spotReady(page);
  const c0 = await cards(page);
  a = await active(page);
  rec('B-51: hand shown → focus on the .dr-spot container (tabIndex -1, aria-label Tình huống, no ring)', /dr-spot/.test(a.cls)
    && (await page.locator('.dr-spot').getAttribute('aria-label')) === 'Tình huống' && (await page.locator('.dr-spot').getAttribute('tabindex')) === '-1'
    && (await css(page.locator('.dr-spot'), 'outlineStyle')) === 'none', JSON.stringify(a));
  rec('B-53: desktop: no programmatic scroll on a new hand', (await page.evaluate(() => window.scrollY)) === 0);
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  rec('B-51: Space after Bắt đầu drill does not re-deal (same cards, no "Đang giải", 0 decisions)', (await cards(page)) === c0
    && !/Đang giải/.test(await page.locator('.drill').textContent()) && (await session(page)) === 0);
  const play = page.locator('.dr-spot button.dr-play');
  const word = (await play.textContent()).trim().split(' ')[0];
  rec('B-55: Shove / Call in action colours (--act-allin / --act-call, --on-fill text), class dr-play, not primary',
    (await css(play, 'backgroundColor')) === (word === 'Shove' ? ALLIN : CALL) && (await css(play, 'color')) === 'rgb(15, 20, 25)'
      && !/primary/.test(await play.getAttribute('class')), `${word} ${await css(play, 'backgroundColor')}`);
  rec('B-53: desktop key hints shown, accessible names unchanged', (await page.getByRole('button', { name: 'Fold (F)', exact: true }).count()) === 1
    && (await page.getByRole('button', { name: `${word} (${word[0]})`, exact: true }).count()) === 1 && (await css(page.locator('.dr-spot .kbd').first(), 'display')) !== 'none');
  let grade = await answer(page, 'KeyF');
  a = await active(page);
  const fold = page.locator('.dr-spot button.dr-act-fold');
  const bestWord = (await page.locator('.dr-grade-line').textContent()).match(/(tốt nhất|EV cao hơn một chút) là (\w+)/)[2];
  rec('B-51: after F, focus on Tiếp (Space)', a.tag === 'BUTTON' && a.text === 'Tiếp (Space)', JSON.stringify(a));
  rec('B-51: Fold aria-pressed=true, dr-chosen, full opacity, disabled, 2px outline in the grade colour', (await fold.getAttribute('aria-pressed')) === 'true'
    && /dr-chosen/.test(await fold.getAttribute('class')) && (await css(fold, 'opacity')) === '1' && await fold.isDisabled()
    && (await css(fold, 'outlineWidth')) === '2px' && (await css(fold, 'outlineColor')) === GRADE_OUTLINE[grade], `${grade} ${await css(fold, 'outlineColor')}`);
  rec('B-51: the other action aria-pressed=false', (await play.getAttribute('aria-pressed')) === 'false');
  const bestBtn = bestWord === 'fold' ? fold : play;
  rec('B-51: "✓ tốt nhất" on the best action only', /✓ tốt nhất/.test(await bestBtn.textContent()) && (await page.locator('.dr-spot .dr-best').count()) === 1, `best=${bestWord}`);
  rec('B-51: Tiếp is the primary button after the answer', /primary/.test(await page.getByRole('button', { name: 'Tiếp (Space)' }).getAttribute('class')));
  await page.keyboard.press('KeyF');
  rec('B-51: second F after the answer ignored', (await session(page)) === 1);
  await page.keyboard.press('Space');
  await spotReady(page);
  await page.waitForTimeout(500);
  rec('B-51: Space on focused Tiếp deals exactly one hand', (await session(page)) === 1 && (await page.locator('.dr-feedback').count()) === 0);
  // Space before answering does nothing; S / C answer.
  const c1 = await cards(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  rec('B-51: Space before answering does nothing', (await cards(page)) === c1 && (await session(page)) === 1);
  const w2 = (await page.locator('.dr-spot button.dr-play').textContent()).trim().split(' ')[0];
  grade = await answer(page, w2 === 'Shove' ? 'KeyS' : 'KeyC');
  rec(`B-51: ${w2[0]} still answers; play button marked`, (await session(page)) === 2 && (await page.locator('.dr-spot button.dr-play').getAttribute('aria-pressed')) === 'true');
  // Deliberate Tab back to "Chia lại" + Space re-deals (native activation).
  await page.locator('.dr-start').focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !document.querySelector('.dr-feedback'), null, { timeout: T });
  await spotReady(page);
  rec('B-51: focused "Chia lại" + Space still re-deals', (await page.locator('.dr-feedback').count()) === 0 && (await session(page)) === 2);

  // ---------------- B-51 U-5 regression: checkbox focused, answer with F, Space ----------------
  await page.getByLabel('Độ khó').selectOption('custom');
  await openCfg(page);
  const speed = page.getByLabel('Chế độ tốc độ');
  await speed.click();
  const checked = await speed.isChecked();
  a = await active(page);
  const n0 = await session(page);
  const c2 = await cards(page);
  await answer(page, 'KeyF');
  await page.keyboard.press('Space');
  await spotReady(page);
  const c3 = await cards(page);
  await page.waitForTimeout(800);
  rec('B-51 U-5: checkbox focused, F then Space → exactly one new hand, checkbox unchanged', a.tag === 'INPUT' && (await session(page)) === n0 + 1
    && (await speed.isChecked()) === checked && (await page.locator('.dr-feedback').count()) === 0 && (await cards(page)) === c3, `focus=${JSON.stringify(a)} cards ${c2} → ${c3}`);
  await answer(page, 'KeyF'); // before the timebank of speed mode runs out
  await speed.click();
  await ctx.close();

  // ---------------- B-57 drawer ----------------
  ({ ctx, page } = await newPage(browser, { viewport: { width: W, height: H } }));
  await drawerChecks(page, W, H, 'desktop');
  await ctx.close();

  // ---------------- B-9 Vietnamese errors in Equity ----------------
  ({ ctx, page } = await newPage(browser, { viewport: { width: W, height: H } }));
  await tab(page, 'Equity');
  const inputs = page.locator('.panel .row input.grow:not([placeholder])');
  const run = async () => {
    await page.getByRole('button', { name: 'Tính equity' }).click();
    await page.waitForFunction(() => !document.querySelector('button.primary')?.disabled, null, { timeout: T });
    return (await page.locator('p.error').count()) ? page.locator('p.error').textContent() : '';
  };
  await inputs.nth(0).fill('foo');
  let err = await run();
  rec('B-9: Equity "foo" → "Không đọc được: foo"', err === 'Không đọc được: foo', err);
  await inputs.nth(0).fill('AsAh');
  await page.locator('input[placeholder="Ah7d2c"]').fill('As7c2d');
  err = await run();
  rec('B-9: Equity hole card on the board → Vietnamese error naming the card', err === 'Board và P1 cùng có As', err);
  await page.locator('input[placeholder="Ah7d2c"]').fill('As7cAs');
  err = await run();
  rec('B-9: Equity duplicate board card → "Lá bài bị trùng: As"', err === 'Lá bài bị trùng: As', err);
  rec('B-54: Equity result area aria-live=polite', (await page.locator('.panel [aria-live="polite"] p.error').count()) === 1);
  rec('B-54: .error text uses --bad-text #ff6b6b', (await css(page.locator('p.error'), 'color')) === 'rgb(255, 107, 107)');
  // Ranges: RangeGrid default = open raise (--act-raise) with the label pill.
  await tab(page, 'Ranges');
  await page.waitForSelector('.grid .cell-label');
  rec('B-55: Ranges grid fill = --act-raise, labels .cell-label on the dark pill', (await page.locator('.grid .fill').first().getAttribute('style')).includes('var(--act-raise)')
    && (await css(page.locator('.grid .cell-label').first(), 'backgroundColor')) === 'rgba(15, 20, 25, 0.72)');
  await ctx.close();
}

async function drawerChecks(page, W, H, what) {
  await page.locator('button.settings-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await dialog.getByRole('button', { name: 'Lưu' }).waitFor();
  await page.locator('.drawer').evaluate((d) => { d.scrollTop = 0; });
  const save = dialog.getByRole('button', { name: 'Lưu' });
  const b = await save.boundingBox();
  const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  rec(`B-57 ${what}: drawer at the top → "Lưu" fully in the viewport, not covered (sticky .drawer-footer)`, inView(b, W, H) && top === 'Lưu'
    && (await css(page.locator('.drawer-footer'), 'position')) === 'sticky', JSON.stringify(b));
  const close = dialog.getByRole('button', { name: 'Đóng' });
  const cb = await close.boundingBox();
  rec(`B-57 ${what}: ✕ ≥ 40×40, aria-label Đóng`, cb.width >= 40 && cb.height >= 40 && (await close.textContent()) === '✕', JSON.stringify(cb));
  rec(`B-56 ${what}: drawer copy states what the drill uses`, /ICM, solver, study và drill «Bàn của tôi» dùng toàn bộ thiết lập này; drill «Bàn ngẫu nhiên» dùng định dạng, payout, ante và giai đoạn/ /* B-58 AC 17 */.test(await dialog.textContent()));
  // Focus ring inside the drawer.
  const rings = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    rings.push(await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return parseFloat(s.outlineWidth) >= 2 && s.outlineStyle !== 'none'; }));
  }
  rec(`B-54 ${what}: Tab in the drawer: every focused control has outline ≥ 2px`, rings.every(Boolean), rings.join());
  await page.keyboard.press('Escape');
  rec(`B-57 ${what}: Esc closes the drawer`, (await page.locator('[role=dialog]').count()) === 0);
}

async function phone(browser) {
  const W = 390, H = 844;
  let { ctx, page } = await newPage(browser, { viewport: { width: W, height: H }, isMobile: true, hasTouch: true });
  // ---------------- B-50: no page-wide horizontal scroll on any tab ----------------
  const sw = [];
  for (const t of TABS) {
    await tab(page, t);
    await page.waitForTimeout(t === 'Trainer' ? 300 : 1200);
    if (t === 'ICM') await page.waitForSelector('.icm-table td.eqc');
    sw.push(`${t}=${await overflow(page)}`);
  }
  rec('B-50: 390×844 scrollWidth ≤ 390 on every tab', sw.every((x) => +x.split('=')[1] <= W), sw.join(' '));
  // ---------------- B-50 ICM ----------------
  await page.waitForFunction(() => /\d/.test(document.querySelector('.icm-table tr.hero td.eqc')?.textContent || ''), null, { timeout: T });
  await page.locator('.icm-table').evaluate((t) => { t.parentElement.scrollLeft = 0; });
  const th = await page.locator('.icm-table th', { hasText: '$EV (% pool)' }).boundingBox();
  const td = await page.locator('.icm-table tr.hero td.eqc').boundingBox();
  rec('B-50: ICM default (GG PKO 8-max): "$EV (% pool)" header and hero td.eqc inside the viewport', th.x + th.width <= W && td.x + td.width <= W, `th ${th.x + th.width} td ${td.x + td.width}`);
  const first = page.locator('.icm-table tbody tr').first().locator('td').first();
  rec('B-50: ICM seat + hero merged: radio next to the seat number, aria-label "Ghế 1 là bạn"', (await first.locator('input[type=radio]').getAttribute('aria-label')) === 'Ghế 1 là bạn'
    && (await first.textContent()).trim() === '1' && (await page.locator('.icm-table thead th').first().textContent()) === 'Ghế (bạn)');
  const numc = await page.locator('.icm-table tbody tr').first().locator('td.numc').count();
  rec('B-50: ICM td.numc order kept (% chip, $EV %, $EV buy-in, cash now, to head)', numc === 5, `numc=${numc}`);
  rec('B-50: ICM hint "Kéo ngang để xem thêm cột →" under the table', await page.locator('.icm-scroll-hint').isVisible() && (await page.locator('.icm-scroll-hint').textContent()) === 'Kéo ngang để xem thêm cột →');

  // ---------------- B-52 / B-53 drill on the phone ----------------
  await tab(page, 'Trainer');
  await page.waitForSelector('.dr-start');
  rec('B-52: 390×844 "Bắt đầu drill" top < 844', (await page.locator('.dr-start').boundingBox()).y < H);
  await page.locator('.dr-start').tap();
  await spotReady(page);
  const spotChecks = async (when) => {
    await page.waitForTimeout(150);
    const sum = await page.locator('.dr-spot .dr-summary').boundingBox();
    const btns = await page.locator('.dr-spot .dr-actions button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
    rec(`B-53: ${when}: stage line and action buttons in the viewport`, inView(sum, W, H) && btns.every(([x, y, w, h]) => inView({ x, y, width: w, height: h }, W, H)), `sum ${JSON.stringify(sum)} btns ${JSON.stringify(btns)}`);
  };
  await spotChecks('start');
  const sizes = async () => page.locator('.dr-spot .dr-actions button').evaluateAll((bs) => bs.map((b) => [b.innerText.trim(), Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]));
  rec('B-53: touch: key hints hidden (.kbd display none), buttons read "Shove/Call" / "Fold"', (await css(page.locator('.dr-spot .kbd').first(), 'display')) === 'none'
    && (await page.getByRole('button', { name: 'Fold', exact: true }).count()) === 1);
  // Force mistakes: alternate the answers until ≥ 3 Inaccuracy+ (Cấp 1 deals clear hands, so about half are Blunders).
  let bad = 0;
  let checkedSizes = false;
  for (let i = 0; i < 40 && bad < 3; i++) {
    const w = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
    const tapPlay = i % 2 === 0;
    await page.locator(tapPlay ? '.dr-spot button.dr-play' : '.dr-spot button.dr-act-fold').tap();
    await page.waitForSelector('.dr-feedback');
    const g = (await page.locator('.dr-feedback').getAttribute('class')).match(/dr-g-(\w+)/)[1];
    if (['inaccuracy', 'mistake', 'blunder'].includes(g)) bad++;
    if (!checkedSizes) {
      const s = await sizes();
      rec('B-53: coarse pointer: Shove/Call, Fold and Tiếp ≥ 44px tall and ≥ 88px wide', s.length === 3 && s.every(([, w2, h2]) => w2 >= 88 && h2 >= 44), JSON.stringify(s));
      rec('B-53: touch: Tiếp reads "Tiếp" (hint hidden)', /^Tiếp$/.test(s[2][0]) && w.length > 0, s[2][0]);
      checkedSizes = true;
    }
    if (bad < 3) {
      await page.getByRole('button', { name: 'Tiếp' }).tap();
      await spotReady(page);
      if (i === 0) await spotChecks('Tiếp');
    }
  }
  rec('setup: ≥ 3 mistakes forced', bad >= 3, `mistakes=${bad}`);
  // ---------------- B-50 report on the phone ----------------
  await page.getByRole('button', { name: 'Báo cáo phiên' }).tap();
  await page.waitForSelector('.dr-report .dr-worst');
  await page.waitForTimeout(200);
  rec('B-50: report open with ≥ 3 mistakes: scrollWidth ≤ 390', (await overflow(page)) <= W, `sw=${await overflow(page)}`);
  const rows = await page.locator('.dr-worst tbody tr').evaluateAll((trs) => trs.map((tr) => {
    const tds = Array.from(tr.children);
    return { n: tds.length, display: getComputedStyle(tr).display, line2: tds[6].getBoundingClientRect().top > tds[0].getBoundingClientRect().top + 4, text: tr.textContent };
  }));
  const tbl = await page.locator('.dr-worst').evaluate((t) => [t.scrollWidth, t.clientWidth, t.parentElement.scrollWidth, t.parentElement.clientWidth, getComputedStyle(t.querySelector('thead')).position]);
  rec('B-50: "N lỗi nặng nhất" at ≤ 560px = stacked cards: 9 fields per block, line 2 starts at "chose → best", no horizontal scroll',
    rows.length >= 3 && rows.every((r) => r.n === 9 && r.display === 'block' && r.line2) && tbl[0] <= tbl[1] && tbl[2] <= tbl[3] && tbl[4] === 'absolute',
    `${JSON.stringify(tbl)} ${rows.map((r) => r.text).join(' | ').slice(0, 160)}`);
  // "Drill lại": the replayed hand's stage line and buttons in view.
  await page.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ }).tap();
  await spotReady(page);
  await spotChecks('Drill lại');
  await ctx.close();

  // ---------------- B-57 drawer on the phone ----------------
  ({ ctx, page } = await newPage(browser, { viewport: { width: W, height: H }, isMobile: true, hasTouch: true }));
  await drawerChecks(page, W, H, 'phone');
  // ---------------- B-54 label sizes on the phone ----------------
  await tab(page, 'Ranges');
  await page.waitForSelector('.grid .cell-label');
  const fs = parseFloat(await css(page.locator('.grid .cell-label').first(), 'fontSize'));
  rec('B-54: 390px: .cell-label font ≥ 9px', fs >= 9, `${fs}px`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await desktop(browser);
    await phone(browser);
  } finally {
    rec('no page errors / console errors', errors.length === 0, errors.join(' | '));
    await browser.close();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
