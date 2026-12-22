// B-81 browser check: Ranges → "Nạp range giải đấu" (docs/specs/B-81.md, "Browser checks").
// Usage: node qa/scripts/b81-tester.cjs [baseUrl]   (expects `npx vite preview --port 4173`, or pass another base URL)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
let failed = 0;
const rec = (name, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

const PF = 'Nạp từ Preflop 15–60bb';
const NASH = 'Nạp từ Nash chart';

/** Helpers bound to one page. */
function on(page) {
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const h = {
    btn,
    tab: (name) => page.locator('nav button', { hasText: name }).first().click(),
    pct: async () => +(await page.locator('p.muted.small', { hasText: '% combos' }).textContent()).match(/([\d.]+)% combos/)[1],
    /** Weight (0..100) of a class on the Ranges grid, from the cell's title ("72o: 100%"). */
    weight: async (label) => +(await page.locator('.cell', { hasText: new RegExp(`^${label}$`) }).getAttribute('title')).match(/: (\d+)%/)[1],
    caption: async () => ((await page.locator('.ri-caption').count()) ? (await page.locator('.ri-caption').textContent()).trim() : ''),
    clear: () => btn('Xoá lưới').click(),
    openForm: async (name) => {
      const b = btn(name);
      if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
      await page.waitForSelector('.ri-form', { timeout: 10000 });
    },
    /** Clicks "Nạp vào lưới" and waits for the outcome: caption changed, confirmation, or error. */
    importNow: async ({ confirm = true, timeout = 30000 } = {}) => {
      const before = await h.caption();
      const t0 = Date.now();
      await btn('Nạp vào lưới').click();
      await page.waitForFunction((prev) => {
        const cap = document.querySelector('.ri-caption')?.textContent?.trim() ?? '';
        return document.querySelector('.ri-confirm') || document.querySelector('.ri-form p.error') || (cap && cap !== prev);
      }, before, { timeout });
      const ms = Date.now() - t0;
      if (confirm && (await page.locator('.ri-confirm').count())) {
        await btn('Thay range').click();
        await page.waitForSelector('.ri-loaded', { timeout: 5000 });
      }
      return ms;
    },
    settings: async (fn) => {
      await page.locator('button.settings-btn').click();
      const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      await d.waitFor();
      await fn(d);
      await d.getByRole('button', { name: 'Lưu' }).click();
      await d.waitFor({ state: 'hidden' });
    },
  };
  return h;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('nav button');
  const p = on(page);
  // Any "vòng lặp" progress text ever shown in the import form (grid imports must not show one).
  await page.evaluate(() => {
    window.__iterSeen = false;
    new MutationObserver(() => { if (/vòng lặp/.test(document.querySelector('.ri-status')?.textContent ?? '')) window.__iterSeen = true; })
      .observe(document.body, { subtree: true, childList: true, characterData: true });
  });

  // 1. Buttons, defaults from the default settings (GG, 8-max, BB ante 1bb, PKO, mid stage, avg 40bb, hero BTN)
  await p.tab('Ranges');
  rec('1: both import buttons, grid starts at 0.0% combos', (await p.btn(PF).count()) === 1 && (await p.btn(NASH).count()) === 1 && (await p.pct()) === 0
    && (await page.getByRole('group', { name: 'Nạp range giải đấu' }).count()) === 1);
  await p.openForm(PF);
  const settingsLine = (await page.locator('.ri-settings').textContent()).trim();
  rec('1: preflop settings line + "Thiết lập giải"', settingsLine.startsWith('8-max · BB ante 1bb · open 2bb') && (await p.btn('Thiết lập giải').count()) === 1, settingsLine);
  const icm = (await page.locator('.ri-icm').textContent()).trim();
  rec('1: PKO chipEV note', /PKO/.test(icm) && /range nạp vào là chipEV, chưa tính ICM \/ bounty\./.test(icm), icm);
  rec('1: preflop defaults = importDefaults (RFI, BTN, 40bb, Open (Raise + All-in)), aria-pressed / aria-controls',
    (await page.getByRole('radio', { name: 'Open (RFI)' }).isChecked()) && (await page.getByLabel('Vị trí hero').inputValue()) === '2'
    && (await page.getByLabel('Stack', { exact: true }).inputValue()) === '40' && (await page.getByLabel('Hành động').inputValue()) === '0'
    && (await page.locator('select[aria-label="Hành động"] option').first().textContent()) === 'Open (Raise + All-in)'
    && (await p.btn(PF).getAttribute('aria-pressed')) === 'true' && (await p.btn(PF).getAttribute('aria-controls')) === 'ri-form'
    && (await p.btn(PF).getAttribute('class')).includes('active'));
  await p.openForm(NASH);
  rec('1: Nash defaults (Open shove, BTN, 20bb) and the > 20bb note at 40bb settings',
    (await page.getByRole('radio', { name: 'Open shove (được fold tới)' }).isChecked()) && (await page.getByLabel('Vị trí', { exact: true }).inputValue()) === '5'
    && (await page.getByLabel('Stack', { exact: true }).inputValue()) === '20'
    && /Stack trong thiết lập giải là 40bb: Nash chart chỉ tới 20bb/.test(await page.locator('.ri-stack-note').textContent())
    && !(await page.locator('.ri-settings').textContent()).includes('open '));
  await p.btn(NASH).click();
  rec('1: clicking the open button again closes the form', (await page.locator('.ri-form').count()) === 0 && (await p.btn(NASH).getAttribute('aria-pressed')) === 'false');

  // 2. Preflop RFI import on the grid
  await p.openForm(PF);
  const ms = await p.importNow();
  const cap = await p.caption();
  const gridPct = await p.pct();
  rec('2: RFI grid import: caption "… · Dữ liệu tính sẵn", < 1 s, no "vòng lặp"',
    cap === 'Đã nạp: BTN open (RFI) — 40bb — chipEV · Open (Raise + All-in) · Dữ liệu tính sẵn' && ms < 1000 && !(await page.evaluate(() => window.__iterSeen)),
    `${cap} | ${ms} ms`);
  rec('2: status names the import, focus stays on "Nạp vào lưới"', /^Đã nạp BTN open 40bb \([\d.]+% combos\)$/.test((await page.locator('.ri-status').textContent()).trim())
    && (await page.evaluate(() => document.activeElement?.textContent)) === 'Nạp vào lưới', await page.locator('.ri-status').textContent());
  await p.tab('Study');
  await p.btn('Preflop 15–60bb').click();
  await page.waitForSelector('.pfs-spot');
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '40', exact: true }).click();
  await page.waitForFunction(() => /— 40bb —/.test(document.querySelector('h3.pf-title')?.textContent ?? '') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 30000 });
  const summary = await page.locator('.pf-summary').textContent();
  const fold = +summary.match(/Fold ([\d.]+)%/)[1];
  rec('2: grid % combos within 0.6 points of Study "Raise + All-in"', Math.abs(gridPct - (100 - fold)) <= 0.6, `grid ${gridPct}% vs Study ${(100 - fold).toFixed(1)}% (${summary})`);
  await p.tab('Ranges');
  rec('2: the form and the caption survive a tab switch', (await page.locator('.ri-form').count()) === 1 && (await p.caption()) === cap);

  // 3. vsRaise BB Defend, vsJam BB Call
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  const bbOpts = await page.locator('select[aria-label="Hành động"] option').allTextContents();
  await p.clear();
  await p.importNow();
  const defendCap = await p.caption();
  rec('3: vsRaise BB Defend non-empty', bbOpts[0] === 'Defend (Call + 3-bet + All-in)' && /^Đã nạp: BB vs BTN open 2bb — 40bb — chipEV · Defend/.test(defendCap) && (await p.pct()) > 0,
    `${bbOpts.join(' / ')} | ${defendCap} | ${await p.pct()}%`);
  await page.getByLabel('Vị trí hero').selectOption({ label: 'CO' });
  const coOpts = await page.locator('select[aria-label="Hành động"] option').allTextContents();
  rec('3: no "Call" for a non-BB vsRaise hero', coOpts.length > 0 && !coOpts.some((o) => /Call/.test(o)), coOpts.join(' / '));
  await page.getByRole('radio', { name: 'Gặp open shove' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await p.clear();
  await p.importNow();
  const jamCap = await p.caption();
  rec('3: vsJam BB Call (static action) non-empty', (await page.locator('.ri-action').textContent()) === 'Hành động: Call' && /^Đã nạp: BB vs SB shove — 40bb — chipEV · Call/.test(jamCap) && (await p.pct()) > 0,
    `${jamCap} | ${await p.pct()}%`);

  // 4. Nash push UTG 10bb at 9-max BB ante; call chart BB vs SB
  await p.settings(async (d) => { await d.getByLabel('Số ghế mỗi bàn').selectOption('9'); });
  await p.openForm(NASH);
  await page.getByRole('radio', { name: 'Open shove (được fold tới)' }).check();
  await page.getByLabel('Vị trí', { exact: true }).selectOption({ label: 'UTG' });
  await page.getByLabel('Stack', { exact: true }).selectOption('10');
  await p.clear();
  await p.importNow();
  const nashCap = await p.caption();
  rec('4: Nash push UTG 10bb: AA 100%, 72o 0%, exact caption', (await p.weight('AA')) === 100 && (await p.weight('72o')) === 0
    && nashCap === 'Đã nạp: Nash chart 9-max · BB ante 1bb — UTG shove khi được fold tới — 10bb — chipEV', nashCap);
  await page.getByRole('radio', { name: 'Gặp shove (call / fold)' }).check();
  await page.getByLabel('Người shove').selectOption({ label: 'SB' });
  await page.getByLabel('Người call').selectOption({ label: 'BB' });
  await page.getByLabel('Stack', { exact: true }).selectOption('10');
  await p.clear();
  await p.importNow();
  rec('4: call chart BB vs SB 10bb non-empty', (await p.pct()) > 0 && /BB call vs SB shove — 10bb — chipEV$/.test(await p.caption()), await p.caption());

  // 5. Overwrite confirmation
  await page.getByRole('radio', { name: 'Open shove (được fold tới)' }).check();
  await page.getByLabel('Vị trí', { exact: true }).selectOption({ label: 'UTG' });
  await page.getByLabel('Stack', { exact: true }).selectOption('10');
  await p.clear();
  await page.locator('.cell', { hasText: /^72o$/ }).click();
  await p.importNow({ confirm: false });
  const confirmText = (await page.locator('.ri-confirm').textContent()) ?? '';
  rec('5: confirmation shown, focus on "Thay range"', (await page.getByRole('group', { name: 'Xác nhận thay range' }).count()) === 1
    && /Lưới đang có range \([\d.]+% combos\)\. Thay bằng UTG shove 10bb \(Nash\) \([\d.]+% combos\)\?/.test(confirmText)
    && (await page.evaluate(() => document.activeElement?.textContent)) === 'Thay range', confirmText);
  await page.keyboard.press('Escape');
  rec('5: Escape keeps the range (72o still 100%)', (await page.locator('.ri-confirm').count()) === 0 && (await p.weight('72o')) === 100);
  await p.importNow({ confirm: false });
  await p.btn('Thay range').click();
  rec('5: "Thay range" replaces it', (await p.weight('72o')) === 0 && (await p.weight('AA')) === 100 && (await page.locator('.ri-loaded').count()) === 1);

  // 6. Persistence across a tab switch during a live solve (off-grid open 2.3bb)
  await p.settings(async (d) => { await d.getByLabel('Open size (bb)').fill('2.3'); });
  await p.openForm(PF);
  await page.getByRole('radio', { name: 'Open (RFI)' }).check();
  const offGrid = await page.locator('.ri-offgrid').count();
  await p.clear();
  await p.btn('Nạp vào lưới').click();
  await page.waitForTimeout(150);
  await p.tab('Equity');
  await page.waitForTimeout(10000);
  await p.tab('Ranges');
  let ready = (await page.locator('.ri-loaded, .ri-confirm').count()) > 0;
  const readyOnReturn = ready;
  if (!ready) ready = await page.waitForSelector('.ri-loaded, .ri-confirm', { timeout: 60000 }).then(() => true, () => false);
  const liveCap = await p.caption();
  rec('6: live solve finished while away is applied on return, caption shown', offGrid === 1 && ready && /open 2\.3bb|Giải trực tiếp/.test(liveCap) && (await p.pct()) > 0,
    `${liveCap} | ready on return: ${readyOnReturn}`);

  // 8. Keyboard only: import → confirm → keep (grid holds a range now)
  await page.locator('main').focus();
  let reached = false;
  for (let i = 0; i < 120 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = (await page.evaluate(() => document.activeElement?.getAttribute('name'))) === 'ri-node';
  }
  await page.keyboard.press('ArrowRight'); // radio group: Open (RFI) → Gặp open raise
  const arrowed = await page.getByRole('radio', { name: 'Gặp open raise' }).isChecked();
  await page.keyboard.press('ArrowLeft');
  let onImport = false;
  for (let i = 0; i < 40 && !onImport; i++) {
    await page.keyboard.press('Tab');
    onImport = (await page.evaluate(() => document.activeElement?.textContent)) === 'Nạp vào lưới';
  }
  const before = await p.pct();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ri-confirm', { timeout: 30000 });
  const focusReplace = (await page.evaluate(() => document.activeElement?.textContent)) === 'Thay range';
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ri-confirm', { state: 'detached' });
  const replacedOk = (await page.locator('.ri-loaded').count()) === 1;
  await page.locator('.cell', { hasText: /^72o$/ }).click(); // grid differs from the import again
  const painted = await p.pct();
  await p.btn('Nạp vào lưới').focus();
  await page.keyboard.press(' ');
  await page.waitForSelector('.ri-confirm', { timeout: 30000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.ri-confirm', { state: 'detached' });
  rec('8: keyboard only: arrows switch the node, Enter imports, Enter confirms, Space + Escape keeps',
    reached && arrowed && onImport && focusReplace && replacedOk && (await p.pct()) === painted && (await p.weight('72o')) === 100,
    JSON.stringify({ reached, arrowed, onImport, focusReplace, replacedOk, before, painted }));

  // 9. One "xấp xỉ" in the Ranges view (each form), no console errors
  const xapxi = async () => page.evaluate(() => (document.querySelector('main').innerText.match(/xấp xỉ/g) ?? []).length);
  const pfCount = await xapxi();
  await p.openForm(NASH);
  rec('9: exactly one "xấp xỉ" in the Ranges view', pfCount === 1 && (await xapxi()) === 1, `${pfCount} / ${await xapxi()}`);

  // 7. Failures (own page: aborted requests log console errors there)
  {
    const fp = await browser.newPage();
    await fp.goto(BASE);
    await fp.waitForSelector('nav button');
    const f = on(fp);
    await fp.route('**/preflop/**', (r) => r.abort());
    await f.tab('Ranges');
    await f.openForm(PF);
    await f.importNow({ timeout: 60000 });
    const fcap = await f.caption();
    rec('7: grid files blocked: import completes with the "fetch" note', /· Giải trực tiếp · Không tải được dữ liệu tính sẵn \(mạng\?\) — đã giải trực tiếp\.$/.test(fcap), fcap);
    await fp.unroute('**/preflop/**');
    await fp.route('**/nash-*.js', (r) => r.abort());
    await f.openForm(NASH);
    await f.clear();
    await f.importNow();
    const err = (await fp.locator('.ri-form p.error').count()) ? await fp.locator('.ri-form p.error').textContent() : '';
    rec('7: Nash chunk blocked: p.error names "Nạp vào lưới"', err.includes('"Nạp vào lưới"') && (await fp.locator('.ri-form p.error').getAttribute('role')) === 'alert', err);
    await fp.unroute('**/nash-*.js');
    await f.importNow();
    rec('7: after unroute the retry succeeds', (await fp.locator('.ri-form p.error').count()) === 0 && /^Đã nạp: Nash chart/.test(await f.caption()) && (await f.pct()) > 0, await f.caption());
    await fp.close();
  }

  // 9. 390 px: no horizontal overflow with either form open
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    mp.on('pageerror', (e) => errors.push('pageerror (phone): ' + e.message));
    mp.on('console', (m) => { if (m.type() === 'error') errors.push('console (phone): ' + m.text()); });
    await mp.goto(BASE);
    await mp.waitForSelector('nav button');
    const m = on(mp);
    await m.tab('Ranges');
    const widths = [];
    for (const name of [PF, NASH]) {
      await m.openForm(name);
      widths.push(await mp.evaluate(() => document.documentElement.scrollWidth));
    }
    rec('9: no horizontal overflow at 390 px', widths.every((w) => w <= 390), widths.join(' / '));
    await ctx.close();
  }

  rec('9: no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
