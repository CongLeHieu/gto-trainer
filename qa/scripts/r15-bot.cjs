// "Ván đã chơi với bot": a free size that is not graded, the unnamed opponent, the match. node qa/scripts/r15-bot.cjs [width]
const L = require('./r15-lib.cjs');
(async () => {
  const w = +(process.argv[2] || 390), g = await L.open(w), { page } = g;
  const btns = async () => (await page.locator('.pb-do button:visible').allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
  const end = () => page.getByRole('button', { name: /^(Ván tiếp|Phiên mới|Trận sau|Ván sau)/ }), opt = page.locator('.pb-do .pfd-act');
  const play = async (pick, label = '') => { const did = []; for (let i = 0; i < 25; i++) { await page.waitForFunction(() => document.querySelector('.pm-finish') || [...document.querySelectorAll('.pb-do .pfd-act')].some((x) => !x.disabled) || document.querySelector('.pb-do button.primary:enabled'), null, { timeout: 90000 }); if (!(await opt.count())) break; const ls = (await opt.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')); const k = pick(ls, i); did.push(ls[k]); await opt.nth(k).click(); await page.waitForTimeout(350); } return label + did.join(' > '); };
  const passive = (ls) => Math.max(0, ls.findIndex((l) => /^(Check|Call)/.test(l))), jam = (ls) => { const i = ls.findIndex((l) => /^All-in/.test(l)); return i >= 0 ? i : passive(ls); }, bet = (ls) => { const i = ls.findIndex((l) => /^(Bet|Raise)/.test(l)); return i >= 0 ? i : passive(ls); };
  const list = async (open = true) => { if (open) await page.getByText('Ván đã chơi với bot', { exact: true }).click(); await page.waitForTimeout(500); await page.evaluate(() => document.querySelectorAll('.pb-hands > li > details').forEach((d) => { d.open = true; })); return (await page.locator('.pb-hands > li').allInnerTexts()).map((x) => '   - ' + x.replace(/\s*\n\s*/g, ' | ')); };
  const config = async (bot) => { if (!(await page.locator('.pb-config select').first().isVisible())) await page.locator('.pb-setup > summary').click(); await page.locator('.pb-config select').first().selectOption(bot); };
  await g.nav('Chơi'); await g.nav('Đấu bot'); console.log('bots', await page.locator('.pb-config select').first().locator('option').evaluateAll((os) => os.map((o) => o.value).join(',')));
  await page.getByRole('button', { name: 'Chia bài' }).click();
  for (const p of [passive, bet, jam]) { console.log('named:', await play(p)); console.log('  result', (await g.t('.pb-result, .pb-do')).slice(0, 200), '\n  review', (await g.t('.pb-review')).slice(0, 700)); await end().first().click(); await page.waitForTimeout(1500); }
  console.log('hand 4', await play(passive));
  const vals = await page.locator('.pb-config select').first().locator('option').evaluateAll((os) => os.map((o) => o.value)); await config(vals[2]); await end().first().click(); await page.waitForTimeout(1500); console.log('flawed', vals[2], await play(passive));
  await config('hidden'); await end().first().click(); await page.waitForTimeout(1500);
  for (let i = 0; i < 2; i++) { console.log('unnamed:', await play(passive)); if (!i) { await end().first().click(); await page.waitForTimeout(1500); } }
  console.log('LIST\n' + (await list()).join('\n')); console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)); await page.locator('.pb-hands').screenshot({ path: `/tmp/rc15/list-${w}.png` });
  // a named hand again while the unnamed session is open
  const before = (await g.rows()).length, tot = await g.t('.pb-session, .pbh-session'); await page.locator('.pb-hands > li').filter({ hasText: 'Bot GTO' }).first().getByRole('button', { name: /Chơi lại/ }).click(); await page.waitForTimeout(2500);
  console.log('REPLAY in the session: title', await g.t('.pb-setup > summary'), '| panel', (await page.locator('.two-col > div').last().innerText()).replace(/\s+/g, ' ').slice(0, 500)); await page.screenshot({ path: `/tmp/rc15/replay-${w}.png` });
  console.log('  ', await play(passive)); console.log('  after', (await page.locator('.two-col > div').last().innerText()).replace(/\s+/g, ' ').slice(0, 600)); console.log('  hands listed', await page.locator('.pb-hands > li').count(), before, tot);
  await g.nav('Giải tay đôi'); await page.getByRole('button', { name: 'Bắt đầu giải' }).click(); await page.waitForTimeout(1500);
  for (let i = 0; i < 4; i++) { const t = (await g.t('.two-col .panel')).slice(0, 200); console.log('match:', t, '\n    ', await play(i === 1 ? bet : i === 2 ? jam : passive)); if (await page.locator('.pm-finish').count()) break; const n = page.locator('.pb-do button.primary:enabled').first(); if (!(await n.count())) break; await n.click(); await page.waitForTimeout(1500); }
  await g.nav('Đấu bot'); await page.waitForTimeout(500); const opened = await page.locator('.pb-hands').count(); console.log('LIST with the match\n' + (await list(!opened)).slice(0, 6).join('\n'));
  const mine = await page.evaluate(() => JSON.parse(localStorage.getItem('gto.botHistory:anon')).slice(0, 12).map((r) => [r.hand_id.slice(0, 4), r.bot, r.spot.spot, r.spot.stack, r.street, r.spot.act, r.grade, !!r.spot.again].join(' '))); console.log(mine, g.errors); await g.b.close();
})().catch((e) => { console.error(e.message.slice(0, 800)); process.exit(1); });
