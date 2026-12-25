// P4-2 tester probe of the lab's flop UI. Usage: node qa/scripts/p4-2-tester-probe.cjs http://localhost:4173/
const { chromium } = require('playwright');
(async () => {
  const base = process.argv[2] || 'http://localhost:4173/';
  const b = await chromium.launch();
  const errors = [];
  const N0 = '88, KTs, QJs, A5s', N1 = 'AA, AQs, KQs, T9s';
  const box = (p, re) => p.getByRole('textbox', { name: re });
  const F = { board: /^Board/, pot: /^Pot/, stack: /^Stack/, oop: /^Range OOP/, ip: /^Range IP/, lo: /: bet OOP$/, li: /: bet IP$/, lr: /: raise tối đa$/, bo: /^Size bet OOP/, bi: /^Size bet IP/, r: /^Size raise/, mr: /^Số lần raise/ };
  async function open(over = {}) {
    const p = await b.newPage();
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(new URL('?lab=postflop', base).href);
    await p.getByRole('button', { name: 'Mẫu flop' }).click();
    await set(p, { board: 'Ks 8s 5d', oop: N0, ip: N1, ...over });
    return p;
  }
  async function set(p, o) { for (const [k, v] of Object.entries(o)) await box(p, F[k]).fill(v); }
  const go = (p) => p.getByRole('button', { name: 'Giải', exact: true }).click();
  const idle = (p) => p.waitForFunction(() => ![...document.querySelectorAll('button')].some((x) => x.textContent === 'Dừng'), null, { timeout: 200000 });
  const summary = async (p) => (await p.locator('p', { hasText: 'exploitability' }).count()) ? (await p.locator('p', { hasText: 'exploitability' }).innerText()) : '(none)';
  const err = async (p) => (await p.locator('[role=alert]').allInnerTexts()).join(' | ');
  const h3 = (p) => p.locator('h3').first().innerText();
  const acts = async (p) => (await p.locator('.pfl-act').allInnerTexts()).join(' / ');
  const act = (p, re) => p.locator('button.pfl-act', { hasText: re }).click();
  const log = (...a) => console.log(...a);
  const step = async (name, f) => { try { log('==', name); await f(); } catch (e) { log('EXC', name, String(e).slice(0, 300)); } };
  const solveOnce = async (over, name) => step(name, async () => { const p = await open(over); await go(p); await idle(p); log(await err(p), '|', await summary(p), '|', await acts(p)); await p.close(); });

  await solveOnce({ board: '8s 8h 3d' }, 'paired');
  await solveOnce({ board: 'Ks 8s 5s' }, 'monotone');
  await solveOnce({ board: '7s 7h 7d' }, 'trips');
  await solveOnce({ stack: '0' }, 'stack 0');
  await solveOnce({ stack: '' }, 'stack blank');
  await solveOnce({ stack: '0.01' }, 'stack 0.01');
  await solveOnce({ lo: '', li: '', lr: '' }, 'later blank');
  await solveOnce({ lo: 'abc' }, 'later invalid bets');
  await solveOnce({ lr: '9' }, 'later raise 9');
  await solveOnce({ lr: '-0.4' }, 'later raise -0.4');
  await solveOnce({ bo: '', bi: '' }, 'first sizes blank');
  await solveOnce({ mr: '4', lr: '4', stack: '200', bi: '33,50,75,100', lo: '33,50,75,100', li: '33,50,75,100' }, 'oversized');
  await solveOnce({ oop: 'KK', ip: 'KK', board: 'Ks Kh 5d' }, 'never coexist');

  await step('hidden later field invalid on a 5-card board', async () => {
    const p = await open({ lo: 'abc' });
    await set(p, { board: 'Ks 8s 5d 7c 2h' });
    log('later visible:', await box(p, F.lo).count());
    await go(p); await idle(p); log('err:', await err(p), await summary(p)); await p.close();
  });
  await step('board without spaces', async () => {
    const p = await open();
    for (const bd of ['Ks8s5d', 'Ks8s5d7c', 'Ks8s5d7c2h']) { await set(p, { board: bd }); log(bd, (await p.locator('label.field').allInnerTexts()).slice(-3).join(' ; ')); }
    await go(p); await idle(p); log(await err(p), await summary(p)); await p.close();
  });
  await step('donk off, check-raise, equivalent turn + river', async () => {
    const p = await open(); await go(p); await idle(p);
    log('root', await acts(p));
    await act(p, /Check/); log('ip', await acts(p));
    await act(p, /Bet/); log('facing', await acts(p));
    await act(p, /Raise/); await act(p, /Call/);
    log(await h3(p));
    await p.getByRole('button', { name: /^Turn 2♥/ }).click();
    await p.locator('h3', { hasText: 'Lượt' }).waitFor({ timeout: 10000 });
    log('turn after x/r', await h3(p), await acts(p));
    log('board', await p.locator('.pfl-board').innerText().then((t) => t.replace(/\s+/g, ' ')));
    await act(p, /Check/); await act(p, /Check/);
    const names = await p.locator('.pfl-rivers button').evaluateAll((x) => x.map((e) => e.getAttribute('aria-label')));
    log('river cards', names.length, names.filter((n) => n.includes('giống')).length);
    const eq = p.locator('.pfl-rivers button.pfl-same').first();
    if (await eq.count()) await eq.click(); else await p.locator('.pfl-rivers button').first().click();
    await p.locator('h3', { hasText: 'Lượt' }).waitFor({ timeout: 10000 });
    log('path', (await p.locator('.pfl-path').innerText()).replace(/\s+/g, ' '));
    await p.getByRole('button', { name: 'Đổi lá turn' }).click();
    log('seen', await p.locator('.pfl-rivers .pfl-seen').evaluateAll((x) => x.map((e) => e.getAttribute('aria-label'))));
    // oversized solve keeps the old one loadable
    await set(p, { mr: '4', lr: '4', stack: '200', bi: '33,50,75,100', li: '33,50,75,100', lo: '33,50,75,100' });
    await go(p); await idle(p); log('refused:', await err(p));
    await p.getByRole('button', { name: /^Turn A♣/ }).click();
    await p.locator('h3', { hasText: 'Lượt' }).waitFor({ timeout: 10000 }); log('loads after refusal', await h3(p));
    await p.close();
  });
  await step('new solve while viewing; stop; unloaded cards', async () => {
    const p = await open(); await go(p); await idle(p);
    await act(p, /Check/); await act(p, /Check/);
    await p.getByRole('button', { name: /^Turn A♣/ }).click(); await p.locator('h3', { hasText: 'Lượt' }).waitFor();
    // a longer solve: wider ranges
    await set(p, { oop: '22+, A2s+, K9s+, QTs+, JTs, T9s, 98s, KTo+', ip: '22+, A2s+, K9s+, QTs+, ATo+' });
    await go(p); await p.waitForTimeout(1500);
    log('busy', await p.locator('[role=status]').allInnerTexts(), '|', await p.locator('.warn').allInnerTexts());
    log('viewing', await h3(p));
    await act(p, /Check/); log('walk while solving', await h3(p));
    await p.getByRole('button', { name: 'Đổi lá turn' }).click();
    log('while solving: disabled', await p.locator('.pfl-rivers button:disabled').count(), 'enabled', await p.locator('.pfl-rivers button:enabled').count());
    await p.getByRole('button', { name: 'Mẫu river' }).click(); // preset switched while solving
    await p.getByRole('button', { name: 'Dừng' }).click(); await idle(p);
    log('after stop', await p.locator('[role=status]').allInnerTexts(), 'err', await err(p), 'enabled', await p.locator('.pfl-rivers button:enabled').count());
    await p.getByRole('button', { name: /^Turn A♣/ }).click(); log('loaded card opens', await h3(p));
    await go(p); await idle(p); log('river preset after stop', await err(p), await summary(p), await h3(p), 'cards', await p.locator('.pfl-board .card').count());
    await p.getByRole('button', { name: 'Mẫu flop' }).click(); await set(p, { board: 'Ks 8s 5d', oop: N0, ip: N1 });
    await go(p); await idle(p); log('flop again', await err(p), await summary(p), 'cards', await p.locator('.pfl-board .card').count());
    await p.close();
  });
  await step('card click and Giải at once, then stop', async () => {
    const p = await open(); await go(p); await idle(p);
    await act(p, /Check/); await act(p, /Check/);
    await p.evaluate(() => { document.querySelectorAll('.pfl-rivers button')[3].click(); [...document.querySelectorAll('button')].find((x) => x.textContent === 'Giải').click(); });
    await idle(p); await p.waitForTimeout(300); log(await h3(p), 'err', await err(p), await acts(p));
    await act(p, /Check/); await act(p, /Check/);
    await p.evaluate(async () => { const q = (t) => [...document.querySelectorAll('button')].find((x) => x.textContent === t); document.querySelectorAll('.pfl-rivers button')[3].click(); q('Giải').click(); await new Promise((r) => { const t = setInterval(() => { if (q('Dừng')) { clearInterval(t); q('Dừng').click(); r(); } }, 0); }); });
    await idle(p); await p.waitForTimeout(500); log('stop with pending load:', await h3(p), 'err', await err(p), await p.locator('[role=status]').allInnerTexts());
    await p.close();
  });
  log('ERRORS', errors);
  await b.close();
})();
