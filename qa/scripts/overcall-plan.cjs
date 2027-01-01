// Answers of "Gặp shove và call" reach the history and the training plan, and the plan opens the exercise. node qa/scripts/overcall-plan.cjs [url] [out dir]
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:4173/', out = process.argv[3] || '/tmp';
let bad = 0; const ok = (name, x, more = '') => { if (!x) bad++; console.log(`${x ? 'ok  ' : 'FAIL'} ${name} ${more}`); };
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 800 } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(url);
  const open = async (section, view) => { await p.getByRole('button', { name: section, exact: true }).first().click(); if (view) await p.getByRole('button', { name: view, exact: true }).first().click(); };
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('gto.drillHistory:anon') || '[]'));
  const play = async (n) => { // graded answers given
    let graded = 0;
    for (let i = 0; i < n; i++) {
      await p.locator('.dr-actions button:not([disabled])').first().waitFor({ timeout: 90000 });
      await p.keyboard.press(i % 2 ? 'c' : 'f'); await p.locator('.tr-result').waitFor();
      graded += await p.locator('.dr-feedback').count() ? 1 : 0;
      if (i < n - 1) await p.getByRole('button', { name: /Câu tiếp/ }).click();
    }
    await p.waitForTimeout(1500); return graded;
  };
  await open('Luyện tập', 'Gặp shove và call'); await p.getByRole('button', { name: 'Bắt đầu luyện' }).click();
  const g = await play(4), rows = await stored();
  ok('saved in the history', rows.length > 0 && rows.every((r) => r.node === 'call' && r.spot.others.length), `${rows.length} rows, ${g} graded`);
  // the same answers three days ago, as mistakes
  await p.evaluate((xs) => localStorage.setItem('gto.drillHistory:anon', JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ ...xs[i % xs.length], session_id: `old${i}`, grade: 'mistake', ev_loss_bb: 0.8, created_at: new Date(Date.now() - 3 * 864e5 + i * 6e4).toISOString() })))), rows);
  await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('gto.dailyPlan')).forEach((k) => localStorage.removeItem(k)));
  await p.reload(); await open('Hôm nay'); await p.getByText('Luyện điểm yếu').first().waitFor();
  const text = await p.locator('body').innerText(); await p.screenshot({ path: `${out}/op-plan.png`, fullPage: true });
  ok('a leak of its own', /Gặp shove và call · ≤ 20bb/.test(text)); ok('no review card', !/Ôn \d+ tay/.test(text));
  await p.locator('li, .tp-step', { hasText: 'Luyện điểm yếu — Gặp shove và call' }).getByRole('button').first().click();
  await p.getByRole('heading', { name: 'Gặp shove và call' }).waitFor(); ok('the plan opens the exercise', /0\/12/.test(await p.locator('.tp-bar').innerText()));
  await p.getByRole('button', { name: 'Bắt đầu luyện' }).click(); const g2 = await play(3);
  await p.screenshot({ path: `${out}/op-bar.png` });
  ok('the bar counts', new RegExp(`${g2}/12`).test(await p.locator('.tp-bar').innerText()), `${g2} graded; ${await p.locator('.tp-bar').innerText()}`);
  await open('Luyện tập', 'Push/fold ≤ 20bb'); await p.waitForTimeout(500); ok('history intact', (await stored()).length === 12 + g2, String((await stored()).length));
  ok('no errors', !errs.length, errs.join(' | '));
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
