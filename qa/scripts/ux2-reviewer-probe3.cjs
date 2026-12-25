// Reviewer probe 3 UX-2: Space / Enter / arrows on a cell of the drill's mini grid; header link size on touch.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1280, height: 700 } }); const p = await c.newPage(); p.setDefaultTimeout(30000);
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:4177/'); await p.waitForSelector('header nav button');
  await p.locator('.dr-start').first().click(); await p.locator('.dr-actions button').first().waitFor({ timeout: 60000 });
  for (const key of [' ', 'Enter']) {
    await p.waitForTimeout(3000);
    await p.keyboard.press('f'); await p.waitForSelector('.dr-grid .cell').catch(async (e) => { console.log((await p.locator('main').innerText()).slice(0, 900)); throw e; });
    await p.locator('.dr-grid .cell').nth(5).click(); await p.keyboard.press('ArrowDown');
    const s = () => p.evaluate(() => ({ h: document.activeElement.dataset.h, el: document.activeElement.tagName + '.' + document.activeElement.className, y: scrollY, fb: document.querySelectorAll('.dr-feedback').length, hand: document.querySelector('.dr-spot .hand')?.getAttribute('aria-label') ?? document.querySelector('.hand')?.textContent }));
    const a = await s(); await p.keyboard.press(key); await p.waitForTimeout(1000); console.log(JSON.stringify([key, a, await s()]));
  }
  const t = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await t.goto('http://localhost:4177/'); await t.waitForSelector('.hdr-tools');
  console.log(await t.evaluate(() => { const e = document.createElement('button'); e.className = 'link'; e.textContent = 'Đăng xuất'; const u = document.createElement('span'); u.className = 'small hdr-user'; u.innerHTML = '<span class="hdr-email">someone@example.com</span>'; u.append(e); document.querySelector('.hdr-tools').append(u); const after = e.offsetHeight; const st = document.createElement('style'); st.textContent = '@media (pointer: coarse) { header button { min-height: 40px } }'; document.head.append(st); return `Đăng xuất: now ${after}px, with the origin/main rule ${e.offsetHeight}px`; }));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
