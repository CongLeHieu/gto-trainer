// "Chơi cả giải" with 3bb: what the screen says about his own shove or call (B-135, shortRanges.ts): node qa/scripts/short-hero.cjs [base] [hands] [bb]
const { chromium } = require('playwright');
const [base = 'http://localhost:4173', hands = '12', bb = '3'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto(base); await page.getByRole('button', { name: 'Chơi', exact: true }).or(page.getByRole('link', { name: 'Chơi', exact: true })).first().click(); await page.getByText('Chơi cả giải', { exact: true }).first().click(); };
  await open(); await page.locator('.tr-run-config select').first().selectOption('mid'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1200);
  const seed = await page.evaluate(() => localStorage.getItem('gto.tourneyRun'));
  for (let k = 1; k <= +hands; k++) {
    await page.evaluate(([k, seed, bb]) => { const r = JSON.parse(seed); r.rng = (r.rng + k * 7919) >>> 0; r.seats.forEach((x) => { if (x) x.chips = (x.id === 0 || x.hero ? bb : 11) * r.bb; }); if (r.hero !== undefined && r.seats[r.hero]) r.seats[r.hero].chips = bb * r.bb; localStorage.setItem('gto.tourneyRun', JSON.stringify(r)); localStorage.removeItem('gto.tourneyRunHand'); }, [k, seed, +bb]);
    await open();
    await page.waitForFunction(() => document.querySelector('.tr-finish') || document.querySelector('.dr-actions button:not([disabled])') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')), null, { timeout: 60000 });
    const play = page.locator('.dr-actions button').first();
    if (!(await play.count())) { console.log(k, 'no turn'); continue; }
    const q = await page.locator('.dr-prompt').first().textContent(), cards = await page.locator('.dr-spot .ov-hero, .dr-spot .ov-me').first().textContent({ timeout: 2000 }).catch(() => ''), note = await page.locator('.dr-spot > .muted').allTextContents();
    await (k % 2 ? play : page.locator('.dr-actions button', { hasText: /Fold/ }).first()).click().catch(() => {});
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp')) || document.querySelector('.tr-finish'), null, { timeout: 60000 }).catch(() => {});
    console.log(k, cards, '|', q, '|', note.join(' ; '), '\n    =>', (await page.locator('.dr-feedback, p:has-text("Trước flop:")').allTextContents()).join(' ').slice(0, 520));
    if (k === 1) await page.screenshot({ path: '/tmp/sh1.png' });
  }
  console.log('errors', errors); await b.close();
})();
