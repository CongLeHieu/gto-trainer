// Study with a stack per seat: node player-r5-ft.cjs <shot|-> then specs "sit|hero|opener|third|hands,comma" ; MODEL=ICM|chipEV
const { chromium } = require('playwright');
(async () => {
  const [shot, ...specs] = process.argv.slice(2);
  const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); p.setDefaultTimeout(8000); await p.setViewportSize({ width: 1280, height: 1700 });
  await p.locator('label', { hasText: process.env.MODEL === 'chipEV' ? /^\s*chipEV/ : /^\s*ICM/ }).first().click();
  for (const spec of specs) { const [sit, hero, op, third, hands] = spec.split('|');
    await p.getByRole('radio', { name: sit, exact: true }).check();
    const sel = p.locator('main select'); for (const [i, v] of [hero, op, third].entries()) if (v) await sel.nth(i).selectOption({ label: v }).catch((e) => console.log('sel', i, v));
    const t0 = Date.now(); await p.waitForTimeout(500);
    await p.waitForFunction(() => !document.querySelector('[aria-busy=true]') && !/đang hiển thị lời giải trước|Đang giải|Đang chờ lượt/.test(document.querySelector('main').innerText), null, { timeout: 60000 });
    const lines = async () => (await p.locator('main').innerText()).split('\n').filter((x) => x.trim());
    const l = await lines(); const i = l.findIndex((x) => / — .*(chipEV|ICM)/.test(x) && !/^Thiết lập/.test(x)); console.log(`\n${Date.now() - t0}ms`, l.slice(i, i + 6).join(' ¦ ').slice(0, 700));
    for (const h of (hands ?? '').split(',').filter(Boolean)) { await p.locator('button').filter({ hasText: new RegExp('^' + h + '$') }).first().click(); await p.waitForTimeout(150); const s = (await lines()).join(' '); const k = s.indexOf(h + ' · '); console.log('  ', s.slice(k, k + 420).replace(/Exploitability.*/, '')); } }
  if (shot !== '-') await p.screenshot({ path: shot }); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
