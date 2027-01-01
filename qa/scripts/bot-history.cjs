// Hands against a bot end up in the training plan (T-11e), and the last one can be played again with the same cards. node qa/scripts/bot-history.cjs [url] [out dir]
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:4173/', out = process.argv[3] || '/tmp';
let bad = 0; const ok = (name, x, more = '') => { if (!x) bad++; console.log(`${x ? 'ok  ' : 'FAIL'} ${name} ${more}`); };
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.addInitScript(() => { if (!localStorage.getItem('gto.playBot')) localStorage.setItem('gto.playBot', JSON.stringify({ spot: 'btn40', seat: 'bb', bot: 'station' })); });
  await p.goto(url);
  const open = async (section, view) => { await p.getByRole('button', { name: section, exact: true }).first().click(); if (view) await p.getByRole('button', { name: view, exact: true }).first().click(); };
  const play = async () => { // to the end of the hand: calls and checks, a bet now and then
    for (let i = 0; i < 40; i++) {
      await p.waitForFunction(() => document.querySelector('.pb-review') || [...document.querySelectorAll('.pb-do .dr-actions button')].some((x) => !x.disabled), null, { timeout: 90000 });
      if (await p.locator('.pb-review').count()) return;
      const box = await p.locator('.pb-do').first().boundingBox();
      if (box && box.y + box.height > 800) console.log('note: buttons end at', Math.round(box.y + box.height), 'of 800'), await p.screenshot({ path: `${out}/bh-low.png` });
      const btns = p.locator('.pb-do .dr-actions button:not([disabled])'), names = await btns.allTextContents();
      let k = names.findIndex((x) => /Call|Check/.test(x)); if (k < 0) k = names.length - 1;
      await btns.nth(k).click(); await p.waitForTimeout(250);
    }
  };
  const cards = () => p.evaluate(() => [...document.querySelectorAll('.pb-table .ov-shown, .pb-table .hand .card')].map((x) => (x.getAttribute('aria-label') ?? x.textContent)).join('|'));
  await open('Chơi'); await p.screenshot({ path: `${out}/bh-0.png` });
  const deal = p.getByRole('button', { name: 'Chia bài' }); await deal.click(); await play();
  for (let i = 0; i < 2; i++) { await p.getByRole('button', { name: /Ván tiếp/ }).click(); await p.waitForFunction(() => !document.querySelector('.pb-review')); await play(); }
  await p.screenshot({ path: `${out}/bh-1.png`, fullPage: true });
  ok('the lookup, or what to set for it', await p.getByRole('button', { name: 'Xem cả range trong Tra cứu' }).count() > 0 || await p.getByText('Đổi Thiết lập giải cho giống').count() > 0);
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon') || '[]'));
  const before = await stored(); ok('kept in the browser', before.length > 0, `${before.length} decisions`);
  const was = await cards();
  await p.getByRole('button', { name: 'Chơi lại ván này' }).click(); await p.waitForFunction(() => !document.querySelector('.pb-review')); await play();
  ok('same cards again', (await cards()) === was, was); ok('not counted twice', (await stored()).length === before.length);
  await p.screenshot({ path: `${out}/bh-2.png`, fullPage: true });
  await open('Hôm nay'); await p.getByText('Ván đấu với bot').waitFor(); await p.screenshot({ path: `${out}/bh-3.png`, fullPage: true });
  ok('shown in the plan', /quyết định được chấm trong 3 ván/.test(await p.locator('body').innerText()));
  ok('no errors', !errs.length, errs.join(' | '));
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
