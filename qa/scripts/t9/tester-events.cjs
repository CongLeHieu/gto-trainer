// T-9 tester: the untouched default spot and simple variants, every event type, really played (SB/BTN open, BB vs shove).
const { boot, SETTINGS, settingsKey, openCd, hand, answer, errs, log } = require('./tester-lib.cjs');
(async () => {
  const only = process.argv[2]?.split(',') ?? Object.keys(SETTINGS);
  await Promise.all(only.map(async (ev) => {
    const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS[ev]) }); const p = await b.newPage();
    const run = async (name, f) => { try {
      const cd = await openCd(p); await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill(name);
      await f(cd); const e = await errs(p); if (e.length) { log(ev, name, 'FORM', e); await cd.getByRole('button', { name: 'Huỷ' }).click(); return; }
      const s = await cd.locator('.cd-form > p.small').last().textContent(); const t = Date.now();
      await cd.getByRole('button', { name: 'Lưu và chơi' }).click(); const h = await hand(p);
      log(ev, name, `${Date.now() - t}ms`, h.err ? 'NO SPOT' : h.sum, '|', h.prompt ?? h.err, '|', s, '| PKO box', await p.locator('.dr-bounty').count());
      if (!h.err) await answer(p); } catch (e) { log(ev, name, 'EXC', e.message.split('\n')[0]); await p.reload(); } };
    await run('default', async () => {});
    await run('default chipEV', async (cd) => cd.getByLabel('Cách tính EV').selectOption('chipEV'));
    await run('BB vs BTN 10bb bubble', async (cd) => { await cd.getByRole('radio', { name: 'Bạn ngồi BB' }).check(); await cd.getByLabel('Trước bạn').selectOption({ label: 'BTN shove 10bb (call hay fold)' }); await cd.getByLabel('Giai đoạn bài').selectOption('bubble'); });
    await run('FT 9 SB open', async (cd) => { await cd.getByLabel('Số người').selectOption('9'); await cd.getByRole('radio', { name: 'Bạn ngồi SB' }).check(); await cd.getByLabel('Giai đoạn bài').selectOption('finalTable'); });
    await run('HU', async (cd) => { await cd.getByLabel('Số người').selectOption('2'); await cd.getByRole('radio', { name: 'Bạn ngồi SB' }).check(); await cd.getByLabel('Giai đoạn bài').selectOption('finalTable'); });
    log(ev, 'errors', b.errors); await b.browser.close();
  }));
})();
