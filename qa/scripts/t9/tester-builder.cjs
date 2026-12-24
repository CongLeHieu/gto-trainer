// T-9 tester: edge inputs in the spot builder.
const { boot, SETTINGS, settingsKey, openCd, hand, answer, errs, log } = require('./tester-lib.cjs');
(async () => {
  const b = await boot(); const p = await b.newPage(); const cd = await openCd(p);
  const bug = async (n, f) => { try { await f(); } catch (e) { log('EXC', n, e.message.split('\n')[0]); } };
  await cd.getByRole('button', { name: 'Tạo tình huống' }).click();
  const val = (l) => cd.getByLabel(l).inputValue();
  const sum = async () => (await cd.locator('.cd-form > p.small').last().textContent());
  const before = () => cd.getByLabel('Trước bạn');
  await bug('stacks', async () => {
    const s = cd.locator('.cd-seat input[type=number]').first();
    log('default', await sum(), 'save disabled', await cd.getByRole('button', { name: 'Lưu', exact: true }).isDisabled());
    for (const v of ['', '0', '-5', '0.3', '1', '500', '1000', '12.345']) { await s.fill(v); log('stack', JSON.stringify(v), 'shown', await s.inputValue(), await errs(p)); }
    await s.click(); await s.press('Control+a'); await s.press('Backspace'); await p.keyboard.type('7.5'); log('typed 7.5 after clearing, shown:', await s.inputValue());
    await s.fill('15');
  });
  await bug('name', async () => {
    await cd.getByLabel('Tên bài').fill('   '); log('blank name disabled', await cd.getByRole('button', { name: 'Lưu', exact: true }).isDisabled());
    await cd.getByLabel('Tên bài').fill('Bài <b>1</b> 🂡');
  });
  await bug('hero/villain', async () => {
    await cd.getByLabel('Số người').selectOption('6');
    await cd.getByRole('radio', { name: 'Bạn ngồi BB' }).check(); log('BB hero villain', await before().locator('option:checked').textContent());
    await before().selectOption('0'); log('UTG shove', await sum());
    await cd.getByRole('radio', { name: 'Bạn ngồi CO' }).check(); log('CO', await before().locator('option:checked').textContent());
    await cd.getByRole('radio', { name: 'Bạn ngồi UTG' }).check(); log('UTG hero', await before().locator('option:checked').textContent(), await errs(p));
    await cd.getByRole('radio', { name: 'Bạn ngồi BB' }).check(); await before().selectOption('0');
    await cd.getByLabel('Số người').selectOption('5'); log('BB vs UTG 6->5 seats:', await before().locator('option:checked').textContent(), await errs(p));
    await cd.getByLabel('Số người').selectOption('2'); log('2 seats', await cd.locator('.cd-seat').allTextContents(), await errs(p));
    await cd.getByLabel('Số người').selectOption('9'); log('9 seats', await cd.locator('.cd-seat label:first-child').allTextContents(), await errs(p));
  });
  await bug('stages', async () => {
    await cd.getByRole('radio', { name: 'Bạn ngồi BTN' }).check();
    for (const n of ['2', '9']) { await cd.getByLabel('Số người').selectOption(n); await cd.getByRole('radio', { name: n === '2' ? 'Bạn ngồi SB' : 'Bạn ngồi BTN' }).check(); await before().selectOption('fold');
      for (const o of await cd.getByLabel('Giai đoạn bài').locator('option').evaluateAll((x) => x.map((y) => y.value))) {
        await cd.getByLabel('Giai đoạn bài').selectOption(o);
        const nums = cd.locator('fieldset').last().locator('input[type=number]');
        log(n, o, 'left', await nums.nth(0).inputValue(), 'avg', await nums.nth(1).inputValue(), await errs(p));
      } }
    const nums = cd.locator('fieldset').last().locator('input[type=number]');
    for (const v of ['', '1', '8', '9', '10.5', '99999999']) { await nums.nth(0).fill(v); log('left', JSON.stringify(v), await errs(p)); }
    await nums.nth(0).fill('20'); for (const v of ['', '0', '9999']) { await nums.nth(1).fill(v); log('avg', JSON.stringify(v), await errs(p)); }
    await nums.nth(1).fill('25');
  });
  await bug('bounty', async () => {
    const pko = cd.getByRole('checkbox', { name: 'PKO (bounty)' }); log('pko present', await pko.count());
    await cd.getByRole('checkbox', { name: 'Nhập bounty từng ghế' }).check();
    const x = cd.getByLabel('Bounty BTN'); log('bounty default', await x.inputValue());
    for (const v of ['', '0', '-1', '0.1', '5000', '3']) { await x.fill(v); log('bounty', JSON.stringify(v), await errs(p)); }
    await pko.uncheck(); log('pko off', await errs(p), await sum()); await pko.check(); log('bounty kept', await x.inputValue());
  });
  await bug('hands', async () => {
    const h = cd.getByLabel('Chỉ chia các tay');
    for (const v of ['zz', 'AA:0', ' ', 'AKs-ATs, 22-55', 'KA', 'a2S+', 'x'.repeat(2000), 'AA, 72o']) { await h.fill(v); log('hands', v.slice(0, 20), await errs(p)); }
  });
  await bug('play', async () => {
    await cd.getByLabel('Giai đoạn bài').selectOption('mid');
    await cd.getByRole('button', { name: 'Lưu và chơi' }).click(); const h = await hand(p); log('9-seat PKO play', h); if (h.prompt) { await answer(p); log('session', (await p.locator('.dr-session').textContent()).slice(0, 90)); }
  });
  log('errors', b.errors); await b.browser.close();
})();
