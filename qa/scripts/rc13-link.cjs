// Realism 13: opens the custom-drill links of rc13-noise.mts, plays 2 hands of each, pressing <pick>, then opens the same spot in Study. node rc13-link.cjs <file> <name:pick> ...
(async () => { const lines = Object.fromEntries(require('fs').readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => l.split(' ').slice(1)));
  const { page, errs } = await require('./rc13-lib.cjs')(); const txt = (s) => s.replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' ');
  for (const a of process.argv.slice(3)) { const [name, pick] = a.split(':'); await page.goto('about:blank'); await page.goto('http://localhost:4173/' + lines[name]); await page.waitForTimeout(2500);
    console.log('\n=====', name, '\nbuttons', (await page.locator('main button:visible').allInnerTexts()).map(txt).join(' | '));
    const s = page.getByRole('button', { name: /Chơi thử|Luyện ngay|Luyện bài|Bắt đầu|^Luyện|^Chơi/ }); if (await s.count()) await s.last().click();
    for (let k = 0; k < 2; k++) { await page.waitForSelector('.dr-spot:not([aria-busy=true]) .dr-actions button:not([disabled])', { timeout: 60000 }).catch(async () => { console.log(txt(await page.locator('main').innerText()).slice(0, 1500)); process.exit(1); });
      await page.waitForTimeout(400); console.log('SPOT', txt(await page.locator('.dr-spot').innerText()));
      await page.locator('.dr-actions button', { hasText: pick }).first().click(); await page.waitForSelector('.dr-feedback'); await page.waitForTimeout(400);
      console.log('AFTER', txt(await page.locator('.dr-spot').innerText()).slice(-1700)); if (k) break; await page.getByRole('button', { name: /^Tiếp|Tay tiếp|Ván tiếp/ }).first().click(); }
    await page.screenshot({ path: `/tmp/rc13-${name}.png` }); console.log('after-buttons', (await page.locator('main button:visible').allInnerTexts()).map(txt).join(' | ').slice(0, 600));
    const st = page.getByRole('button', { name: /lời giải|Study|Tra cứu spot/i }).filter({ hasNotText: 'Xem các tay' }); console.log('study btns', await st.allInnerTexts());
    if (name === 'pkoset' && await st.count()) { await st.first().click(); await page.waitForTimeout(6000); console.log('STUDY', txt(await page.locator('main').innerText()).slice(0, 4500)); }
  } console.log(errs); process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
