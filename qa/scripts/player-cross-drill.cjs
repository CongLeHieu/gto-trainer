// Plays N drill hands: node ... "<tab name>" <level index> <n> <shot prefix>
const { chromium } = require('playwright');
const [,, tab, lvl, N, pre] = process.argv; const OUT = __dirname + '/../reports/realism-1/crosscheck/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:4174/');
  await p.getByRole('button', { name: tab, exact: true }).click();
  await p.locator('main select').filter({ hasText: 'Cấp 1' }).first().selectOption({ index: +lvl });
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
  const act = p.locator('main button:enabled').filter({ hasText: /^(Shove|All-in|Call|Fold|Limp|Raise|Open|3-bet|4-bet|Check)/i }), next = p.locator('main button.primary:enabled', { hasText: /tiếp/i });
  const txt = async () => (await p.locator('main').innerText()).replace(/\s*\n\s*/g, ' | ').replace(/^.*?Kế hoạch luyện \| /, '').replace(/^.*?(mọi tình huống|≤ 20bb) \| (Mỗi ván.*?\| )?/, '');
  for (let i = 1; i <= +N; i++) {
    await act.first().waitFor({ timeout: 120000 }); await p.waitForTimeout(200);
    const L = await act.allInnerTexts();
    console.log(`\n${i}? ${(await txt()).slice(0, 750)}\n  [${L.join(' / ')}]`);
    if (i <= 2) await p.screenshot({ path: `${OUT}${pre}-q${i}.png` });
    await act.nth(i % L.length).click(); await next.waitFor({ timeout: 60000 });
    console.log(`   -> ${L[i % L.length]} :: ${(await txt()).replace(/.*?\| Cách chấm điểm \| /, '').slice(0, 1500)}`);
    if (i === 1) await p.screenshot({ path: `${OUT}${pre}-a.png`, fullPage: true });
    await next.click();
  }
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
