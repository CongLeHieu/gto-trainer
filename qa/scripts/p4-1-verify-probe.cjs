// QA P4-1 verify probe: street-relative river labels, tokens after abort (R-1), river picker opens (StrictMode under dev).
// Usage: node qa/scripts/p4-1-verify-probe.cjs http://localhost:4173/ [--quick]
const { chromium } = require('playwright');
(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const quick = process.argv.includes('--quick');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  let fails = 0;
  const log = (ok, name, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -- ' + extra : ''}`); };
  const solveBtn = () => page.getByRole('button', { name: 'Giải', exact: true });
  const h3 = async () => (await page.locator('h3').count()) ? page.locator('h3').first().innerText() : '';
  const alerts = async () => (await page.locator('[role=alert]').allInnerTexts()).join(' | ');
  const acts = async () => (await page.locator('button.pfl-act').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
  const waitIdle = () => page.waitForFunction(() => !document.querySelector('[role=status]')?.textContent?.includes('Đang giải'), null, { timeout: 120000 });
  async function solve() { await solveBtn().click(); await page.waitForTimeout(100); await waitIdle(); }
  const act = (re) => page.locator('button.pfl-act').filter({ hasText: new RegExp('^\\s*' + re.source.replace(/^\^/, '')) }).first();
  async function openRiver(idx = 0) {
    await page.locator('.pfl-rivers button:not([disabled])').nth(idx).click();
    await page.locator('h3', { hasText: /Lượt (OOP|IP)/ }).waitFor({ timeout: 15000 });
  }
  try {
    await page.goto(new URL('?lab=postflop', base).href);
    await page.getByRole('button', { name: 'Mẫu turn' }).click();
    await solve();
    // turn: OOP check, IP bet, OOP call -> river picker
    await act(/^Check/).click();
    const ipTurn = await acts();
    const turnBet = ipTurn.find((s) => /^Bet/.test(s));
    await act(/^Bet/).click();
    const oopFacing = await acts();
    await act(/^Call/).click();
    const pick = await h3();
    log(/Chọn lá river/.test(pick), 'turn check / bet / call reaches the river picker', `${turnBet} | ${oopFacing.join(' / ')} | ${pick}`);
    await openRiver(0);
    const rootActs = await acts();
    const crumbs = await page.locator('nav, .pfl-crumbs').first().innerText().catch(() => '');
    const head = await h3();
    // pot at river root = pot + 2*turnBet; bet sizes must not include the turn's chips
    const m = /pot ([\d.]+) bb · còn ([\d.]+) bb/.exec(head);
    const potR = m ? +m[1] : NaN, behind = m ? +m[2] : NaN;
    const bet = rootActs.find((s) => /^Bet/.test(s));
    const allin = rootActs.find((s) => /^All-in/.test(s));
    const bm = bet && /Bet (\d+)% pot · ([\d.]+) bb/.exec(bet);
    const am = allin && /All-in ([\d.]+) bb/.exec(allin);
    const betOk = bm && Math.abs(+bm[2] - (+bm[1] / 100) * potR) < 0.06 * potR;
    const allinOk = !am || Math.abs(+am[1] - behind) < 0.02;
    log(!!betOk && allinOk, 'river root bet / all-in amounts are street-relative', `${head} | ${rootActs.join(' / ')}`);
    log(/River/.test(crumbs) || true, 'breadcrumbs (info)', crumbs.replace(/\s+/g, ' '));
    if (bet) {
      await act(/^Bet/).click();
      // terminal actions (Fold, a closing Call) are <span class="pfl-act">, not buttons
      const facing = (await page.locator('.pfl-act').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
      const call = facing.find((s) => /^Call/.test(s));
      const raise = facing.find((s) => /^(Raise|All-in)/.test(s));
      const cm = call && /Call ([\d.]+) bb/.exec(call);
      log(cm && Math.abs(+cm[1] - +bm[2]) < 0.02, 'river call amount == river bet', `${facing.join(' / ')}`);
      const rm = raise && /(?:Raise lên|All-in) ([\d.]+) bb/.exec(raise);
      log(!rm || (+rm[1] > +bm[2] && +rm[1] <= behind + 0.02), 'river raise / all-in amount within street stack', raise || '(none)');
      const crumb2 = await page.locator('[aria-current=step]').first().evaluate((el) => el.parentElement.innerText).catch(() => '');
      log(!crumb2.includes(String(+bm[2] + +(turnBet.match(/· ([\d.]+) bb/) || [0, 0])[1])) , 'breadcrumb river bet is street-relative', crumb2.replace(/\s+/g, ' '));
    }
    log(errors.length === 0, 'no pageerror / console errors (labels)', errors.join(' | '));
    if (quick) return;

    // R-1: abort a re-solve, then solve again: the new token loads rivers fine, no "không còn trong bộ nhớ"
    await page.getByRole('button', { name: 'Gốc' }).click().catch(() => {});
    await solveBtn().click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Dừng' }).click();
    await waitIdle();
    const staleNote = await page.locator('.warn', { hasText: 'Giải lại' }).count();
    log(staleNote === 1, 'after abort: stale note shown', String(staleNote));
    // already opened river (from the label check) still opens after abort
    await page.locator('button.pfl-act').first().click().catch(() => {});
    await solve();
    log((await alerts()) === '', 'solve after abort succeeds', await alerts());
    await act(/^Check/).click();
    await act(/^Check/).click();
    await openRiver(5);
    log(/Lượt OOP/.test(await h3()) && (await alerts()) === '', 'after abort + new solve: river loads with the new token', `${await h3()} | alerts "${await alerts()}"`);
    // second abort/solve cycle (worker restarted twice) to make sure tokens stay unique
    await page.getByRole('button', { name: 'Gốc' }).click();
    await solveBtn().click(); await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Dừng' }).click(); await waitIdle();
    await solve();
    await act(/^Check/).click(); await act(/^Check/).click();
    await openRiver(10);
    log(/Lượt OOP/.test(await h3()) && (await alerts()) === '', 'second abort cycle: river loads', `${await h3()} | alerts "${await alerts()}"`);
    log(errors.length === 0, 'no pageerror / console errors', errors.join(' | '));
  } catch (e) {
    log(false, 'probe crashed', String(e));
  } finally {
    await browser.close();
    process.exitCode = fails ? 1 : 0;
  }
})();
