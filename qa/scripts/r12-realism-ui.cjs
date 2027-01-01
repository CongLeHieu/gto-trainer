// Side pots on the real screen (B-135): node qa/scripts/r12-realism-ui.cjs <desk|phone> <deep|short|blind|mixed> <side pots> <seed> [reload stage: none|cycle] [event type start]
const { chromium, devices } = require('playwright');
const [mode = 'desk', setup = 'deep', want = '5', sd = '1', rel = 'none', start = 'mid'] = process.argv.slice(2), base = 'http://localhost:4173';
let rs = +sd * 99991; const R = () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(mode === 'phone' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto(base); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  const T = async (s) => (await page.locator(s).count()) ? (await page.locator(s).first().innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
  const get = () => page.evaluate(() => JSON.parse(localStorage.getItem('gto.tourneyRun')));
  const cnt = (r) => ({ no: r.no, dec: r.decisions.length, free: r.free, auto: r.auto });
  const chips = (r) => r.seats.reduce((a, x) => a + (x ? x.chips : 0), 0) + r.fieldChips;
  await open(); await page.locator('.tr-run-config select').first().selectOption(start); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1500);
  const seed = await page.evaluate(() => localStorage.getItem('gto.tourneyRun'));
  let sides = 0, hands = 0; const stages = ['ask1', 'ask2', 'runout', 'done', 'leave'];
  for (let k = 1; k <= 80 && sides < +want; k++) {
    await page.evaluate(([k, seed, setup]) => { const r = JSON.parse(seed); r.rng = (r.rng + k * 7919) >>> 0; r.finish = null; let i = 0; r.seats.forEach((x) => { if (!x) return; const o = (k * 31 + i++ * 17) % 10, was = x.chips; x.chips = (x.id === 0 ? { deep: 12, short: 3, blind: 0.8, mixed: 7 }[setup] : setup === 'mixed' ? [2, 5, 12, 9, 3, 12, 7.5, 12, 1.5, 11][o] : o < 3 ? 3 : 12) * r.bb; r.fieldChips += was - x.chips; }); localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, [k + +sd * 1000, seed, setup]);
    const before = await get(); await open();
    const ready = () => page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.rt-table') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')), null, { timeout: 60000 });
    await ready(); hands++;
    const pre = (await T('.dr-prompt')) + ' ## ' + (await page.locator('.dr-spot > .muted').allTextContents()).join(' ; ');
    const btn = page.locator('.tr-actions button', { hasText: /^(Call|Check|All-in )/ }); const opts = await page.locator('.tr-actions button').allInnerTexts();
    const at = await get();
    if (await btn.count()) { const over = page.locator('.tr-actions button', { hasText: /^All-in lại/ }); if ((await over.count()) && R() < 0.15) await over.click(); else await btn.first().click(); await page.waitForTimeout(150); }
    if (!(await page.locator('.rt-table').count())) continue;
    sides++; const stage = rel === 'cycle' ? stages[(sides - 1) % 5] : ''; console.log(`\n[${k}] ${stage}\n PRE`, pre, '|', opts.join(' / ')); let asks = 0, did = false, lastT = '', reopened = false;
    for (let s = 0; s < 600; s++) {
      if (await page.getByRole('button', { name: /^Ván tiếp/ }).count() || await page.locator('.tr-finish').count()) break;
      const o = await page.locator('.rt-table .dr-actions button').allInnerTexts(), txt = (await T('.pb-pot')) + ' ' + (await T('.rt-log')) + ' | ' + (await T('.rt-table .dr-prompt'));
      if (txt !== lastT && (!lastT || lastT === ' ') && /Preflop/.test(txt)) { const [, pot, pre] = txt.match(/Pot ([\d.]+)bb Preflop (.*?)(?= Flop |\|)/) ?? [], rest = txt.replace(/.* Flop /, ''); if (pot && !/Bet|All-in \d/.test(/ Flop /.test(txt) ? rest : '')) { const me = (await page.locator('.rt-table .dr-seat.dr-hero b').innerText()).split(' ')[0]; let sum = 2.5; for (const m of pre.matchAll(/(\S+) (Call|All-in) ([\d.]+)bb/g)) { const seat = m[1] === 'Bạn' ? me : m[1]; sum += +m[3] - (m[2] === 'All-in' ? { SB: 0.5, BB: 1 }[seat] ?? 0 : 0); } console.log('   POTSUM', Math.abs(sum - pot) < 0.26 ? 'OK' : `BAD ${sum} ${pot}`); } }
      if (txt !== lastT) { lastT = txt; console.log('  ', txt); }
      const reload = async () => { did = true; const l0 = txt; await open(); await page.locator('.rt-table, .tr-actions').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(700); console.log('   RELOAD ->', (await T('.pb-pot')) + ' ' + (await T('.rt-log')) + ' | ' + (await T('.rt-table .dr-prompt')), l0 === ((await T('.pb-pot')) + ' ' + (await T('.rt-log')) + ' | ' + (await T('.rt-table .dr-prompt'))) ? 'SAME' : 'DIFF'); };
      if (!did && stage === 'runout' && /đã all-in/.test(txt)) { await reload(); continue; }
      if (o.length) {
        asks++; if (!did && ((stage === 'ask1' && asks === 1) || (stage === 'ask2' && asks === 2))) { await reload(); asks--; continue; }
        if (!did && stage === 'leave') { did = true; await page.evaluate(() => history.back()); await page.waitForTimeout(600); await page.evaluate(() => history.forward()); await page.waitForTimeout(600); asks--; console.log('   LEAVE', await T('.pb-pot'), await T('.rt-table .dr-prompt')); continue; }
        if (asks === 1) { await page.screenshot({ path: `/tmp/r12-${mode}-${setup}-${sd}-${sides}.png` }); console.log('   seats', (await page.locator('.rt-table .dr-seat').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' ; '), '| note', await T('.pb-note'));
          const bb = await page.locator('.rt-table .dr-actions button').last().boundingBox(); const nav = mode === 'phone' ? await page.locator('nav').last().boundingBox() : null; if (bb && nav && bb.y + bb.height > nav.y) console.log('   HIDDEN under nav', bb, nav); }
        const i = Math.floor(R() * o.length * 1.0), pick = /^Fold/.test(o[i]) && R() < 0.5 ? 1 : i; console.log('   >', o.map((x) => x.replace(/\s+/g, ' ')).join(' | '), '=>', o[pick].replace(/\s+/g, ' ')); await page.locator('.rt-table .dr-actions button').nth(pick).click();
      }
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(150); const end = await get();
    console.log('  =>', await T('.tr-result'), await T('.tr-finish'), '\n   PRE-GRADE', await T('p:has-text("Trước flop:")'), '\n   REVIEW', (await page.locator('.rt-review li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' // ').slice(0, 500));
    const d = (x) => end[x] - at[x]; const n1 = end.decisions.length - at.decisions.length + d('free');
    console.log('   COUNT', JSON.stringify(cnt(at)), JSON.stringify(cnt(end)), 'asks', asks, 'pre', opts.length ? 1 : 0, n1 === asks + (opts.length ? 1 : 0) ? 'OK' : 'MISMATCH', 'chips', end.finish ? 'fin ' + JSON.stringify(end.finish) : Math.abs(chips(end) - chips(at)) < 1e-6 ? 'OK' : `BAD ${chips(end)} ${chips(at)}`);
    await page.screenshot({ path: `/tmp/r12-${mode}-${setup}-${sd}-${sides}-end.png`, fullPage: mode !== 'phone' });
    if (stage === 'done') { await open(); await ready(); const r = await get(); console.log('   RELOAD AFTER', JSON.stringify(cnt(r)), await T('.dr-prompt')); }
    else if (!end.finish) { await page.getByRole('button', { name: /^Ván tiếp/ }).click(); await ready().catch(() => console.log('NEXT STUCK')); await page.waitForTimeout(300); console.log('   NEXT', (await T('.tr-run-head')).slice(0, 110), '|', (await T('.dr-prompt')).slice(0, 120)); }
  }
  console.log('hands', hands, 'sides', sides, 'errors', errors); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
