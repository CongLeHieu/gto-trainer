// Preflop drill, many hands in the browser table.cjs opened: prints what the player reads at each decision, answers, prints the verdict.
// Drill on "Tự chọn", not started. Read the output; the choices are random.
//   TABLE_PORT=9377 node qa/scripts/pfd-hands.cjs "<kind label>;<kind label>" "15,40" <hands>
const { chromium } = require('playwright');
(async () => {
  const [kinds, stacks, count] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT ?? 9333}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  page.setDefaultTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.locator('.dr-config').evaluate((d) => { d.open = true; });
  const sets = page.locator('.dr-config fieldset');
  const tick = async (set, want) => {
    const boxes = set.locator('label:has(input[type=checkbox])');
    const texts = (await boxes.allInnerTexts()).map((t) => t.trim());
    if (want[0] === '?') return console.log(texts.join(' | '));
    for (const on of [true, false]) for (let i = 0; i < texts.length; i++) if (want.includes(texts[i]) === on) await boxes.nth(i).locator('input').setChecked(on);
    for (const w of want) if (!texts.includes(w)) console.log('NO SUCH LABEL', w);
  };
  await tick(sets.nth(0), kinds.split(';'));
  await tick(sets.nth(1), stacks.split(','));
  if (+count) {
    const start = page.getByRole('button', { name: /^(Bắt đầu drill|Áp dụng|Chia lại)/ });
    if (await start.count()) await start.click(); else await page.locator('.dr-actions .primary').click().catch(() => {});
  }
  for (let k = 0; k < +count; k++) {
    await page.waitForSelector('.dr-spot[aria-busy=false] .dr-actions button:not([disabled])');
    const s = page.locator('.dr-spot'), t = async (q) => (await s.locator(q).allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    const seats = await s.locator('.dr-seat').evaluateAll((e) => e.map((x) => [...x.children].map((y) => y.textContent)));
    const cards = await s.locator('.hand > *').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label') || x.textContent));
    console.log(`\n#${k + 1} ${(await t('.dr-summary'))[0]}\n  ${seats.map((x) => x.join(' ')).join(' | ')}\n  ${(await t('.dr-prompt'))[0]}\n  ${(await t('.dr-price')).join(' ')}`);
    for (const x of await t('p.muted.small:not(.dr-summary)')) console.log('  note:', x);
    const btn = s.locator('.pfd-act'), n = await btn.count();
    console.log(`  hand ${cards.join(' ')} -> ${(await t('.pfd-act')).join(' / ')}`);
    await btn.nth((Math.random() * n) | 0).click();
    await page.waitForSelector('.dr-feedback');
    console.log('  =>', (await s.locator('.dr-feedback').innerText()).replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' '));
    if (k < +count - 1) await s.getByRole('button', { name: /Tiếp/ }).click();
  }
  if (errs.length) console.log('ERRORS', errs);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
