// B-81 tester exploration, part 2: Huỷ during a live solve, painting / tab switches mid-import, overwrite confirm,
// settings change with a pending result, text round trip, 390 px, keyboard. Usage as b81-tester-explore.cjs.
const { chromium } = require('playwright');
const { on, newPage, rec, info, SC, PF, NASH } = require('./b81-tester-explore.cjs');
const SHOTS = __dirname + '/../reports/B-81/';
let failedLocal = 0;
const r = (n, p, d) => { if (!p) failedLocal++; rec(n, p, d); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await newPage(browser, errors);
  const p = on(page);
  const focusText = () => page.evaluate(() => document.activeElement?.textContent ?? document.activeElement?.tagName);
  const status = async () => ((await p.text('.ri-status')) ?? '').trim();

  // --- 1. Huỷ during a live solve (9-max, open 2.3bb = off grid) ---
  await p.setSettings('open23');
  await p.tab('Ranges');
  await p.openForm(PF);
  await page.getByLabel('Stack', { exact: true }).selectOption('60');
  await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' });
  await p.btn('Nạp vào lưới').click();
  const st1 = await status();
  const huy = await p.btn('Huỷ').count();
  await page.waitForTimeout(100);
  await p.btn('Huỷ').click().catch(() => {});
  await page.waitForTimeout(100);
  const after = { status: await status(), huy: await p.btn('Huỷ').count(), disabled: await p.btn('Nạp vào lưới').isDisabled(), focus: await focusText(), pct: await p.pct(), cap: await p.caption() };
  await page.waitForTimeout(8000);
  const later = { pct: await p.pct(), cap: await p.caption(), confirm: await page.locator('.ri-confirm').count(), err: await p.errText() };
  r('Huỷ: status while running + Huỷ button', /^Đang giải/.test(st1) && huy === 1, `status="${st1}" huy=${huy}`);
  r('Huỷ: stops running, button enabled, nothing applied', after.huy === 0 && !after.disabled && after.pct === 0 && after.cap === '', JSON.stringify(after));
  r('Huỷ: focus returns to "Nạp vào lưới"', after.focus === 'Nạp vào lưới', after.focus);
  r('Huỷ: the cancelled result never lands later', later.pct === 0 && later.cap === '' && later.confirm === 0 && later.err.length === 0, JSON.stringify(later));
  const ms2 = await p.importNow();
  r('Huỷ: importing the same spot again is fast (cached in the worker)', ms2 < 600 && (await p.pct()) > 0, `${ms2}ms "${await p.caption()}"`);

  // Huỷ then start a different spot right away: only the second lands
  await page.getByLabel('Stack', { exact: true }).selectOption('50');
  await p.clear();
  await p.btn('Nạp vào lưới').click();
  await p.btn('Huỷ').click();
  await page.getByLabel('Stack', { exact: true }).selectOption('15');
  await p.importNow();
  await page.waitForTimeout(6000);
  r('Huỷ + new import: only the new spot lands', /— 15bb —/.test(await p.caption()) && (await page.locator('.ri-confirm').count()) === 0, await p.caption());

  // progress text on a slower live solve
  await page.evaluate(() => { window.__prog = []; new MutationObserver(() => { const t = document.querySelector('.ri-status')?.textContent ?? ''; if (t && window.__prog[window.__prog.length - 1] !== t) window.__prog.push(t); })
    .observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await page.getByLabel('Stack', { exact: true }).selectOption('30');
  await page.getByLabel('Vị trí hero').selectOption({ label: 'CO' });
  await p.clear();
  await p.importNow();
  const prog = await page.evaluate(() => window.__prog);
  info('live solve status sequence (30bb CO open 2.3):', JSON.stringify(prog.slice(0, 4)), '...', JSON.stringify(prog.slice(-2)));

  // --- 2. Paint during a live solve → confirm decided on arrival ---
  await page.getByLabel('Stack', { exact: true }).selectOption('20');
  await p.clear();
  await p.btn('Nạp vào lưới').click();
  await page.locator('.cell', { hasText: /^72o$/ }).click();
  await page.waitForSelector('.ri-confirm, .ri-loaded', { timeout: 30000 });
  r('paint during the solve → confirmation on arrival, focus on Thay range', (await page.locator('.ri-confirm').count()) === 1 && (await focusText()) === 'Thay range', await focusText());
  await p.btn('Giữ range hiện tại').click();
  r('Giữ (click): 72o kept, focus on Nạp vào lưới', (await p.weight('72o')) === 100 && (await p.pct()) < 1 && (await focusText()) === 'Nạp vào lưới', `${await p.pct()} ${await focusText()}`);

  // --- 3. Tab switch mid-solve with a painted grid → pending on return; switch while pending ---
  await page.getByLabel('Stack', { exact: true }).selectOption('25');
  await p.btn('Nạp vào lưới').click();
  await p.tab('Equity');
  await page.waitForTimeout(6000);
  await p.tab('Ranges');
  await page.waitForSelector('.ri-confirm, .ri-loaded', { timeout: 30000 }).catch(() => {});
  const pend = await page.locator('.ri-confirm').count();
  r('tab switch mid-solve (grid painted): confirmation waits on return', pend === 1, `confirm=${pend} focus=${await focusText()}`);
  info('focus on return with pending:', await focusText());
  await p.tab('Trainer');
  await p.tab('Ranges');
  r('pending survives a second tab switch', (await page.locator('.ri-confirm').count()) === 1);
  // QA B-81 R-1: focus is on the tab button (not on nothing / in the form), so it is not moved; the status announces it.
  r('fix R-1: returning to the tab does not steal focus; the status announces the confirmation', (await focusText()) === 'Ranges'
    && /^Có range mới chờ xác nhận/.test(await status()), `${await focusText()} | ${await status()}`);
  await p.btn('Thay range').click();
  r('Thay range after return applies the 25bb import', /— 25bb —/.test(await p.caption()) && (await p.weight('72o')) === 0, await p.caption());

  // --- 4. Close the form / switch source while running ---
  await page.getByLabel('Stack', { exact: true }).selectOption('40');
  await page.getByLabel('Vị trí hero').selectOption({ label: 'HJ' });
  await p.clear();
  await p.btn('Nạp vào lưới').click();
  await p.btn(NASH).click();
  await page.waitForSelector('.ri-form');
  const nashWhileRunning = { status: await status(), disabled: await p.btn('Nạp vào lưới').isDisabled(), huy: await p.btn('Huỷ').count() };
  info('Nash form opened while a preflop import runs:', JSON.stringify(nashWhileRunning));
  r('fix T-4: the Nash form names the running preflop import (not its progress)', nashWhileRunning.status === 'Đang nạp range từ Preflop 15–60bb…'
    && nashWhileRunning.disabled && nashWhileRunning.huy === 1, JSON.stringify(nashWhileRunning));
  await p.btn(NASH).click(); // close
  await page.waitForTimeout(6000);
  const pctClosed = await p.pct();
  await p.openForm(PF);
  r('form closed mid-solve: result applied (empty grid), caption shown on reopen', pctClosed > 0 && /HJ open \(RFI\) — 40bb/.test(await p.caption()), `${pctClosed}% "${await p.caption()}"`);

  // --- 5. Settings change while a result is pending ---
  await page.locator('.cell', { hasText: /^72o$/ }).click();
  await page.getByLabel('Stack', { exact: true }).selectOption('15');
  await p.btn('Nạp vào lưới').click();
  await page.waitForSelector('.ri-confirm', { timeout: 30000 });
  const pendName = await page.locator('.ri-confirm p').textContent();
  await p.settings(async (d) => { await d.getByLabel('Số ghế mỗi bàn').selectOption('6'); });
  const pendAfter = (await page.locator('.ri-confirm').count()) ? await page.locator('.ri-confirm p').textContent() : null;
  info('pending confirm after changing settings to 6-max:', JSON.stringify({ before: pendName, after: pendAfter, settingsLine: (await p.text('.ri-settings'))?.trim(), hero: await p.selText('Vị trí hero') }));
  r('fix T-2: a settings change drops the pending import, with a note', pendAfter === null && /^Thiết lập giải đã đổi/.test(await status()) && (await p.weight('72o')) === 100,
    await status());
  if (pendAfter) await p.btn('Giữ range hiện tại').click();

  // --- 6. Caption hides: paint, Xoá lưới, Text → lưới; text round trip ---
  await p.setSettings('default');
  await p.tab('Ranges');
  await p.openForm(PF);
  await page.getByRole('radio', { name: 'Gặp open raise' }).check();
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
  await p.importNow();
  const w0 = await p.weights();
  const pct0 = await p.pct();
  const mixed = w0.filter((x) => x > 0 && x < 100).length;
  await p.btn('Lưới → text').click();
  const txt = await page.locator('textarea').inputValue();
  await p.btn('Text → lưới').click();
  const w1 = await p.weights();
  r('text round trip of an import (Lưới → text → lưới) is exact', JSON.stringify(w0) === JSON.stringify(w1) && (await p.pct()) === pct0, `mixed cells=${mixed} pct ${pct0} -> ${await p.pct()} textLen=${txt.length}`);
  r('Text → lưới hides the caption', (await page.locator('.ri-loaded').count()) === 0);
  await p.importNow();
  await page.locator('.cell', { hasText: /^32o$/ }).click();
  r('paint hides the caption', (await page.locator('.ri-loaded').count()) === 0);
  await p.importNow();
  await p.clear();
  r('Xoá lưới hides the caption', (await page.locator('.ri-loaded').count()) === 0);

  // RFI → switch hero to BB on vsRaise then back to RFI: hero select keeps a valid option
  await page.getByRole('radio', { name: 'Open (RFI)' }).check();
  const rfiHero = { hero: await p.selText('Vị trí hero'), note: await p.text('.ri-hero-note') };
  info('vsRaise BB → Open (RFI): hero shown', JSON.stringify(rfiHero));
  r('switching to RFI from a BB hero shows a valid hero option', !!rfiHero.hero);

  // --- 7. 390 px with confirmation + caption, Nash call form ---
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await mctx.newPage();
  mp.on('pageerror', (e) => errors.push('pageerror (phone): ' + e.message));
  mp.on('console', (m) => { if (m.type() === 'error') errors.push('console (phone): ' + m.text()); });
  await mp.goto(require('./b81-tester-explore.cjs').BASE);
  await mp.waitForSelector('nav button');
  const m = on(mp);
  await m.tab('Ranges');
  const sw = () => mp.evaluate(() => [document.documentElement.scrollWidth, ...[...document.querySelectorAll('.ri-form *')].filter((e) => e.getBoundingClientRect().right > 391).map((e) => e.tagName + '.' + e.className)]);
  await m.openForm(PF);
  await mp.getByRole('radio', { name: 'Gặp open raise' }).check();
  await m.importNow();
  await mp.locator('.cell', { hasText: /^72o$/ }).tap();
  await m.btn('Nạp vào lưới').tap();
  await mp.waitForSelector('.ri-confirm');
  const w390a = await sw();
  await mp.locator('.ri-form').screenshot({ path: SHOTS + 'tester-390-preflop-confirm.png' });
  await m.btn('Thay range').tap();
  await m.openForm(NASH);
  await mp.getByRole('radio', { name: 'Gặp shove (call / fold)' }).check();
  const w390b = await sw();
  await mp.locator('.ri-form').screenshot({ path: SHOTS + 'tester-390-nash-call.png' });
  r('390 px: no overflow with confirm (preflop) and the Nash call form', w390a[0] <= 390 && w390b[0] <= 390 && w390a.length === 1 && w390b.length === 1, JSON.stringify([w390a, w390b]));
  const sizes = await mp.$$eval('.ri-form button, .ri-form select, .ri-form input[type=radio], #ri-form ~ *, [aria-label="Nạp range giải đấu"] button', (els) =>
    els.map((e) => { const b = e.getBoundingClientRect(); return `${e.tagName}${e.textContent ? ':' + e.textContent.slice(0, 18) : ''}=${Math.round(b.width)}x${Math.round(b.height)}`; }));
  info('390 px control sizes:', sizes.join(', '));
  await mctx.close();

  // --- 8. Keyboard: open the Nash form with Enter, change selects with arrows, import, confirm group Escape from "Giữ" ---
  await page.locator('.cell', { hasText: /^72o$/ }).click(); // grid non-empty
  await p.btn(PF).click(); // close
  await p.btn(NASH).focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ri-form');
  let k = 0, onStack = false;
  for (; k < 30 && !onStack; k++) { await page.keyboard.press('Tab'); onStack = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Stack'); }
  await page.keyboard.press('ArrowUp');
  const stackVal = await p.selText('Stack');
  let onBtn = false;
  for (k = 0; k < 10 && !onBtn; k++) { await page.keyboard.press('Tab'); onBtn = (await focusText()) === 'Nạp vào lưới'; }
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ri-confirm', { timeout: 10000 });
  await page.keyboard.press('Tab'); // → Giữ range hiện tại
  const onKeep = (await focusText()) === 'Giữ range hiện tại';
  await page.keyboard.press('Escape');
  const keptK = (await page.locator('.ri-confirm').count()) === 0 && (await p.weight('72o')) === 100;
  r('keyboard: Enter opens the Nash form, arrows change Stack, Enter imports, Escape from "Giữ" keeps', onStack && onBtn && onKeep && keptK, JSON.stringify({ onStack, stackVal, onBtn, onKeep, keptK, focus: await focusText() }));
  // aria
  const aria = await page.evaluate(() => [...document.querySelectorAll('.ri-form select, .ri-form button')].map((e) => {
    const lab = e.closest('label')?.textContent?.trim().split(/\s/)[0] ?? ''; return { tag: e.tagName, aria: e.getAttribute('aria-label'), text: e.tagName === 'BUTTON' ? e.textContent : lab };
  }).filter((x) => x.tag === 'SELECT' && !(x.aria && document.querySelector(`select[aria-label="${x.aria}"]`).closest('label').textContent.trim().startsWith(x.aria))));
  r('every select: visible label starts with its aria-label', aria.length === 0, JSON.stringify(aria));

  r('no console / page errors (part 2)', errors.length === 0, errors.slice(0, 8).join(' | '));
  await browser.close();
  console.log(failedLocal ? `\n${failedLocal} FAILED` : '\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
