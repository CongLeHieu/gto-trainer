// QA P4-1 tester probe: edge cases of the turn + river lab (/?lab=postflop).
// Usage: node qa/scripts/p4-1-tester-probe.cjs http://localhost:4173/
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const log = (ok, name, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -- ' + extra : ''}`);
  const field = (label) => page.getByRole('textbox', { name: label });
  const solveBtn = () => page.getByRole('button', { name: 'Giải', exact: true });
  const summary = page.locator('p', { hasText: 'exploitability' });
  const h3 = async () => (await page.locator('h3').count()) ? page.locator('h3').first().innerText() : '';
  const alerts = async () => (await page.locator('[role=alert]').allInnerTexts()).join(' | ');
  async function waitIdle() {
    await page.waitForFunction(() => !document.querySelector('[role=status]')?.textContent?.includes('Đang giải'), null, { timeout: 120000 });
  }
  async function solve() {
    await solveBtn().click();
    await page.waitForTimeout(100);
    await waitIdle();
  }
  async function setBoard(b) { await field('Board').fill(b); }
  async function loadTurn() { await page.getByRole('button', { name: 'Mẫu turn' }).click(); }
  async function checkCheck() {
    await page.locator('button.pfl-act').first().click();
    await page.locator('button.pfl-act').first().click();
  }

  try {
    await page.goto(new URL('?lab=postflop', base).href);

    // invalid boards
    for (const b of ['Ks 8h 5d', 'Ks 8h 5d 2c 7s 3h', 'Ks Ks 5d 2c', 'Ks 8h 5d Xx']) {
      await setBoard(b);
      await solveBtn().click();
      await page.waitForTimeout(200);
      const a = await alerts();
      log(a.length > 0 && !(await summary.count()), `invalid board "${b}" shows an error, no result`, a);
    }

    // paired and monotone turns
    for (const b of ['Ks 8h 8d 2c', 'Ks 8s 5s 2s', 'As Ad Ah 2c']) {
      await loadTurn();
      await setBoard(b);
      await solve();
      const txt = (await summary.count()) ? await summary.innerText() : (await alerts());
      if (!(await summary.count())) { log(false, `turn ${b} solves`, txt); continue; }
      await checkCheck();
      const n = await page.locator('.pfl-rivers button').count();
      await page.locator('.pfl-rivers button').last().click();
      await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 15000 }).catch(() => {});
      const cards = await page.locator('.pfl-board .card').count();
      const inRange = await page.locator('.pfl-grid .cell:not(.pfl-out)').count();
      log(n === 48 && cards === 5 && inRange > 0, `turn ${b}: 48 rivers, river node opens`, `${txt} | rivers ${n}, board ${cards}, cells ${inRange}, alerts "${await alerts()}"`);
    }

    // stack 0 on the turn: only checks, river is still played
    await loadTurn();
    await field('Stack hiệu dụng').fill('0');
    await solve();
    {
      const acts = await page.locator('.pfl-act').allInnerTexts();
      const ok = (await summary.count()) > 0;
      log(ok && acts.length === 1 && /Check/.test(acts[0]), 'stack 0: turn root has only Check', `${ok ? await summary.innerText() : await alerts()} | ${acts.join(' / ')}`);
      if (ok) {
        await page.locator('button.pfl-act').first().click();
        const ends = await page.locator('.pfl-end').allInnerTexts();
        log(!/all-in/.test(ends.join(' ')), 'stack 0: IP check-behind is not labelled as an all-in', `h3 "${await h3()}" | ${ends.join(' / ')}`);
      }
    }

    // all-in on the turn: called -> 'all-in, chia nốt river', no picker
    await loadTurn();
    await solve();
    {
      const allin = page.locator('button.pfl-act', { hasText: 'All-in' });
      if (await allin.count()) {
        await allin.first().click();
        const ends = await page.locator('.pfl-end').allInnerTexts();
        const callEnd = ends.find((t) => /Call/.test(t));
        log(!!callEnd && /all-in, chia nốt river/.test(callEnd) && !(await page.locator('button.pfl-act', { hasText: 'Call' }).count()),
          'turn all-in: Call is a terminal "all-in, chia nốt river" (no picker button)', ends.join(' / '));
      } else log(false, 'turn all-in button exists at root', (await page.locator('.pfl-act').allInnerTexts()).join(' / '));
      // bet-call (not all-in) leads to a river picker
      await page.locator('nav.pfl-path button', { hasText: 'Gốc' }).click();
      const bet = page.locator('button.pfl-act', { hasText: 'Bet' }).first();
      await bet.click();
      const call = page.locator('button.pfl-act', { hasText: 'Call' });
      const hasCall = await call.count();
      if (hasCall) await call.first().click();
      log(hasCall > 0 && /Chọn lá river/.test(await h3()), 'turn bet-call opens the river picker', await h3());
    }

    // breadcrumbs: open a river, back to root, other river, crumb back to the river node
    await page.locator('nav.pfl-path button', { hasText: 'Gốc' }).click();
    await checkCheck();
    await page.getByRole('button', { name: 'River A♥' }).click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 });
    const crumbs1 = await page.locator('nav.pfl-path').innerText();
    log(/River A♥/.test(crumbs1), 'breadcrumb shows "River A♥"', crumbs1);
    // walk one step into the river, then click the River crumb
    await page.locator('button.pfl-act').first().click();
    await page.locator('nav.pfl-path button', { hasText: 'River A♥' }).click();
    log(/Lượt OOP/.test(await h3()) && (await page.locator('.pfl-board .card').count()) === 5, 'clicking River crumb returns to the river root', await h3());
    // the crumb before River returns to the picker
    const crumbBtns = page.locator('nav.pfl-path button');
    // (fixer P4-1 D-2: the current crumb is plain text now, so the crumb before River is the last button)
    await crumbBtns.nth((await crumbBtns.count()) - 1).click();
    log(/Chọn lá river/.test(await h3()) && (await page.locator('.pfl-board .card').count()) === 4, 'crumb before River returns to the picker with a 4-card board', await h3());
    await page.locator('nav.pfl-path button', { hasText: 'Gốc' }).click();
    log(/Lượt OOP/.test(await h3()) && (await page.locator('.pfl-board .card').count()) === 4, 'Gốc returns to the turn root', await h3());

    // re-solve while a river is open; click an unloaded river during the solve
    await checkCheck();
    await page.getByRole('button', { name: 'River A♥' }).click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 });
    await field('Stack hiệu dụng').fill('31');
    await solveBtn().click();
    await page.waitForTimeout(150);
    // go to the picker of the OLD result while solving and open an unloaded river
    const crumbs = page.locator('nav.pfl-path button');
    await crumbs.nth((await crumbs.count()) - 1).click();
    const busyNow = await page.locator('[role=status]', { hasText: 'Đang giải' }).count();
    await page.getByRole('button', { name: 'River 2♥' }).click().catch(() => {});
    await waitIdle();
    await page.waitForTimeout(1500);
    const afterTxt = await h3();
    const err = await page.locator('.pfl-lab section.panel').nth(1).locator('[role=alert]').allInnerTexts().catch(() => []);
    log(true, 'INFO re-solve while river open, picking an old-result river mid-solve', `busy during click: ${busyNow}, h3 after: "${afterTxt}", result alerts: "${err.join(' | ')}", path: "${await page.locator('nav.pfl-path').innerText()}"`);

    // abort a solve, then open a river of the old result
    await loadTurn();
    await solve();
    await field('Size bet OOP').fill('33, 75, 125');
    await field('Size bet IP').fill('33, 75, 125');
    await field('Số lần raise').fill('3');
    await solveBtn().click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Dừng' }).click();
    await page.waitForTimeout(300);
    await checkCheck();
    // fixer P4-1 T-3: the stopped worker took the shown solution with it; unopened rivers are disabled and a note says so
    const r3 = page.getByRole('button', { name: 'River 3♣' });
    const staleNote = await page.locator('.warn', { hasText: 'Giải lại' }).count();
    log((await r3.isDisabled()) && staleNote === 1, 'abort a solve: unopened rivers of the old result are disabled, with a note', `disabled ${await r3.isDisabled()}, note ${staleNote}`);

    // failed re-solve (empty IP range) after a good one, then open a river of the shown result
    await loadTurn();
    await solve();
    await field('Range IP').fill('22');
    await field('Board').fill('Ks 8h 5d 2c');
    await field('Range OOP').fill('AA');
    // AA vs 22 is valid; make IP range empty after board removal: IP 'KK' with board Ks: still 3 combos. Use 'K8o' only?
    await field('Range IP').fill('');
    await solveBtn().click();
    await page.waitForTimeout(1500);
    const failMsg = await alerts();
    if (await page.locator('nav.pfl-path button', { hasText: 'Gốc' }).count()) await page.locator('nav.pfl-path button', { hasText: 'Gốc' }).click();
    await checkCheck();
    await page.getByRole('button', { name: 'River 4♣' }).click();
    await page.waitForTimeout(2000);
    // fixer P4-1 R-3: the worker frees the old solve only once the new tree exists, so a refused config keeps it usable
    log(/Lượt OOP/.test(await h3()), 'failed re-solve keeps the shown result usable (river opens)', `solve error "${failMsg}" | after: h3 "${await h3()}", alerts "${await alerts()}"`);

    log(errors.length === 0, 'no pageerror / console errors', errors.join(' | '));
  } catch (e) {
    log(false, 'probe crashed', String(e));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
