// The list against the review of the same hand: ungraded decisions, final board; then match hands at other stacks. node qa/scripts/r15-list.cjs
const L = require('./r15-lib.cjs');
(async () => {
  const g = await L.open(1280), { page } = g, opt = page.locator('.pb-do .pfd-act'), nextB = page.locator('.pb-do button.primary:enabled');
  const wait = () => page.waitForFunction(() => document.querySelector('.pm-finish') || [...document.querySelectorAll('.pb-do .pfd-act')].some((x) => !x.disabled) || document.querySelector('.pb-do button.primary:enabled'), null, { timeout: 90000 });
  const play = async (pick) => { const did = []; for (let i = 0; i < 25; i++) { await wait(); if (!(await opt.count())) break; const ls = (await opt.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')), k = pick(ls, i); did.push(ls[k]); await opt.nth(k).click(); await page.waitForTimeout(350); } return did; };
  const calm = (ls) => Math.max(0, ls.findIndex((l) => /^(Check|Call)/.test(l))), rows = () => page.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon') ?? '[]'));
  await g.nav('Chơi'); await g.nav('Đấu bot'); await page.locator('.pb-config select').nth(2).selectOption('bb'); await page.getByRole('button', { name: 'Chia bài' }).click();
  let found = 0;
  for (let h = 0; h < 14 && found < 2; h++) {
    const did = await play(calm), res = await g.t('.pb-result, .pb-do'), board = await page.locator('.ov-board .card:not(.ov-slot)').count(), rs = await rows(), id = rs[0]?.hand_id, mine = rs.filter((r) => r.hand_id === id);
    if (/không chấm/.test(res)) { found++; console.log('did', did.length, did.join(' > '), '| board cards', board, '| result', res.slice(0, 260)); if (await page.locator('.pb-hands').count() === 0) await page.getByText('Ván đã chơi với bot', { exact: true }).click(); await page.waitForTimeout(400); await page.evaluate(() => document.querySelectorAll('.pb-hands > li > details').forEach((d) => { d.open = true; })); console.log('  list:', (await page.locator('.pb-hands > li').first().innerText()).replace(/\s+/g, ' '), '| saved', mine.length); }
    await nextB.first().click(); await page.waitForTimeout(1200);
  }
  await g.nav('Giải tay đôi'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1200);
  // small pots: call before the flop, give up to a bet after it
  for (let h = 0; h < 8; h++) { await play((ls, i) => { const c = ls.findIndex((l) => /^Check/.test(l)), f = ls.findIndex((l) => /^Fold/.test(l)); return c >= 0 ? c : i === 0 ? calm(ls) : Math.max(f, 0); }); if (!(await nextB.count())) break; await nextB.first().click(); await page.waitForTimeout(1200); }
  const ms = (await rows()).filter((r) => !r.spot.again); console.log([...new Set(ms.map((r) => `${r.hand_id.slice(0, 4)} ${r.spot.spot} ${r.spot.stack}bb ${r.bot}`))]);
  await g.nav('Đấu bot'); await page.waitForTimeout(500); if (!(await page.locator('.pb-hands').count())) await page.getByText('Ván đã chơi với bot', { exact: true }).click(); await page.waitForTimeout(400);
  console.log((await page.locator('.pb-hands > li').allInnerTexts()).slice(0, 8).map((x) => x.replace(/\s+/g, ' ')).join('\n')); console.log('explained why no replay?', await page.getByText(/không chia lại được|không chơi lại được/).count(), g.errors);
  await g.b.close();
})().catch((e) => { console.error(e.message.slice(0, 800)); process.exit(1); });
