// Realism 13: an impatient player: wait for the next hand when he answers at once; 16 hands.
(async () => { const { page, errs } = await require('./rc13-lib.cjs')();
  await page.goto('about:blank'); await page.goto('http://localhost:4173/' + process.argv[2]); await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Chơi ngay' }).click(); const w = []; let t = Date.now();
  for (let k = 0; k < 10; k++) { await page.waitForFunction(() => !document.querySelector('.dr-feedback') && document.querySelector('.dr-spot:not([aria-busy=true]) .dr-actions button:not([disabled])'), null, { timeout: 60000 }); w.push(Date.now() - t); await page.waitForTimeout(2000), await page.keyboard.press("f"); await page.waitForSelector('.dr-feedback'); t = Date.now(); await page.keyboard.press('Space'); }
  console.log('waits ms', w.join(' ')); 
  console.log('max', Math.max(...w), 'mean', Math.round(w.reduce((a, b) => a + b) / w.length)); console.log(errs); process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
