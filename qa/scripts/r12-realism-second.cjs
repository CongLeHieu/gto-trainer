// Second look at B-135: over-shove stories with a side pot, river jams, the grade text without a side pot: node qa/scripts/r12-realism-second.cjs [phone] [jam|over]
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch(), page = await (await b.newContext(process.argv[2] === 'phone' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1280, height: 900 } })).newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto('http://localhost:4173'); await page.getByRole('button', { name: 'Chơi', exact: true }).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  const T = async (s) => (await page.locator(s).count()) ? (await page.locator(s).first().innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
  const wait = () => page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.rt-table') || document.querySelector('.tr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')), null, { timeout: 60000 });
  const end = () => page.waitForFunction(() => document.querySelector('.tr-finish') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')), null, { timeout: 60000 });
  await open(); await page.locator('.tr-run-config select').first().selectOption('mid'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1500);
  const seed = await page.evaluate(() => localStorage.getItem('gto.tourneyRun')); 
  const deal = async (k, hero, kind) => { await page.evaluate(([k, seed, hero, kind]) => { const r = JSON.parse(seed); r.rng = (r.rng + k * 104729) >>> 0; let i = 0; r.seats.forEach((x, q) => { if (!x) return; if (kind === 'final' && x.id !== 0 && i >= 3) { r.seats[q] = null; return; } if (x.id !== 0) i++; const was = x.chips; x.chips = x.id === 0 ? hero : kind === 'over' ? [3, 12, 12, 12][(i + k) % 4] : kind === 'final' ? [2, 12, 9][i - 1] : 12; r.fieldChips += was - x.chips; }); if (kind === 'final') { r.fieldCount = 0; r.fieldChips = 0; r.total = r.seats.reduce((a, x) => a + (x ? x.chips : 0), 0); r.button = r.seats.findIndex(Boolean); } localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, [k, seed, hero, kind]); await open(); await wait(); };
  const phone = process.argv[2] === 'phone', only = process.argv[3] ?? '', hero = only === 'jam' ? 12 : 9; let overs = 0, jams = 0, plain = 0, pf = 0;
  for (let k = only ? 400 : 200; k < (only ? 640 : 330) && (only === 'jam' ? jams < 3 || pf < 1 : overs < 3 || jams < 3 || plain < 3 || pf < 1); k++) {
    await deal(k, hero, 'over'); const call = page.locator('.tr-actions button', { hasText: /^Call/ }), over = page.locator('.tr-actions button', { hasText: /^All-in lại/ }), p = await T('.dr-prompt');
    if (!(await call.count())) continue;
    if (only && !/shove 3bb/.test(p)) continue; if (only === 'over' && (overs >= 3 || !/ call\b.*Bạn ở (?!BB)/.test(p))) { if (overs >= 3) break; continue; }
    const doOver = only !== 'jam' && overs < 3 && / call/.test(p) && (await over.count()), doFold = !doOver && only !== 'over' && (only === 'jam' ? jams >= 1 : plain >= 2) && pf < 1;
    if (doFold) { await page.locator('.tr-actions button', { hasText: /^Fold/ }).click(); await end(); pf++; console.log('FOLDED', p, '=>', await T('.dr-feedback:not(.tr-finish)')); continue; }
    await (doOver ? over : call).first().click(); await page.waitForTimeout(150);
    if (!(await page.locator('.rt-table').count())) { await end(); if (!doOver && plain < 3 && (await page.locator('.dr-feedback:not(.tr-finish)').count())) { plain++; console.log('PLAIN', k, p, '=>', await T('.tr-result'), '|', await T('.dr-feedback:not(.tr-finish)')); } continue; }
    if (doOver) { overs++; console.log('OVER', k, p, '\n  ', await T('.rt-log'), await T('.pb-pot')); await end(); console.log('  =>', await T('.tr-result'), '|', await T('p:has-text("Trước flop:")')); continue; }
    let jam = false; for (let s = 0; s < 300; s++) { if (await page.locator('.tr-finish').count() || await page.getByRole('button', { name: /^Ván tiếp/ }).count()) break; const q = page.locator('.rt-table .dr-actions button'), t = await q.allInnerTexts(); if (t.length) { const river = /River/.test(await T('.rt-table .dr-prompt')), i = river ? t.length - 1 : Math.max(0, t.findIndex((x) => /^(Check|Call)/.test(x))); jam ||= river && /^All-in/.test(t[i]); await q.nth(i).click(); } await page.waitForTimeout(100); }
    if (jam && jams < 3) { jams++; console.log('RIVER JAM', k, await T('.tr-result'), '\n   notes', (await page.locator('.rt-table .pb-do > p.muted').allInnerTexts()).join(' || ')); await page.screenshot({ path: `/tmp/r12b-${phone ? 'phone' : 'desk'}-jam${jams}.png` }); }
  }
  console.log({ overs, jams, plain, pf }, 'errors', errors); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
