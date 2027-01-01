// Plays hands of the run on the real screen, prints what a player reads, reloads now and then and compares. Own browser.
// node qa/scripts/realism6-final.cjs <desk|phone> <start> <avgBb> <hands> <seed> [reload] [auto] [fold]
const { chromium, devices } = require('playwright');
const [dev, start, avg, hands, seed, ...flags] = process.argv.slice(2), has = (x) => flags.includes(x);
let z = +seed; const rnd = () => { z = (z * 1103515245 + 12345) % 2147483648; return z / 2147483648; };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(dev === 'phone' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1280, height: 850 } });
  const page = await ctx.newPage(), errors = [], until = Date.now() + 480000;
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const into = async () => { for (const t of ['Chơi', 'Chơi cả giải']) { if (await page.locator('.rt-table, .tr-finish').count()) return; const x = page.getByRole('button', { name: t, exact: true }).or(page.getByRole('link', { name: t, exact: true })).or(page.getByText(t, { exact: true })).first(); if (await x.count()) { await x.click(); await page.waitForTimeout(500); } } };
  await page.goto('http://localhost:4173'); await into();
  await page.locator('.tr-run-config select').first().selectOption(start); await page.locator('.tr-run-config select').nth(1).selectOption(avg);
  if (has('auto')) await page.locator('.tr-run-config input[type=checkbox]').last().check();
  await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  const txt = async (s) => (await page.locator(s).allInnerTexts()).join(' ').replace(/\s*\n+\s*/g, ' ; ');
  const settle = () => page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled) || document.querySelector('[role=alert]'), null, { timeout: 120000 });
  const state = async () => ({ cards: await page.locator('.rt-hand').getAttribute('aria-label').catch(() => ''), prompt: await txt('.dr-prompt'), log: await txt('.rt-log'), opts: (await page.locator('.dr-actions button').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim()) });
  let shot = 0, fresh = true, lastPrompt = '';
  for (let h = 0; h < +hands && Date.now() < until;) {
    const t0 = Date.now();
    try { await settle(); } catch { console.log('HANG', JSON.stringify(await state())); await page.screenshot({ path: `/tmp/f/hang-${seed}.png` }); break; }
    const w = ((Date.now() - t0) / 1000).toFixed(1);
    if (await page.locator('[role=alert]').count()) { console.log('ALERT', await txt('[role=alert]')); break; }
    if (await page.locator('.tr-finish').count()) { console.log('FINISH', await txt('.tr-finish')); break; }
    const nx = page.getByRole('button', { name: /^Ván tiếp/ });
    if (await nx.count()) { console.log(`(${w}s) END ${await txt('.tr-result')} | pot ${await txt('.pb-pot')} | ${await txt('.rt-review')}`); await page.screenshot({ path: `/tmp/f/s-${seed}-${shot++}.png` }); h++; fresh = true; await nx.click(); await page.waitForTimeout(150); continue; }
    const s = await state();
    if (fresh) { console.log(`\n# ${s.cards} | ${await txt('.dr-table')}`); fresh = false; }
    console.log(`(${w}s) ${s.prompt} [${s.opts.join(' | ')}] log: ${s.log} NOTE: ${await txt('.pb-note')}`);
    if (shot < 12 && /Flop|Turn/.test(s.prompt)) await page.screenshot({ path: `/tmp/f/s-${seed}-${shot++}.png` });
    if (has('reload') && s.log && rnd() < 0.4 && lastPrompt !== s.prompt) { lastPrompt = s.prompt; await page.reload(); await page.waitForTimeout(700); await into(); await settle(); const t = await state(); console.log('   RELOAD', JSON.stringify(t) === JSON.stringify(s) ? 'same' : `DIFFERENT ${JSON.stringify(t)}`); continue; }
    const r = rnd(), pas = s.opts.findIndex((x) => /^(Check|Call|Limp)/.test(x)), up = s.opts.findIndex((x) => /^(Raise|Bet)/.test(x));
    const q = page.locator('.pb-quick button'), k = await q.count();
    if (!has('fold') && k && r < 0.15) { const i = Math.floor(rnd() * k); console.log('   -> own size', await q.nth(i).innerText(), await txt('.pb-own')); await q.nth(i).click(); await page.waitForTimeout(100); if (await page.locator('.pb-own button:not(.pb-quick button)').count()) await page.locator('.pb-own button:not(.pb-quick button)').last().click().catch(() => {}); }
    else { const i = has('fold') ? 0 : r < 0.45 && up >= 0 ? up : Math.max(0, pas); console.log('   ->', s.opts[i]); await page.locator('.dr-actions button').nth(i).click(); }
    if (has('reload') && rnd() < 0.25) { await page.waitForTimeout(600); const c = (await state()).cards; await page.reload(); await page.waitForTimeout(700); await into(); await settle(); console.log('   RELOAD while waiting, same cards:', c === (await state()).cards); }
    await page.waitForTimeout(150);
  }
  console.log('errors', errors); await b.close();
})();
