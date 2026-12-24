// T-9 tester: edit / delete / duplicate names, "Dung thiet lap giai hien tai", running drill edited or deleted, positions kept after a table size change.
const { boot, SETTINGS, settingsKey, openCd, hand, answer, errs, log } = require('./tester-lib.cjs');
(async () => {
  const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.satellite) }); const p = await b.newPage(); let cd = await openCd(p);
  const items = async () => cd.locator('.cd-list > li').evaluateAll((x) => x.map((y) => y.querySelector('b').textContent + ' // ' + y.querySelector('p').textContent));
  const mk = async (name, stack) => { await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill(name); await cd.getByLabel('Stack BTN (bb)').fill(stack); await cd.getByLabel('Giai đoạn bài').selectOption('mid'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); await cd.locator('.cd-list').waitFor(); };
  const step = async (n, f) => { try { await f(); } catch (e) { log('EXC', n, e.message.split('\n')[0]); } };
  await mk('Dup', '8'); await mk('Dup', '9'); log('dups', await items());
  await step('edit second', async () => { await cd.getByRole('button', { name: 'Sửa bài Dup' }).nth(1).click(); log('edit stack', await cd.getByLabel('Stack BTN (bb)').inputValue()); await cd.getByLabel('Tên bài').fill('Old8'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); await cd.locator('.cd-list').waitFor(); log('after edit', await items(), await cd.locator('.ok').textContent()); });
  await step('cancel edit', async () => { await cd.getByRole('button', { name: 'Sửa bài Dup' }).click(); await cd.getByLabel('Tên bài').fill('zzz'); await cd.getByRole('button', { name: 'Huỷ' }).click(); log('cancel', await items()); });
  // running drill edited
  await step('edit running', async () => {
    await cd.getByRole('button', { name: 'Chơi bài Dup' }).click(); await hand(p); await answer(p); cd = await openCd(p);
    await cd.getByRole('button', { name: 'Sửa bài Dup' }).click(); await cd.getByLabel('Tên bài').fill('Dup-new'); await cd.getByLabel('Stack BTN (bb)').fill('6'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); await cd.locator('.cd-list').waitFor();
    await p.locator('.dr-actions .primary').click(); const h = await hand(p); log('still running', await p.locator('.dr-custom').textContent(), h.prompt); await answer(p);
    await cd.getByRole('button', { name: 'Chơi bài Dup-new' }).click(); const g = await hand(p); log('replayed edited', g.prompt, (await p.locator('.dr-session').innerText()).match(/Quyết định: \d+/)?.[0]); await answer(p);
    cd = await openCd(p); await cd.getByRole('button', { name: 'Xoá bài Dup-new' }).click(); log('confirm focus', await p.evaluate(() => document.activeElement.textContent)); await cd.getByRole('button', { name: 'Giữ lại' }).click(); log('kept', (await items()).length); await cd.getByRole('button', { name: 'Xoá bài Dup-new' }).click(); await cd.getByRole('button', { name: 'Xoá hẳn' }).click(); log('deleted while running', await items(), 'focus', await p.evaluate(() => document.activeElement.tagName));
    await p.locator('.dr-actions .primary').click(); log('next after delete', (await hand(p)).prompt); await answer(p); await p.getByRole('button', { name: 'Thoát bài' }).click();
  });
  await step('custom session on satellite, then replay after another settings', async () => {
    await p.waitForTimeout(1200); await b.seed({ [settingsKey]: JSON.stringify(SETTINGS.pko) }); await p.reload(); cd = await openCd(p); log('reloaded', await items());
    await cd.getByRole('button', { name: 'Sửa bài Old8' }).click(); log('before', await cd.locator('.cd-form > p').first().textContent());
    await cd.getByRole('button', { name: 'Dùng thiết lập giải hiện tại' }).click(); log('after', await cd.locator('.cd-form > p').first().textContent(), 'PKO box', await cd.getByRole('checkbox', { name: 'PKO (bounty)' }).isChecked(), 'button left', await cd.getByRole('button', { name: 'Dùng thiết lập giải hiện tại' }).count(), await errs(p), await cd.locator('.cd-form > p.small').last().textContent());
    await cd.getByRole('button', { name: 'Huỷ' }).click(); log('unsaved', await items());
  });
  await step('positions', async () => {
    await cd.getByRole('button', { name: 'Lưu cấu hình hiện tại' }).click(); await cd.getByLabel('Tên bài').fill('Pos'); await cd.getByLabel('Số ghế').selectOption('9');
    await cd.locator('.cd-pos').getByLabel('UTG+1', { exact: true }).check(); await cd.getByLabel('Số ghế').selectOption('6'); log('9->6 only UTG+1', await errs(p), 'checked', await cd.locator('.cd-pos input:checked').count());
    await cd.getByLabel('Số ghế').selectOption('9'); await cd.locator('.cd-pos').getByLabel('BTN', { exact: true }).check(); await cd.getByLabel('Số ghế').selectOption('6'); log('9->6 UTG+1+BTN', await errs(p), await cd.locator('.cd-form > p.small').last().textContent());
    await cd.locator('.cd-pos').getByLabel('BTN', { exact: true }).uncheck(); log('after toggle', await cd.locator('.cd-form > p.small').last().textContent());
    await cd.locator('.cd-pos').getByLabel('BB', { exact: true }).check(); await cd.getByLabel('Gặp shove').uncheck().catch((e) => log('call box?', e.message.split('\n')[0])); log('BB+open only', await errs(p));
    await cd.getByRole('button', { name: 'Huỷ' }).click();
  });
  await step('table mode', async () => {
    await p.getByLabel('Bàn', { exact: true }).first().selectOption('table'); await cd.getByRole('button', { name: 'Lưu cấu hình hiện tại' }).click(); await cd.getByLabel('Tên bài').fill('T'); await p.waitForTimeout(400); log('table no stacks', await errs(p), await cd.locator('.cd-form').innerText());
  });
  log('errors', b.errors); await b.browser.close();
})().catch((e) => { console.log('FATAL', e.message); process.exit(1); });
