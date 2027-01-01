// plays through the open page: argv = list of choices by regex priority; prints every prompt
const { chromium } = require('playwright');
(async () => {
  const [hands = '6', mode = 'call'] = process.argv.slice(2), b = await chromium.connectOverCDP('http://127.0.0.1:9342'), page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.setViewportSize({ width: 1280, height: 900 }); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const until = Date.now() + 540000; let shot = 0;
  for (let h = 0; h < +hands && Date.now() < until;) {
    const t0 = Date.now();
    await page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled) || document.querySelector('[role=alert]'), null, { timeout: 120000 });
    const w = ((Date.now() - t0) / 1000).toFixed(1);
    if (await page.locator('[role=alert]').count()) { console.log('ALERT', await page.locator('[role=alert]').allTextContents()); break; }
    if (await page.locator('.tr-finish').count()) { console.log('FINISH', await page.locator('.tr-finish').innerText()); break; }
    const nx = page.getByRole('button', { name: /^Ván tiếp/ });
    if (await nx.count()) {
      const rv = await page.locator('.rt-review').count() ? (await page.locator('.rt-review').innerText()).replace(/\n+/g, ' / ') : '';
      console.log(`(${w}s) END ${await page.locator('.tr-result').first().textContent()}\n    ${rv}`); h++; await nx.click(); await page.waitForTimeout(150); continue;
    }
    const o = (await page.locator('.dr-actions button').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim()), log = await page.locator('.rt-log').count() ? (await page.locator('.rt-log').innerText()).replace(/\n/g, ' ; ') : '', notes = (await page.locator('.pb-note').allTextContents()).join(' ');
    console.log(`(${w}s) ${(await page.locator('.dr-prompt').first().textContent()).trim()} [${o.join(' | ')}] log: ${log} NOTE: ${notes || '-'}`);
    const own = page.locator('#pb-own'), pre = log === '' || !/Flop/.test(log);
    let i = o.findIndex((x) => /^(Check|Call|Limp)/.test(x)); if (i < 0) i = 0;
    if (mode === 'own' && await own.count() && Math.random() < 0.5) { const q = page.locator('.pb-quick button'), k = await q.count(); if (k) { await q.nth(Math.floor(Math.random() * k)).click(); await page.locator('.pb-own button').first().click(); console.log('   -> own size'); await page.waitForTimeout(150); continue; } }
    if (mode === 'raise') { const u = o.findIndex((x) => /^(Raise|Bet)/.test(x)); if (u >= 0 && (pre ? true : Math.random() < 0.5)) i = u; }
    console.log('   ->', o[i]); await page.locator('.dr-actions button').nth(i).click(); await page.waitForTimeout(150);
  }
  console.log('errors', errs); process.exit(0);
})();
