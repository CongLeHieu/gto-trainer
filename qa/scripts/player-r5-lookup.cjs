// lookup helper for the browser opened by table.cjs: node player-r5-lookup.cjs <stack> <situation> <hero> <opener> <third|-> <shot> hand...
const { chromium } = require('playwright');
(async () => {
  const [stack, sit, hero, op, third, shot, ...hands] = process.argv.slice(2);
  const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
  p.setDefaultTimeout(6000); await p.setViewportSize({ width: 1280, height: 1700 });
  await p.getByRole('button', { name: stack, exact: true }).first().click();
  const d = p.locator('summary', { hasText: 'Có cold call' });
  if (!(await d.evaluate((e) => e.parentElement.open))) await d.click();
  await p.getByRole('radio', { name: sit, exact: true }).check();
  const sel = p.locator('main select'); const set = async (i, v) => { if (v !== '-' && v && (await sel.count()) > i) await sel.nth(i).selectOption({ label: v }).catch((e) => console.log('sel', i, v, e.message.slice(0, 80))); };
  await set(0, hero); await set(1, op); await set(2, third); await p.waitForTimeout(1200);
  const t = await p.locator('main').innerText(); const m = t.split('\n').filter((x) => /— \d+bb — |Defend|Open [\d.]+%|Call [\d.]+%/.test(x)); console.log(m.slice(0, 3).join('\n'));
  for (const h of hands) { await p.locator('button').filter({ hasText: new RegExp('^' + h + '$') }).first().click(); await p.waitForTimeout(150); const s = (await p.locator('main').innerText()).replace(/\n+/g, '~'); const i = s.indexOf(h + ' · '); console.log(s.slice(i, i + 330).replace(/~/g, ' ').replace(/Dữ liệu.*/, '')); }
  if (shot !== '-') { await p.mouse.move(5, 5); await p.screenshot({ path: shot }); }
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
