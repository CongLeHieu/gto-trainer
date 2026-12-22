// B-66 tester probe: after an answer (feedback shown), Space / Enter with a term popover or "Thuật ngữ" open deal no next hand.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  await p.goto(BASE); await p.waitForSelector('nav button');
  await p.locator('button.dr-start').click();
  await p.waitForSelector('.dr-spot', { timeout: 60000 });
  await p.locator('body').click({ position: { x: 3, y: 3 } });
  await p.keyboard.press('KeyF');
  await p.waitForSelector('.dr-feedback');
  const hand = () => p.locator('.dr-spot').innerText();
  const h0 = await hand();
  for (const k of ['Space', 'Enter']) {
    await p.locator('button.term', { hasText: 'Best/Correct' }).click();
    await p.locator('.term-pop p').waitFor();
    await p.keyboard.press(k);
    await p.waitForTimeout(400);
    console.log(`popover + ${k}: same hand ${(await hand()) === h0}, feedback still ${await p.locator('.dr-feedback').count()}, popover open ${await p.locator('.term-pop').count()}`);
    if (await p.locator('.term-pop').count()) await p.keyboard.press('Escape');
  }
  await p.locator('.hdr-help').click(); await p.locator('dialog.gl[open]').waitFor();
  for (const k of ['Space', 'Enter', 'KeyS', 'KeyC']) { await p.locator('dialog.gl h2').click(); await p.keyboard.press(k); }
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log(`dialog + Space/Enter/S/C: same hand ${(await hand()) === h0}, decisions ${(await p.locator('.dr-session').textContent()).match(/Quyết định: (\d+)/)[1]}`);
  // Esc returned focus to the header "?" — Space there reopens the dialog (native) rather than dealing.
  await p.locator('body').click({ position: { x: 3, y: 3 } });
  await p.keyboard.press('Space');
  await p.waitForTimeout(600);
  console.log(`outside + Space: next hand dealt ${(await hand()) !== h0}`);
  await b.close();
})();
