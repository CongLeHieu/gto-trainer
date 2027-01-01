// Final check of realism-6 (V-1 / R-2): the stored question is changed before a reload; the app must ask again and not play the old answer.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), page = await (await b.newContext({ viewport: { width: 1280, height: 850 } })).newPage(); await page.goto('http://localhost:4173');
  const into = async () => { for (const t of ['Chơi', 'Chơi cả giải']) { if (await page.locator('.rt-table').count()) return; const x = page.getByRole('button', { name: t, exact: true }).or(page.getByText(t, { exact: true })).first(); if (await x.count()) { await x.click(); await page.waitForTimeout(500); } } };
  await into(); await page.locator('.tr-run-config select').first().selectOption('mid'); await page.locator('.tr-run-config select').nth(1).selectOption('40'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  const wait = () => page.waitForFunction(() => document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled), null, { timeout: 90000 });
  const times = []; let done = 0;
  for (let i = 0; i < 40 && done < 2; i++) {
    const t = Date.now(); await wait(); times.push(((Date.now() - t) / 1000).toFixed(1)); const nx = page.getByRole('button', { name: /^Ván tiếp/ }); if (await nx.count()) { await nx.click(); await page.waitForTimeout(150); continue; }
    const log = async () => (await page.locator('.rt-log').innerText()).replace(/\s+/g, ' '), kept = JSON.parse(await page.evaluate(() => localStorage.getItem('gto.tourneyRunHand')) ?? 'null');
    if (/Flop/.test(await log()) && kept?.choices.length) {
      const before = await log(); await page.evaluate(() => { const k = JSON.parse(localStorage.getItem('gto.tourneyRunHand')); k.choices[k.choices.length - 1].q += 'x'; localStorage.setItem('gto.tourneyRunHand', JSON.stringify(k)); });
      await page.reload(); await page.waitForTimeout(700); await into(); await wait(); console.log('before:', before, '\nafter :', await log(), '| asked:', await page.locator('.dr-prompt').first().innerText()); done++;
    }
    const o = await page.locator('.dr-actions button').allTextContents(), i2 = Math.max(0, o.findIndex((x) => /^(Check|Call|Limp)/.test(x))); await page.locator('.dr-actions button').nth(i2).click(); await page.waitForTimeout(150);
  }
  console.log('waits', times.join(' ')); await b.close();
})();
