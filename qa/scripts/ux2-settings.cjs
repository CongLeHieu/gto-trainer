// Settings drawer after the regrouping: every field is saved and shown again; the speed (no longer shown) is preserved.
const { run } = require('./ux2-lib.cjs');
run(async ({ open, rec }) => {
  const page = await open();
  const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const show = async () => { await page.locator('button.settings-btn').click(); await dlg.getByRole('button', { name: 'Lưu' }).waitFor(); };
  const save = async () => { await dlg.getByRole('button', { name: 'Lưu' }).click(); await dlg.waitFor({ state: 'detached' }); };
  const f = (label) => dlg.locator('label.field', { hasText: label }).locator('input, select, textarea').first();
  const stored = () => page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('gto.tournamentSettings')); return { k, v: JSON.parse(localStorage.getItem(k)) }; });
  const flat = (o) => o?.settings ?? o?.data ?? o;
  await show();
  rec('groups', true, (await dlg.locator('legend').allTextContents()).join(' | '));
  rec('no speed field', (await dlg.getByText(/Tốc độ/).count()) === 0);
  // Set every field.
  const set = {
    'Số ghế mỗi bàn': '6', 'Loại giải': 'pko', 'Bounty (% buy-in)': '40', 'Cộng vào đầu mình': '60', 'Open size': '2.3', 'Giai đoạn': null, 'Số người chơi': null,
  };
  await f('Số ghế mỗi bàn').selectOption('6'); await f('Loại giải').selectOption('pko');
  await f('Bounty (% buy-in)').fill('40'); await f('Cộng vào đầu mình').fill('60');
  await dlg.locator('label.field', { hasText: /^Ante/ }).locator('select').selectOption('classic'); await f('Mức ante').fill('0.15');
  await f('Open size').fill('2.3');
  const sb = dlg.locator('label.field', { hasText: /^SB/ }).locator('select'); const sbVals = await sb.locator('option').evaluateAll((o) => o.map((x) => x.value)); await sb.selectOption(sbVals[sbVals.length - 1]);
  await f('Số người chơi').selectOption('custom'); await f('Nhập số người').fill('777');
  await dlg.locator('label.field', { hasText: /^Trả thưởng/ }).locator('select').selectOption('custom'); await f('Dán bảng trả thưởng').fill('1. 50%\n2. 30%\n3. 20%');
  await dlg.locator('label.field', { hasText: /^Giai đoạn/ }).locator('select').selectOption({ index: 1 });
  await f('Số người còn lại').fill('55'); await f('Stack TB').fill('27'); await f('Stack đầu').fill('150');
  await f('Stack từng ghế').fill('25, 40, 12.5, 60, 18, 33'); await f('Bounty từng ghế').fill('1, 1.5, 1, 2, 1, 3');
  await f('Ghế của bạn').fill('3'); await f('Ghế button').fill('5');
  const read = () => dlg.locator('label.field').evaluateAll((ls) => Object.fromEntries(ls.map((l) => [l.firstChild.textContent.trim().slice(0, 28), l.querySelector('input,select,textarea').value])));
  const before = await read(); const errs = await dlg.locator('.settings-errors li').allTextContents();
  rec('no validation error with every field set', !errs.length, errs.join('; '));
  await save();
  const s1 = await stored(); console.log('INFO  stored: ' + JSON.stringify(flat(s1.v)).slice(0, 700));
  await show(); const after = await read();
  const diff = Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);
  rec('every field is shown again after Lưu', !diff.length && Object.keys(after).length >= 17, diff.map((k) => `${k}: ${before[k]} -> ${after[k]}`).join('; ') || `${Object.keys(after).length} fields`);
  await dlg.getByRole('button', { name: 'Huỷ' }).click();
  // Speed: a stored 'hyper' survives a reload, edits and Lưu.
  await page.evaluate(({ k, v }) => { const s = v.settings ?? v.data ?? v; s.speed = 'hyper'; localStorage.setItem(k, JSON.stringify(v)); }, s1);
  await page.reload(); await show(); await f('Stack TB').fill('31'); await f('Loại giải').selectOption('freezeout').catch(() => {}); await save();
  const s2 = flat((await stored()).v);
  rec('speed "hyper" preserved through edit + Lưu', s2.speed === 'hyper' && s2.avgStackBb === 31, `speed ${s2.speed}, avg ${s2.avgStackBb}, event ${s2.eventType}`);
  await page.reload(); await show();
  rec('settings load after reload', (await f('Stack TB').inputValue()) === '31' && (await dlg.locator('.settings-errors').count()) === 0);
  // Cancel does not save; satellite seats field.
  await f('Stack TB').fill('99'); await page.keyboard.press('Escape'); await dlg.waitFor({ state: 'detached' });
  rec('Escape does not save', flat((await stored()).v).avgStackBb === 31);
  await show(); await f('Loại giải').selectOption('satellite'); await f('Số ghế (seat)').fill('12'); await save(); await show();
  const s3 = flat((await stored()).v);
  rec('satellite seats saved', (await f('Số ghế (seat)').inputValue()) === '12' && s3.seats === 12 && s3.speed === 'hyper', JSON.stringify({ seats: s3.seats, speed: s3.speed, preset: s3.payoutPreset }));
  // Tab order follows the visual order inside the dialog
  const ys = await dlg.locator('.field-group').evaluateAll((gs) => gs.map((g) => Math.round(g.getBoundingClientRect().top)));
  rec('groups are stacked in order', ys.every((y, i) => !i || y > ys[i - 1]), ys.join());
});
