// B-66 tester probe: the loading / retry popover shell (Glossary chunk blocked or slow): Esc, outside click, header "?".
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  for (const mode of ['blocked', 'slow']) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.route(/Glossary-[^/]*\.js$/, async (r) => { if (mode === 'blocked') return r.abort(); await new Promise((f) => setTimeout(f, 4000)); r.continue(); });
    const p = await ctx.newPage();
    await p.goto(BASE); await p.waitForSelector('nav button');
    await p.locator('button.term', { hasText: 'EV mất' }).click();
    await p.waitForTimeout(500);
    const txt = await p.locator('.term-pop').textContent();
    const focusIn = await p.evaluate(() => !!document.activeElement?.closest('.term-pop'));
    await p.keyboard.press('Escape');
    const afterEsc = await p.locator('.term-pop').count();
    await p.mouse.click(900, 600);
    const afterOutside = await p.locator('.term-pop').count();
    await p.locator('.hdr-help').click();
    await p.waitForTimeout(800);
    const dlg = await p.locator('dialog.gl[open]').count();
    const stillPop = await p.locator('.term-pop').count();
    console.log(mode, JSON.stringify({ shellText: txt, focusInShell: focusIn, openAfterEsc: afterEsc, openAfterOutsideClick: afterOutside, dialogOpenAfterHelpClick800ms: dlg, popAfterHelp: stillPop }));
    if (mode === 'slow') { await p.waitForTimeout(4500); console.log('slow, after load:', JSON.stringify({ dialog: await p.locator('dialog.gl[open]').count(), pop: await p.locator('.term-pop').count() })); }
    await ctx.close();
  }
  await b.close();
})();
