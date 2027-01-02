// Scenarios of a review of "Gặp shove và call": node qa/scripts/r15-scen.cjs <gather.json> <width>
const L = require('./r15-lib.cjs'), fs = require('fs');
(async () => {
  const [file, w = '390'] = process.argv.slice(2), src = JSON.parse(fs.readFileSync(file)), st = { ...src.storage };
  const xs = JSON.parse(st[L.KEY]); for (const x of xs) x.created_at = new Date(Date.parse(x.created_at) - 2 * 864e5).toISOString(); st[L.KEY] = JSON.stringify(xs);
  for (const k of Object.keys(st)) if (k.startsWith('gto.dailyPlan')) delete st[k];
  const begin = async () => { const g = await L.open(+w, st); const s = await g.plan(); console.log('  step', (await s.innerText()).replace(/\s+/g, ' ')); await s.getByRole('button').first().click(); return g; };
  const done = async (g, key) => { await g.page.keyboard.press(key); await g.page.waitForFunction(() => document.querySelector('.tr-result') || document.querySelector('.dr-actions button:not([disabled])')); if (!(await g.page.locator('.tr-result').count())) { console.log('  second turn', (await g.ask()).prompt); await g.page.keyboard.press('f'); } await g.page.locator('.tr-result').waitFor(); await g.page.waitForTimeout(1300); };
  const next = (g) => g.page.getByRole('button', { name: /Câu tiếp/ }).click();
  const run = async (name, f) => { console.log('##', name); const g = await begin(); try { await f(g); } catch (e) { console.log('  FAILED', e.message.slice(0, 300)); } console.log('  errors', g.errors); await g.b.close(); };
  await run('same hand, same answer, same result', async (g) => {
    for (let i = 0; i < 8; i++) {
      const q = await g.ask(); if (!(await g.page.getByText('Ôn lại đúng ván').count())) { console.log('  new hand now; select', await g.page.locator('.tr-run-config select').inputValue(), 'bar', await g.bar()); break; }
      const old = src.seen.find((x) => x.q.prompt === q.prompt && x.q.spot === q.spot), near = src.seen.find((x) => x.q.prompt === q.prompt);
      await done(g, old?.key ?? near?.key ?? 'f'); const r = await g.t('.dr-feedback, .tr-result');
      console.log('  screen same', !!old, 'buttons same', near?.q.buttons === q.buttons, 'result same', r === near?.result, '| bar', await g.bar()); if (near && r !== near.result) console.log('   was', near.result, '\n   now', r);
      if (near && !old) console.log('   was', near.q.spot, '\n   now', q.spot); await next(g);
    }
    console.log('  side panel', (await g.t('.drill .panel')).match(/Kết quả.{0,120}/)?.[0]); const s = await g.plan(); console.log('  plan', (await s.innerText()).replace(/\s+/g, ' '));
    const rows = await g.rows(); console.log('  replay rows', rows.filter((r) => r.spot.replay).length);
  });
  await run('leave half-way, come back, reload', async (g) => {
    const a = await g.ask(); await done(g, 'f'); await next(g); const b = await g.ask(); await g.nav('Chơi'); await g.page.waitForTimeout(500); await g.nav('Luyện tập'); await g.page.waitForTimeout(600);
    if (!(await g.page.locator('.dr-spot').count())) await g.nav('Gặp shove và call'); const c = await g.ask(); console.log('  back same hand', c.spot === b.spot, 'says review', await g.page.getByText('Ôn lại đúng ván').count(), 'bar', await g.bar());
    await g.page.reload(); await g.page.waitForTimeout(800); const s = await g.plan(); console.log('  after reload', (await s.innerText()).replace(/\s+/g, ' ')); await s.getByRole('button').first().click(); const d = await g.ask(); console.log('  goes on with the second', d.spot === b.spot, d.spot !== a.spot, 'bar', await g.bar());
  });
  await run('change the stage', async (g) => {
    await g.ask(); await g.page.locator('.tr-run-config select').selectOption('mid'); await g.page.waitForTimeout(400); console.log('  after the change:', (await g.t('.drill .panel')).slice(0, 700), '\n  bar', await g.bar());
    await g.page.getByRole('button', { name: 'Bắt đầu luyện' }).click(); await g.ask(); console.log('  review said', await g.page.getByText('Ôn lại đúng ván').count()); await done(g, 'f'); console.log('  bar after an answer', await g.bar());
  });
  await run('change the settings to PKO, then satellite', async (g) => {
    const a = await g.ask();
    for (const v of ['pko', 'satellite']) {
      await g.page.getByRole('button', { name: 'Đổi thiết lập giải' }).click(); await g.page.waitForTimeout(400); const d = g.page.locator('dialog select, [role=dialog] select');
      for (let i = 0; i < await d.count(); i++) if (await d.nth(i).locator(`option[value=${v}]`).count()) { await d.nth(i).selectOption(v); break; }
      await g.page.getByRole('button', { name: 'Lưu', exact: true }).click(); await g.page.waitForTimeout(700);
      const b = await g.ask(); console.log('  header', await g.t('.tr-run-config'), '| select', await g.page.locator('.tr-run-config select').inputValue(), '| same hand', a.spot === b.spot, '| review', await g.page.getByText('Ôn lại đúng ván').count(), '| bar', await g.bar());
      if (v === 'pko') { await done(g, 'f'); console.log('  graded:', (await g.t('.dr-feedback')).slice(0, 260)); await next(g); const c = await g.ask(); console.log('  next:', c.prompt, '| review', await g.page.getByText('Ôn lại đúng ván').count()); }
    }
    console.log('  stages', (await g.rows()).filter((r) => r.spot.replay).map((r) => r.stage + ' ' + (r.spot.bounties ? 'bounties' : 'none')));
  });
  await run('all-in over the call in a review', async (g) => {
    for (let i = 0; i < 6; i++) { const q = await g.ask(); if (!(await g.page.getByText('Ôn lại đúng ván').count())) break; const can = /All-in/.test(q.buttons); await done(g, can ? 'a' : 'f'); if (can) console.log('  ', q.prompt, q.buttons, '\n  answered', (await g.t('.dr-feedback')).slice(0, 300)); console.log('  bar', await g.bar()); await next(g); }
    const s = await g.plan(); console.log('  plan', (await s.innerText()).replace(/\s+/g, ' ')); await g.page.screenshot({ path: '/tmp/rc15/over.png' });
  });
})().catch((e) => { console.error(e.message.slice(0, 800)); process.exit(1); });
