// QA B-18/B-68 tester: FGS / exact ICM UI edge cases. Usage: node qa/scripts/b18b68-tester.cjs <group> [baseUrl]; groups: study cancel table icm
const { chromium } = require('playwright');
const G = process.argv[2]; const BASE = process.argv[3] || 'http://localhost:4173/';
const errors = [];
const rec = (n, p, d = '') => console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  -- ${d}`);
const KEY = 'gto.tournamentSettings:anon';
const base = { tableSize: 6, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'bubble', startingStackBb: 100, heroSeat: 1, buttonSeat: 1, site: 'gg', open: { openBb: 2, sb: 'limpRaise' }, playersLeft: 151, avgStackBb: 25 };
(async () => {
  const browser = await chromium.launch();
  const mk = async (patch) => {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text()); });
    await page.addInitScript(() => { const W = window.Worker; window.__workers = 0; window.Worker = class extends W { constructor(...a) { super(...a); window.__workers++; } }; });
    const settings = { ...base, ...patch }; for (const k of Object.keys(settings)) if (settings[k] === undefined) delete settings[k];
    await page.addInitScript(([k, v]) => { if (!sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem(k, v); } }, [KEY, JSON.stringify({ v: 2, updatedAt: Date.now(), settings })]);
    await page.goto(BASE); await page.waitForSelector('nav button');
    return page;
  };
  const tab = (p, n) => p.locator('nav button', { hasText: n }).first().click();
  const idle = async (p) => { const t = Date.now(); await p.waitForTimeout(300); await p.waitForFunction(() => document.querySelector('.study-results') && !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn'), null, { timeout: 55000 }); return Date.now() - t; };
  const subs = async (p) => { const s = await p.locator('h3.st-sub').allTextContents(); return (s.length ? s : await p.locator('h3.st-title').allTextContents()).join(' | '); };
  const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
  const fgs = (p) => p.getByLabel('Số ván tính trước (FGS)');
  const model = (p) => p.getByLabel('Mô hình EV');
  const summ = (p) => p.locator('.st-summary').allTextContents();
  const multi = async (p) => { await tab(p, 'Push/Fold'); const b = btn(p, 'Nhiều người (theo thiết lập giải)'); if (await b.count()) await b.click(); };
  const solveMulti = async (p) => { const t = Date.now(); await btn(p, 'Giải').click(); await p.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /Giải|Đang/.test(x.textContent)); return b && b.textContent === 'Giải'; }, null, { timeout: 55000 }); return [Date.now() - t, (await p.locator('.pf-summary').allTextContents()).join('').slice(0, 160), await p.locator('.error').allTextContents(), await p.locator('.pf-table tbody tr').evaluateAll((r) => r.map((x) => x.children[3].textContent).join(' '))]; };
  try {
    if (G === 'study') {
      const p = await mk({}); await tab(p, 'Study'); await idle(p);
      await btn(p, 'So sánh ICM ↔ FGS').click(); let ms = await idle(p); const a = await subs(p), sa = await summ(p);
      rec('compare FGS from chipEV', /FGS 1/.test(a), `${ms}ms ${a}; model=${await model(p).inputValue()} fgs=${await fgs(p).inputValue()}`);
      await btn(p, 'So sánh chipEV ↔ ICM').click(); ms = await idle(p); const b = await subs(p);
      rec('-> chipEV/ICM: no FGS', /chipEV/.test(b) && !/FGS/.test(b), `${ms}ms ${b}`);
      await btn(p, 'So sánh ICM ↔ FGS').click(); ms = await idle(p);
      rec('back -> same result', (await subs(p)) === a && JSON.stringify(await summ(p)) === JSON.stringify(sa), `${ms}ms ${await subs(p)}`);
      await fgs(p).selectOption('0'); ms = await idle(p);
      rec('FGS=0 in compare -> single plain ICM', !/FGS/.test(await subs(p)) && (await model(p).inputValue()) === 'icm', `${ms}ms ${await subs(p)}`);
      await fgs(p).selectOption('1'); ms = await idle(p); rec('single ICM+FGS', /FGS 1/.test(await subs(p)), `${ms}ms ${await subs(p)}`);
      await btn(p, 'So sánh chipEV ↔ ICM').click(); await idle(p); rec('compare chipEV/ICM keeps FGS and says so', /FGS 1/.test(await subs(p)), await subs(p));
      await btn(p, 'Một lời giải').click(); await idle(p); await model(p).selectOption('chipEV'); await idle(p);
      rec('chipEV hides FGS', (await fgs(p).count()) === 0 && !/FGS/.test(await subs(p)), await subs(p));
      // rapid switching: final result matches final choice
      for (const x of ['So sánh ICM ↔ FGS', 'So sánh chipEV ↔ ICM', 'So sánh ICM ↔ FGS', 'So sánh chipEV ↔ ICM', 'Một lời giải']) await btn(p, x).click();
      ms = await idle(p); rec('rapid switching ends on chipEV', /chipEV/.test(await subs(p)) && !/ICM/.test(await subs(p)), `${ms}ms ${await subs(p)}`);
      // slider while FGS
      await btn(p, 'So sánh ICM ↔ FGS').click(); await p.waitForTimeout(300); await p.locator('#st-uniform').fill('7'); ms = await idle(p);
      rec('stack change mid-solve -> 7bb', /7bb/.test(await p.locator('h3.st-title, h3.st-sub').allTextContents().then((x) => x.join())), `${ms}ms ${await p.locator('h3.st-title').allTextContents()} ${await subs(p)}`);
    }
    if (G === 'cancel') {
      const p = await mk({ tableSize: 9 }); await tab(p, 'Study'); await idle(p);
      await btn(p, 'So sánh ICM ↔ FGS').click(); await p.waitForFunction(() => /[1-9]\d?%/.test(document.querySelector('.study-spot [role=status]')?.textContent || ''), null, { timeout: 40000 });
      const w0 = await p.evaluate(() => window.__workers); let t = Date.now(); await btn(p, 'Huỷ').click();
      rec('Study cancel ends status', (await p.locator('.study-spot [role=status]').count()) === 0, `${Date.now() - t}ms, stale warn ${await p.locator('.study-results .warn').count()}`);
      await p.waitForTimeout(1500); rec('cancel: no auto restart', (await p.locator('.study-spot [role=status]').count()) === 0 && (await btn(p, 'Giải').count()) === 1);
      await btn(p, 'Một lời giải').click(); let ms = await idle(p); rec('after cancel another spot solves', /chipEV/.test(await subs(p)), `${ms}ms workers ${w0}->${await p.evaluate(() => window.__workers)}`);
      await btn(p, 'So sánh ICM ↔ FGS').click(); await p.waitForTimeout(500); if (await btn(p, 'Giải').count()) { console.log('INFO returning to the cancelled spot needs Giải'); await btn(p, 'Giải').click(); } await p.waitForTimeout(1000); await tab(p, 'Trainer'); await p.waitForTimeout(1500); await tab(p, 'Study'); ms = await idle(p);
      rec('leave tab mid-solve, come back -> right result', /FGS 1/.test(await subs(p)), `${ms}ms ${await subs(p)}`);
      await multi(p); await model(p).selectOption('icm'); await fgs(p).selectOption('1'); await p.getByRole('slider').first().fill('8');
      await btn(p, 'Giải').click(); await p.waitForTimeout(1200); const st = await p.locator('[role=status]').allTextContents(); await btn(p, 'Huỷ').click();
      await model(p).selectOption('chipEV'); const r = await solveMulti(p); rec('multi: cancel FGS then chipEV', /chipEV/.test(r[1]) && !/FGS/.test(r[1]) && !r[2].length, `${st} ${r}`);
    }
    if (G === 'table') {
      const p = await mk({ stage: 'finalTable', playersLeft: 3, tableSize: 6, stacks: [4, 9, 14], heroSeat: 1, buttonSeat: 1 }); await multi(p);
      await p.getByRole('radio', { name: /thiết lập giải/ }).check(); await model(p).selectOption('icm');
      rec('3-handed offers 0..3', (await fgs(p).locator('option').count()) === 4); await fgs(p).selectOption('3'); let r = await solveMulti(p);
      rec('3-handed FGS 3', /FGS 3/.test(r[1]) && !r[2].length, r.join(' ; '));
      await p.getByRole('radio', { name: /cùng stack/ }).check(); await p.waitForTimeout(100);
      console.log('INFO table 3->6, 3 left:', await fgs(p).inputValue(), await p.locator('.error').allTextContents(), 'stale:', (await p.locator('.pf-results .warn').allTextContents()).join().slice(0, 60));
      const p2 = await mk({ tableSize: 2, stage: 'finalTable', playersLeft: 2 }); await multi(p2); await model(p2).selectOption('icm'); await fgs(p2).selectOption('3'); r = await solveMulti(p2);
      rec('HU FGS 3', /FGS 3/.test(r[1]) && !r[2].length, r.join(' ; '));
      const p3 = await mk({ eventType: 'pko', bounty: { share: 0.5, progressive: 0.5 }, stacks: [0.1, 8, 14, 6, 9, 20], bounties: [1, 2, 3, 1, 1, 5] }); await multi(p3);
      await p3.getByRole('radio', { name: /thiết lập giải/ }).check(); await model(p3).selectOption('icm'); await fgs(p3).selectOption('1'); r = await solveMulti(p3);
      rec('PKO per seat, 0.1bb, FGS 1', /FGS 1/.test(r[1]) && /bounty/.test(r[1]) && !r[2].length, r.join(' ; '));
      await tab(p3, 'Study'); await idle(p3); await p3.getByRole('radio', { name: /Stack từng ghế/ }).check(); await model(p3).selectOption('icm'); await fgs(p3).selectOption('1'); await btn(p3, 'So sánh có ↔ không bounty').click(); let ms = await idle(p3);
      rec('Study bounty compare with FGS', (await subs(p3)).match(/FGS 1/g)?.length >= 2, `${ms}ms ${await subs(p3)}`);
      const p4 = await mk({ eventType: 'satellite', payoutPreset: 'satellite', seats: 20, playersLeft: 21, stage: 'bubble' }); await tab(p4, 'Study'); await idle(p4); await btn(p4, 'So sánh ICM ↔ FGS').click(); ms = await idle(p4);
      rec('satellite bubble compare', /FGS 1/.test(await subs(p4)), `${ms}ms ${await subs(p4)}`);
      const p5 = await mk({ eventType: 'satellite', payoutPreset: 'satellite', seats: 20, playersLeft: 20, stage: 'itm' }); await tab(p5, 'Study'); await idle(p5);
      rec('satellite all seated: FGS compare disabled', await btn(p5, 'So sánh ICM ↔ FGS').isDisabled(), await subs(p5));
    }
    if (G === 'time') {
      for (const [n, patch, h] of [['4-handed FGS 2', { stage: 'finalTable', playersLeft: 4, stacks: [4, 9, 14, 7] }, 2], ['4-handed FGS 2 bubble 151', { stacks: [4, 9, 14, 7] }, 2], ['3-handed FGS 3, 50,000 left', { stacks: [4, 9, 14], fieldSize: 100000, playersLeft: 50000, stage: 'mid' }, 3], ['9-max uneven FGS 1', { tableSize: 9, stacks: [4, 9, 14, 7, 22, 31, 12, 3, 18] }, 1]]) {
        const p = await mk(patch); await multi(p); await p.getByRole('radio', { name: /thiết lập giải/ }).check(); await model(p).selectOption('icm'); await fgs(p).selectOption(String(h));
        const note = (await p.locator('p.muted', { hasText: 'FGS:' }).allTextContents()).join().includes('giây');
        let t = Date.now(); await btn(p, 'Giải').click(); await p.waitForTimeout(1500); let c = Date.now(); await btn(p, 'Huỷ').click(); const w0 = await p.evaluate(() => window.__workers); await model(p).selectOption('chipEV'); const r0 = await solveMulti(p);
        const w1 = await p.evaluate(() => window.__workers);
        await model(p).selectOption('icm'); const r = await solveMulti(p).catch((e) => ['>55000', e.message.slice(0, 60), [], []]);
        rec(n, /FGS/.test(r[1]), `solve ${r[0]}ms; chipEV right after Huỷ ${r0[0]}ms (workers ${w0}->${w1}); UI gives a time estimate: ${note}`); await p.context().close();
      }
    }
    if (G === 'settings') {
      const p = await mk({ stage: 'finalTable', playersLeft: 9, stacks: [4, 9, 14], hero: undefined }); await tab(p, 'Study'); await idle(p);
      await p.getByRole('radio', { name: /Stack từng ghế/ }).check(); await btn(p, 'So sánh ICM ↔ FGS').click(); await fgs(p).selectOption('3'); await p.waitForTimeout(1000);
      const mid = await p.locator('.study-spot [role=status]').allTextContents();
      await p.getByRole('radio', { name: /Mọi người cùng stack/ }).check(); // 3 -> 6 seats while solving
      let ms = await idle(p); rec('3 -> 6 seats mid-solve: FGS clamps to 1', /FGS 1/.test(await subs(p)) && (await fgs(p).inputValue()) === '1' && (await fgs(p).locator('option').count()) === 2, `${mid} ${ms}ms ${await subs(p)}`);
      await p.getByRole('radio', { name: /Stack từng ghế/ }).check(); ms = await idle(p); rec('6 -> 3 seats: FGS 3 is back', /FGS 3/.test(await subs(p)), `${ms}ms ${await subs(p)}`);
    }
    if (G === 'icm') {
      for (const [n, patch] of [['50,000 left', { fieldSize: 100000, playersLeft: 50000, stage: 'mid' }], ['ITM', { playersLeft: 90, stage: 'itm' }], ['per-seat 0.1bb', { stacks: [0.1, 8, 14, 6, 9, 20] }]]) {
        const p = await mk({ ...patch }); await tab(p, 'ICM'); const t = Date.now();
        await p.waitForFunction(() => /Prize pool/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 50000 });
        const txt = await p.locator('.icm-table').innerText(); rec('ICM ' + n, !/NaN|Infinity|undefined/.test(txt), `${Date.now() - t}ms ${await p.locator('.icm-status').textContent()} ${txt.replace(/\s+/g, ' ').slice(0, 330)} BF: ${(await p.locator('.bf-matrix').innerText()).replace(/\s+/g, ' ').slice(0, 150)}`);
        await multi(p); await model(p).selectOption('icm'); await fgs(p).selectOption('1'); const r = await solveMulti(p); rec('multi FGS ' + n, /FGS 1/.test(r[1]) && !r[2].length, r.join(' ; '));
        await p.context().close();
      }
    }
  } catch (e) { rec('script', false, e.message.slice(0, 600)); }
  rec('no console / page errors', !errors.length, errors.join(' || ').slice(0, 800));
  await browser.close();
})();
