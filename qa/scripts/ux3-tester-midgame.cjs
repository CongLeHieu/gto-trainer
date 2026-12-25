// UX-3: Back / Forward and reload in the middle of a drill, a bot hand, a knockout and a tournament run; the Study link; a plan step.
const { run, nav, at, ready, BASE } = require('./ux3-tester-lib.cjs');
const start = async (open, ...v) => { const p = await open(); await p.goto(BASE); await ready(p); await nav(p, ...v); await ready(p); return p; };
const T = 60000;
const spot = (p, s) => p.locator(s).first().innerText().then((t) => t.replace(/\s+/g, ' ').trim());
/** Leaves by Back, returns by Forward; then leaves by the bar and returns by Back. */
async function roundTrip(p, rec, sel, v, wait) {
  const a = await spot(p, sel); await p.goBack(); await p.waitForTimeout(400); const out = await at(p);
  await p.goForward(); await wait(); const b = await spot(p, sel); rec('Back leaves, Forward shows the same hand', out !== v && await at(p) === v && a === b, { out, at: await at(p), a: a.slice(0, 120), b: b.slice(0, 120) });
  await nav(p, 'Soi hand'); await p.goBack(); await wait(); const c = await spot(p, sel); rec('to another section and Back: the same hand', a === c, c.slice(0, 120));
}
run({
  async pushfold({ open, rec }) {
    const p = await start(open, 'Luyện tập', 'Push/fold ≤ 20bb'); await p.getByRole('button', { name: 'Bắt đầu drill' }).first().click().catch(() => {});
    const ask = () => p.locator('.dr-actions button:enabled').first().waitFor({ timeout: T }); await ask();
    await roundTrip(p, rec, '.dr-spot', 'Luyện tập/Push/fold ≤ 20bb', ask);
    await p.goBack(); await p.keyboard.press('f'); await p.waitForTimeout(200); await p.goForward(); await ask(); rec('keys on another view do not answer', !(await p.locator('.dr-feedback').count()));
    await p.keyboard.press('f'); await p.locator('.dr-feedback').waitFor(); await p.goBack(); await p.goForward(); await p.locator('.dr-feedback').waitFor(); rec('the feedback is still there', true);
    await p.reload(); await ready(p); rec('a reload stays in the drill', await at(p) === 'Luyện tập/Push/fold ≤ 20bb');
  },
  async preflop({ open, rec }) {
    const p = await start(open, 'Luyện tập', 'Preflop 15–60bb'); await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
    const ask = () => p.locator('.pfd-act:enabled').first().waitFor({ timeout: T }); await ask();
    await roundTrip(p, rec, '.dr-spot', 'Luyện tập/Preflop 15–60bb', ask);
    let found = false;
    for (let i = 0; i < 8 && !found; i++) { await ask(); await p.keyboard.press('f'); await p.locator('.dr-feedback').waitFor(); found = await p.getByRole('button', { name: 'Xem lời giải' }).count() > 0; if (!found) await p.keyboard.press('Space'); }
    rec('"Xem lời giải" offered', found); const a = await spot(p, '.dr-feedback');
    await p.getByRole('button', { name: 'Xem lời giải' }).click(); await p.locator('.grid').first().waitFor({ timeout: T }); rec('it opens Tra cứu / Lời giải', await at(p) === 'Tra cứu/Lời giải', await at(p));
    await p.goBack(); await p.locator('.dr-feedback').waitFor(); rec('Back: the answered hand', await at(p) === 'Luyện tập/Preflop 15–60bb' && a === await spot(p, '.dr-feedback'));
    await p.waitForTimeout(500); rec('it does not jump to Study again', await at(p) === 'Luyện tập/Preflop 15–60bb');
    await p.goForward(); await p.locator('.grid').first().waitFor(); rec('Forward: the solution', await at(p) === 'Tra cứu/Lời giải');
    await p.goBack(); await p.locator('.dr-feedback').waitFor(); await p.getByRole('button', { name: 'Xem lời giải' }).click(); await p.waitForTimeout(400); rec('the same link a second time', await at(p) === 'Tra cứu/Lời giải', await at(p));
  },
  async bot({ open, rec }) {
    const p = await start(open, 'Chơi', 'Đấu bot'); await p.getByRole('button', { name: 'Chia bài' }).click();
    const ask = () => p.locator('.pb-do .pfd-act').first().waitFor({ timeout: T }); await ask();
    await roundTrip(p, rec, '.pb-log', 'Chơi/Đấu bot', ask);
    const calls = p.locator('.pb-do .pfd-act', { hasText: /^(Check|Call|Raise)/ }).first(); await calls.click(); await p.goBack(); await p.waitForTimeout(1500); await p.goForward();
    await p.locator('.pb-do .pfd-act').first().or(p.locator('.pb-do button.primary:enabled')).first().waitFor({ timeout: T }); rec('Back while the bot thinks, then Forward: the hand goes on', true, await spot(p, '.pb-log'));
    await p.reload(); await ready(p); rec('a reload stays at the bot', await at(p) === 'Chơi/Đấu bot', await spot(p, 'main'));
  },
  async mini({ open, rec }) {
    const p = await start(open, 'Chơi', 'Giải tay đôi'); await p.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const ask = () => p.locator('.pb-do .pfd-act').first().or(p.locator('.pb-do button.primary:enabled')).first().waitFor({ timeout: T }); await ask();
    await roundTrip(p, rec, 'main', 'Chơi/Giải tay đôi', ask);
    const h = await spot(p, 'main'); await p.reload(); await p.locator('.pm-head').waitFor(); await ask(); const h2 = await spot(p, 'main'); rec('a reload keeps the knockout and its hand (a hand already over is not shown again)', h === h2 || /Ván tới/.test(h), h.slice(0, 300) + ' // ' + h2.slice(0, 300));
  },
  async tourney({ open, rec }) {
    const p = await start(open, 'Chơi', 'Chơi cả giải'); p.on('dialog', (d) => d.accept()); await p.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const step = () => p.locator('.dr-actions button:enabled').first().or(p.locator('button:enabled', { hasText: /^Ván tiếp/ })).first().waitFor({ timeout: 90000 }); await step();
    await roundTrip(p, rec, '.tr-run-head', 'Chơi/Chơi cả giải', step);
    const h = await spot(p, '.tr-run-head'); await p.reload(); await p.locator('.tr-run-head').waitFor(); rec('a reload keeps the run', h === await spot(p, '.tr-run-head'), [h, await spot(p, '.tr-run-head')]);
    await nav(p, 'Hôm nay'); await p.goBack(); await step(); rec('Back after the reload', h === await spot(p, '.tr-run-head'));
  },
  async plan({ open, rec }) {
    const p = await open(); await p.goto(BASE); await p.locator('.tp-steps button').first().click(); await p.locator('.tp-bar').waitFor({ timeout: T });
    const drill = await at(p), ask = () => p.locator('.dr-actions button:enabled, .pfd-act:enabled').first().waitFor({ timeout: T }); await ask();
    await p.keyboard.press('f'); await p.locator('.dr-feedback').waitFor(); await p.getByRole('button', { name: 'Về kế hoạch' }).click(); await p.locator('.tp-steps').waitFor(); await p.waitForTimeout(200);
    rec('"Về kế hoạch": the answer is counted, the next step has the focus', /1\/\d+/.test(await spot(p, '.tp-steps')) && /Tiếp tục|Bắt đầu/.test(await p.evaluate(() => document.activeElement.textContent)), await spot(p, '.tp-steps'));
    await p.goBack(); await ready(p); await p.locator('.dr-spot').first().waitFor(); const bar = await p.locator('.tp-bar').count();
    rec('Back: the drill', await at(p) === drill, { at: await at(p), planBar: bar });
    await p.goBack(); await p.locator('.tp-steps').waitFor(); await p.waitForTimeout(200); rec('Back again: the plan', await at(p) === 'Hôm nay', await p.evaluate(() => document.activeElement.textContent.slice(0, 60)));
    await p.locator('.tp-steps button').first().click(); await p.locator('.tp-bar').waitFor({ timeout: T }); await p.goBack(); await p.locator('.tp-steps').waitFor(); await p.goForward(); await ready(p); await p.waitForTimeout(400);
    console.log('INFO  plan: step, Back, Forward', JSON.stringify({ at: await at(p), planBar: await p.locator('.tp-bar').count() }));
  },
});
