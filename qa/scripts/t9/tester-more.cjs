// T-9 tester: position filters across events / stages, cancel + resume, RNG + timebank with a hand filter, table drill, replay of an ended custom session under other settings, phone overflow, F key on a form control.
const { boot, BASE, SETTINGS, settingsKey, openCd, hand, answer, errs, log } = require('./tester-lib.cjs');
const part = {
  async pos(ev) {
    const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS[ev]) }); const p = await b.newPage();
    for (const [st, pos, node, hands] of [['bubble', 'BB', 'Gặp shove', 'A2o-A9o'], ['bubble', 'UTG', 'Open shove', '22+'], ['finalTable', 'CO', 'Open shove', 'K2s+'], ['early', 'SB', 'Gặp shove', '']]) {
      try {
        const cd = await openCd(p); await cd.getByRole('button', { name: 'Lưu cấu hình hiện tại' }).click(); await cd.getByLabel('Tên bài').fill(`${st} ${pos}`);
        await cd.getByLabel('Giai đoạn', { exact: true }).selectOption(st).catch(async () => log(ev, 'stage options', await cd.getByLabel('Giai đoạn', { exact: true }).locator('option').evaluateAll((x) => x.map((y) => y.value))));
        await cd.locator('.cd-pos').getByLabel(pos, { exact: true }).check(); const other = node === 'Gặp shove' ? 'Open shove' : 'Gặp shove'; await cd.getByRole('checkbox', { name: new RegExp(other) }).uncheck(); await cd.getByLabel('Chỉ chia các tay').fill(hands);
        const e = await errs(p); if (e.length) { log(ev, st, pos, 'FORM', e); await cd.getByRole('button', { name: 'Huỷ' }).click(); continue; }
        await cd.getByRole('button', { name: 'Lưu và chơi' }).click(); const got = [];
        for (let i = 0; i < 4; i++) { const h = await hand(p, null, 30000); if (h.err) { got.push('ERR ' + h.err); break; } got.push(`${h.hero}(${h.seats.length}) ${h.cards.join('')} ${/call hay/.test(h.prompt) ? 'call' : 'open'}`); await answer(p); await p.locator('.dr-actions .primary').click(); }
        log(ev, st, pos, node, got);
      } catch (e) { log(ev, st, pos, 'EXC', e.message.split('\n')[0]); await p.reload(); }
    }
    log(ev, 'errors', b.errors); await b.browser.close();
  },
  async replay() {
    const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.pko) }); const p = await b.newPage(); let cd = await openCd(p);
    const link = async (name, f) => { cd = await openCd(p); await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill(name); await f(cd); await cd.getByRole('button', { name: 'Lưu và chơi' }).click(); await hand(p); };
    await link('HU no pko', async (cd) => { await cd.getByLabel('Số người').selectOption('2'); await cd.getByRole('radio', { name: 'Bạn ngồi SB' }).check(); await cd.getByRole('checkbox', { name: 'PKO (bounty)' }).uncheck(); await cd.getByLabel('Chỉ chia các tay').fill('AA'); });
    for (let i = 0; i < 3; i++) { await answer(p); await p.locator('.dr-actions .primary').click(); await hand(p); }
    await p.getByRole('button', { name: 'Báo cáo phiên' }).click(); await p.locator('.dr-report button.primary').click(); const h = await hand(p); log('replay while running', await p.locator('.dr-replay-banner').textContent(), h.sum);
    await answer(p);
    await p.getByRole('button', { name: 'Thoát bài' }).click();
    await p.locator('.dr-start').click(); await hand(p);
    await p.locator('.dr-history button', { hasText: 'Báo cáo' }).first().click(); await p.locator('.dr-report h3').waitFor(); const r = p.locator('.dr-report button.primary'); log('ended custom report:', (await p.locator('.dr-report').innerText()).replace(/\s+/g, ' ').slice(-420));
    if (await r.count()) { await r.click(); const g = await hand(p); log('replay of ended', g.sum, '|', g.prompt, 'warn', await p.locator('.dr-spot .warn').allTextContents(), 'custom', await p.locator('.dr-custom').count()); }
    log('errors', b.errors); await b.browser.close();
  },
  async phone() {
    const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.pko) }); const p = await b.newPage(); await p.setViewportSize({ width: 360, height: 740 }); const cd = await openCd(p);
    const w = () => p.evaluate(() => document.documentElement.scrollWidth);
    await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Số người').selectOption('9'); await cd.getByRole('checkbox', { name: 'Nhập bounty từng ghế' }).check(); log('phone 360 builder width', await w());
    await p.screenshot({ path: '/tmp/t9-phone.png', fullPage: true });
    await cd.getByLabel('Chỉ chia các tay').fill('x'.repeat(1400)); log('long bad hands width', await w()); await cd.getByLabel('Chỉ chia các tay').fill('');
    await cd.getByLabel('Tên bài').fill('w'.repeat(60)); await cd.getByLabel('Ghi chú').fill('m'.repeat(300)); await cd.getByLabel('Stack BTN (bb)').fill('6'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); await cd.locator('.cd-list').waitFor(); log('long name list width', await w());
    await cd.getByRole('button', { name: /^Chia sẻ/ }).click(); await cd.getByLabel('Link chia sẻ').waitFor(); log('link width', await w());
    await cd.getByRole('button', { name: /^Chơi bài/ }).click(); const h = await hand(p); log('running width', await w(), h.prompt ?? h.err);
    await p.setViewportSize({ width: 1200, height: 800 }); const c2 = await openCd(p); await c2.getByRole('button', { name: 'Tạo tình huống' }).click(); await c2.getByRole('radio', { name: 'Bạn ngồi SB' }).check(); await p.keyboard.press('f'); await p.waitForTimeout(300); log('F on a form radio answers the hand:', await p.locator('.dr-actions .primary').count());
    log('errors', b.errors); await b.browser.close();
  },
  async rng() {
    const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.freezeout) }); const p = await b.newPage();
    await p.getByLabel('Độ khó').selectOption('custom'); await p.locator('.dr-config summary').first().click(); await p.waitForTimeout(500);
    log('mode controls', await p.locator('.dr-config').innerText().then((x) => x.split('\n').filter((y) => /RNG|giây|Tốc|Timebank/i.test(y))));
    for (const x of await p.locator('.dr-config input[type=checkbox]').all()) { const t = await x.evaluate((e) => e.closest('label')?.textContent); if (/RNG/.test(t ?? '')) await x.check(); }
    const cd = await openCd(p); await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill('rng'); await cd.getByLabel('Chỉ chia các tay').fill('Q9o'); await cd.getByRole('button', { name: 'Lưu và chơi' }).click();
    await p.waitForTimeout(100); const c = p.getByRole('button', { name: 'Huỷ', exact: true }); if (await c.count()) { await c.click().catch(() => {}); if (await p.getByRole('button', { name: 'Thử lại' }).count()) { log('cancelled, label', await p.locator('.dr-custom').count()); await p.getByRole('button', { name: 'Thử lại' }).click(); await p.waitForFunction(() => document.querySelector('.dr-prompt')); } }
    for (let i = 0; i < 3; i++) { const h = await hand(p); log('rng hand', h.cards, await p.locator('.dr-rng').count(), 'label', await p.locator('.dr-custom').count()); await answer(p); await p.locator('.dr-actions .primary').click(); }
    log('errors', b.errors); await b.browser.close();
  },
};
Promise.all(process.argv.slice(2).map((a) => { const [n, x] = a.split(':'); return part[n](x).catch((e) => log('FATAL', a, e.message.split('\n')[0])); })).then(() => process.exit(0));
