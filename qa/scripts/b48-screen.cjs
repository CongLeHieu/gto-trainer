// Study with a stack per seat, on screen: 3 left 30/30/2 (the BB is all-in from posting); a 140bb BB in a PKO on the phone. node qa/scripts/b48-screen.cjs [shot dir]
const { chromium } = require('playwright');
const dir = process.argv[2], ENV = [{"v": 2, "updatedAt": 1798723691475, "settings": {"tableSize": 9, "ante": {"type": "bb", "amount": 1}, "eventType": "freezeout", "speed": "regular", "fieldSize": 1000, "payoutPreset": "top15", "stage": "mid", "startingStackBb": 100, "heroSeat": 1, "buttonSeat": 1, "site": "gg", "open": {"openBb": 2, "sb": "limpRaise"}, "playersLeft": 300, "avgStackBb": 30, "stacks": [30, 30, 2]}}, {"v": 2, "updatedAt": 1798723691475, "settings": {"tableSize": 6, "ante": {"type": "bb", "amount": 1}, "eventType": "pko", "speed": "regular", "fieldSize": 1000, "payoutPreset": "top15", "stage": "mid", "startingStackBb": 100, "heroSeat": 1, "buttonSeat": 4, "site": "gg", "open": {"openBb": 2, "sb": "limpRaise"}, "playersLeft": 300, "avgStackBb": 30, "stacks": [2, 9, 30, 24, 28, 140], "bounty": {"share": 0.5, "progressive": 0.5}}}];
(async () => {
  const b = await chromium.launch();
  const open = async (env, phone) => {
    const p = await b.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    await p.addInitScript((x) => { localStorage.setItem('gto.tournamentSettings:anon', JSON.stringify(x)); localStorage.setItem('gto.beginner', '{"on":false,"seen":[]}'); }, env);
    await p.goto(process.env.URL || 'http://localhost:4177/');
    await p.getByRole('button', { name: 'Tra cứu', exact: true }).first().click();
    await p.getByRole('button', { name: 'Preflop 15–60bb' }).first().click();
    await p.getByLabel('Stack từng ghế').first().check();
    return p;
  };
  const see = async (p, name) => {
    await p.waitForTimeout(700); await p.waitForFunction(() => !/Đang (giải|tải|chờ)/.test(document.querySelector('.pf-statusrow')?.innerText ?? ''), null, { timeout: 60000 });
    await p.waitForTimeout(300);
    const t = async (s) => (await p.locator(s).allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' || ');
    console.log(`\n== ${name}\n${await t('.pf-title')}\n  note: ${await t('.pf-narrow, .st-rare, .pf-notice, .pf-model-off')}\n  ${await t('.pf-summary')}`);
    if (dir) await p.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  };
  const p = await open(ENV[0]);
  await see(p, 'rfi');
  for (const k of ['Gặp open raise', 'Gặp 3-bet', 'Gặp 3-bet shove']) {
    await p.locator('.pf-nodes label', { hasText: k }).first().click(); await see(p, k);
    const v = p.locator('select[aria-label*="3-bet"]:visible');
    if (await v.count()) { await v.first().selectOption({ label: 'SB' }); await see(p, `${k} SB`); }
  }
  const q = await open(ENV[1], true);
  await see(q, 'phone-140');
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
