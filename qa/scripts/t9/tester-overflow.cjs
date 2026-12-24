// T-9 tester: which T-9 elements overflow a phone, vs the page without the panel; delete with blocked storage reappears; link name overflow.
const { boot, BASE, SETTINGS, settingsKey, openCd, hand, log } = require('./tester-lib.cjs');
(async () => {
  const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.pko) }); const p = await b.newPage();
  const m = () => p.evaluate(() => ({ sw: document.documentElement.scrollWidth, over: [...document.querySelectorAll('main *, .drill *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.tagName + '.' + e.className).slice(0, 6) }));
  for (const w of [360, 375, 390]) {
    await p.setViewportSize({ width: w, height: 800 }); await p.reload(); await p.locator('.dr-start').waitFor(); log(w, 'no panel', await m());
    const cd = await openCd(p); await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); log(w, 'builder', await m());
    await cd.getByLabel('Số người').selectOption('9'); await cd.getByRole('checkbox', { name: 'Nhập bounty từng ghế' }).check(); log(w, '9 seats + bounties', await m());
    await cd.getByRole('checkbox', { name: 'Nhập bounty từng ghế' }).uncheck(); await cd.getByRole('radio', { name: 'Bạn ngồi BB' }).check(); await cd.getByLabel('Trước bạn').selectOption('0'); log(w, '9 seats, BB vs UTG', await m());
    await cd.getByLabel('Chỉ chia các tay').fill('22+,A2s+,K2s+,Q2s+,J7s+,T7s+,97s+,87s,A2o+,K9o+,Q9o+,J9o+,xx'); log(w, 'typo in spaceless range', await m(), (await cd.locator('.cd-form > .error').allTextContents()));
    await cd.getByRole('button', { name: 'Huỷ' }).click();
  }
  const cd = await openCd(p); await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill('BB_vs_BTN_shove_10bb_bubble_satellite_GG_100_seats_v2'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); await cd.locator('.cd-list').waitFor(); log(390, 'one-word 54-char name', await m());
  await cd.getByRole('button', { name: /^Chia sẻ/ }).click(); const url = await cd.getByLabel('Link chia sẻ').inputValue(); await p.goto('about:blank'); await p.goto(url); await p.locator('.cd-shared').waitFor(); log(390, 'recipient of that link', await m());
  await p.locator('.cd-shared').getByRole('button', { name: 'Bỏ qua' }).click();
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; }); await cd.getByRole('button', { name: /^Xoá bài/ }).click(); await cd.getByRole('button', { name: 'Xoá hẳn' }).click(); log('blocked delete, rows', await cd.locator('.cd-list > li').count(), 'alert', await cd.locator('[role=alert]').count()); await p.reload(); await openCd(p); await cd.locator('.cd-list > li').first().waitFor(); log('after reload', await cd.locator('.cd-list > li').count());
  log('errors', b.errors); await b.browser.close();
})().catch((e) => { console.log('FATAL', e.message); process.exit(1); });
