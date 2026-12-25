// Browser check of the postflop solver prototype page (/?lab=postflop): the WASM loads in the worker, the default turn
// spot solves, the tree can be walked through a river card (strategies loaded from the worker), and the river sample
// spot still solves. Usage: node qa/scripts/postflop-smoke.cjs http://localhost:4173/
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
  const summary = page.locator('p', { hasText: 'exploitability' });
  /** Solves the form as it is and returns [exploitability % pot, summary text]. */
  async function solve() {
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.locator('[role=status]', { hasText: 'Đã giải xong' }).waitFor({ timeout: 90000 });
    const text = await summary.innerText();
    return [Number(/([\d.]+)% pot/.exec(text)?.[1]), text];
  }
  try {
    await page.goto(new URL('?lab=postflop', base).href);
    const [expl, text] = await solve();
    if (!(expl >= 0 && expl <= 0.3)) fail(`turn exploitability ${expl} (${text})`);
    // the turn sample's OOP root mixes (QA P4-1 P-2): more than one action above 0%
    const rootPcts = await page.locator('.pfl-act b').allInnerTexts();
    if (rootPcts.filter((p) => p !== '0%').length < 2) fail(`OOP root is not mixed: ${rootPcts.join(' ')}`);
    if ((await page.locator('.pfl-grid .cell').count()) !== 169) fail('grid is not 13x13');
    if ((await page.locator('.pfl-board .card').count()) !== 4) fail('turn board shows 4 cards');
    // the selected hand's EV of every action comes from the worker (P4-3)
    await page.locator('.pfl-grid .cell:not(.pfl-out)').first().click();
    await page.locator('.pfl-combos button').nth(1).click(); // one combo: compared with its best action
    await page.locator('.pfl-evs td', { hasText: 'tốt nhất' }).first().waitFor({ timeout: 10000 });
    if ((await page.locator('.pfl-evs tbody tr').count()) !== rootPcts.length) fail('one EV row per action');
    await page.locator('button.pfl-act').first().click(); // OOP check -> IP node
    if (!/Lượt IP/.test(await page.locator('h3').innerText())) fail('IP node after OOP check');
    await page.locator('button.pfl-act').first().click(); // IP checks behind -> river card picker
    if (!/Chọn lá river/.test(await page.locator('h3').innerText())) fail('river picker after check-check');
    const rivers = page.locator('.pfl-rivers button');
    if ((await rivers.count()) !== 48) fail(`48 river cards, got ${await rivers.count()}`);
    await rivers.first().click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 });
    if ((await page.locator('.pfl-board .card').count()) !== 5) fail('river board shows 5 cards');
    if ((await page.locator('.pfl-grid .cell:not(.pfl-out)').count()) === 0) fail('no hand reaches the river node');
    // QA P4-1: the current crumb is plain text, "Đổi lá river" goes back to the (rank x suit) picker, focus follows
    if ((await page.locator('.pfl-path [aria-current=step]').count()) !== 1) fail('current crumb marked aria-current');
    await page.getByRole('button', { name: 'Đổi lá river' }).click();
    if (!/Chọn lá river/.test(await page.locator('h3').innerText())) fail('Đổi lá river reopens the picker');
    if ((await page.locator('.pfl-rivers .pfl-river').count()) !== 52) fail('picker keeps 52 slots (board cards blank)');
    if (!(await page.evaluate(() => document.activeElement?.tagName === 'H3'))) fail('focus on the node heading after navigation');
    // river sample spot
    await page.getByRole('button', { name: 'Mẫu river' }).click();
    const [rexpl, rtext] = await solve();
    if (!(rexpl >= 0 && rexpl <= 0.1)) fail(`river exploitability ${rexpl} (${rtext})`);
    if ((await page.locator('.pfl-board .card').count()) !== 5) fail('river board');
    // flop spot (P4-2): the sample with narrow ranges, on a two-tone flop, walked down to a river
    await page.getByRole('button', { name: 'Mẫu flop' }).click();
    await page.getByRole('textbox', { name: /^Board/ }).fill('Ks 8s 5d');
    await page.getByRole('textbox', { name: /^Range OOP/ }).fill('88, KTs, QJs, JTs, 98s, 76s, KJo, A5s');
    await page.getByRole('textbox', { name: /^Range IP/ }).fill('AA, AKs, AQs, KQs, QQ, T9s, 65s');
    const [fexpl, ftext] = await solve();
    if (!(fexpl >= 0 && fexpl <= 0.5)) fail(`flop exploitability ${fexpl} (${ftext})`);
    if ((await page.locator('.pfl-board .card').count()) !== 3) fail('flop board');
    await page.locator('button.pfl-act').first().click(); // OOP check
    await page.locator('button.pfl-act').first().click(); // IP check -> turn picker
    if (!/Chọn lá turn/.test(await page.locator('h3').innerText())) fail('turn picker after check-check on the flop');
    if ((await page.locator('.pfl-rivers button').count()) !== 49) fail('49 turn cards');
    // clubs and hearts are symmetric here: 2h shares 2c's strategies and is shown in its own suit (P4-3)
    await page.getByRole('button', { name: 'Turn 2♥ (giống 2♣)' }).click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 });
    await page.locator('button.pfl-act').first().click();
    await page.locator('button.pfl-act').first().click();
    if (!/Chọn lá river/.test(await page.locator('h3').innerText())) fail('river picker on the flop tree');
    if (!/2\s*♥/.test(await page.locator('.pfl-board').innerText())) fail('the turn card tapped is the one shown');
    await page.locator('.pfl-rivers button').first().click();
    await page.locator('h3', { hasText: 'Lượt OOP' }).waitFor({ timeout: 10000 });
    if ((await page.locator('.pfl-board .card').count()) !== 5) fail('flop tree: 5 cards on the river');
    await page.getByRole('button', { name: 'Đổi lá turn' }).click();
    if (!/Chọn lá turn/.test(await page.locator('h3').innerText())) fail('Đổi lá turn reopens the turn picker');
    // ranges from the preflop solution fill the form (P4-3)
    await page.getByRole('button', { name: 'Điền' }).click();
    await page.locator('[role=status]', { hasText: 'Đã điền: OOP là BB, IP là BTN' }).waitFor({ timeout: 30000 });
    if ((await page.getByRole('textbox', { name: /^Pot/ }).inputValue()) !== '5.9') fail('pot of BTN vs BB');
    if (!/AKs/.test(await page.getByRole('textbox', { name: /^Range IP/ }).inputValue())) fail('BTN range from preflop');
    if (errors.length) fail(`console errors: ${errors.join(' | ')}`);
    if (!process.exitCode) console.log('postflop smoke OK:', text, '|', rtext, '|', ftext);
  } catch (e) {
    fail(String(e));
  } finally {
    await browser.close();
  }
})();
