// Realism 4 checker: header during a hand after changing the opponent; the "Chơi trọn ván với bot" counter; a BB call behind an all-in SB.
const { chromium } = require('playwright'); const fs = require('fs'); const OUT = 'qa/reports/realism-4/realism-checker/';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  const nav = (n) => p.locator('nav button:visible, header button:visible', { hasText: new RegExp('^' + n + '$') }).first().click();
  const sum = async (t) => console.log(t, '|', await p.locator('.pb-setup summary').innerText(), '|', await p.locator('.pb-setup p.muted').last().innerText().catch(() => ''));
  const main = async () => (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' ');
  const open = async () => { if (!(await p.locator('.pb-setup').getAttribute('open').then((x) => x !== null))) await p.locator('.pb-setup summary').click(); };
  const waitTurn = async () => { for (let i = 0; i < 60; i++) { await p.waitForTimeout(300); const t = await p.locator('main button:visible:enabled').allInnerTexts(); const x = t.filter((s) => /^(Fold|Check|Call|Bet|Raise|3-bet|Ván tiếp|All-in)/.test(s)); if (x.length) return x; } return []; };
  const finish = async (passive = true) => { for (let i = 0; i < 25; i++) { const x = await waitTurn(); if (x.some((s) => s.startsWith('Ván tiếp')) || !x.length) return; const c = x.find((s) => /^Check/.test(s)) ?? (passive ? x.find((s) => /^Call/.test(s)) : null) ?? x.find((s) => /^Fold/.test(s)); await p.locator('main button:visible:enabled', { hasText: c }).first().click(); } };
  const count = async (t) => { await nav('Hôm nay'); const li = p.locator('li', { hasText: 'bot, từ preflop' }); console.log(t, '|', (await li.innerText()).replace(/\n/g, ' '), '|', await p.evaluate(() => localStorage.getItem('gto.playToday'))); };
  await p.goto('http://localhost:4177'); await count('fresh');
  await p.locator('li', { hasText: 'bot, từ preflop' }).locator('button').click(); console.log('after button:', (await main()).slice(0, 60));
  await p.getByLabel('Đối thủ').first().selectOption({ label: 'Hay bluff' }); await p.getByLabel('Bạn ngồi').first().selectOption({ label: 'BB (bot open)' });
  await p.locator('button', { hasText: /^Chia bài/ }).click(); let x = await waitTurn(); await open(); await sum('Hay bluff in play');
  await p.getByLabel('Đối thủ').first().selectOption({ label: 'Đối thủ ẩn danh (đoán kiểu)' }); await sum('-> chose unnamed'); console.log('buttons', x.join('/'));
  await count('mid-hand (must stay 0)'); await nav('Chơi'); await finish(); await sum('hand over'); await count('one hand done'); await nav('Chơi');
  await p.locator('button', { hasText: /^Ván tiếp|^Chia bài/ }).first().click(); await p.waitForTimeout(800); x = await waitTurn(); await sum('unnamed in play');
  await open(); await p.getByLabel('Đối thủ').first().selectOption({ label: 'Call quá rộng' }); await p.waitForTimeout(300); await sum('-> chose Call quá rộng');
  let t = await main(); console.log('LEAK CHECK (in play):', ['Hay bluff', 'float', '3-bet nhẹ', 'Fold quá nhiều', 'Bot GTO'].filter((s) => t.replace(/Đối thủ Đối thủ ẩn danh.*?(Bàn đấu)/, '').includes(s)), t.slice(0, 700)); await p.screenshot({ path: OUT + 'header-unnamed.png' });
  await finish(); await p.waitForTimeout(500); await sum('unnamed hand over, named chosen'); t = await main(); console.log('AFTER:', t.slice(0, 200), '...', t.slice(t.indexOf('thắng') - 10, t.indexOf('thắng') + 700)); await p.screenshot({ path: OUT + 'header-over.png', fullPage: true });
  await p.reload(); await count('after reload'); await p.screenshot({ path: OUT + 'today-desktop.png' });
  // mini tournament hands count too?
  await nav('Chơi'); await p.getByRole('button', { name: 'Giải tay đôi', exact: true }).click(); await p.locator('main button:visible', { hasText: /^(Bắt đầu|Vào giải)/ }).first().click().catch(() => console.log('mini start?')); await finish(); await count('after a mini hand');
  for (const n of [4, 5]) { await p.evaluate((n) => { const x = JSON.parse(localStorage.getItem('gto.playToday')); localStorage.setItem('gto.playToday', JSON.stringify({ ...x, n })); }, n); await p.reload(); await count('set ' + n); }
  await p.evaluate(() => { const x = JSON.parse(localStorage.getItem('gto.playToday')); localStorage.setItem('gto.playToday', JSON.stringify({ day: x.day - 1, n: 5 })); }); await p.reload(); await count('yesterday 5');
  const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); await ph.goto('http://localhost:4177'); const li = ph.locator('li', { hasText: 'bot, từ preflop' }); await li.scrollIntoViewIfNeeded(); await ph.waitForTimeout(400);
  console.log('phone', (await li.innerText()).replace(/\n/g, ' '), JSON.stringify(await li.boundingBox()), 'overflow', await ph.evaluate(() => document.documentElement.scrollWidth)); await ph.screenshot({ path: OUT + 'today-phone.png' }); await li.locator('button').tap(); await ph.waitForTimeout(500); console.log('phone goes to', (await ph.locator('main').innerText()).slice(0, 30));
  // BB behind an all-in SB
  const q = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); q.setDefaultTimeout(60000); const k = JSON.parse(fs.readFileSync('/tmp/rc4/bb50.json')); await q.addInitScript((r) => { if (!localStorage.getItem('gto.tourneyRun')) localStorage.setItem('gto.tourneyRun', r); }, JSON.stringify(k.state));
  await q.goto('http://localhost:4177'); await q.locator('nav button', { hasText: /^Chơi$/ }).first().click(); await q.getByRole('button', { name: 'Chơi cả giải', exact: true }).click(); const f = q.locator('.dr-spot button', { hasText: /^Fold/ }); const c = q.locator('main button', { hasText: /Tiếp tục|Chơi tiếp/ }).first(); await f.or(c).first().waitFor(); if (!(await f.count())) await c.click(); await f.click(); await q.locator('.tr-result').waitFor(); console.log('BB50:', await q.locator('.tr-result').innerText()); await q.screenshot({ path: OUT + 'bb-calls-junk.png' });
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 700)); process.exit(1); });
