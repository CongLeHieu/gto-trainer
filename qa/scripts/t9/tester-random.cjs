// T-9 tester: saved random-table drill with position + hand filters; run isolation, level, session, report, replay, tab switches.
const { boot, SETTINGS, settingsKey, openCd, hand, answer, errs, log } = require('./tester-lib.cjs');
const RANK = 'AKQJT98765432';
const cls = (c) => { const r = c.map((x) => x.replace('10', 'T')[0]).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b)); const s = c.map((x) => x.slice(-1)); return r[0] === r[1] ? r.join('') : r.join('') + (/[♠♥♦♣]/.test(s[0]) && s[0] === s[1] ? 's' : 'o'); };
(async () => {
  const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.freezeout) }); const p = await b.newPage();
  const lvl = () => p.evaluate(() => localStorage.getItem('gto.drillLevel:anon'));
  const session = async () => (await p.locator('.dr-session').innerText()).replace(/\s+/g, ' ').slice(0, 170);
  // normal drill, 2 answers at the level
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click(); for (let i = 0; i < 2; i++) { await hand(p); await answer(p); if (i < 1) await p.locator('.dr-actions .primary').click(); }
  log('normal', await session()); await p.waitForTimeout(1300); const l0 = await lvl(); log('level', l0);
  const cd = await openCd(p); await cd.getByRole('button', { name: 'Lưu cấu hình hiện tại' }).click();
  await cd.getByLabel('Tên bài').fill('Rand'); await cd.getByLabel('Chỉ chia các tay').fill('22-55, A2s-A5s, KJo:0.1');
  for (const l of ['BTN', 'SB']) await cd.locator('.cd-pos').getByLabel(l, { exact: true }).check();
  log('form', await errs(p), await cd.locator('.cd-form > p.small').last().textContent());
  // open form survives a tab switch
  await p.locator('nav button', { hasText: 'Ranges' }).click(); await p.locator('nav button', { hasText: 'Trainer' }).click();
  log('after tab switch name=', await cd.getByLabel('Tên bài').inputValue(), 'BTN', await cd.locator('.cd-pos').getByLabel('BTN', { exact: true }).isChecked(), 'panel height ok');
  await cd.getByRole('button', { name: 'Lưu và chơi' }).click();
  const seen = {}; let bad = 0;
  for (let i = 0; i < 25; i++) { const h = await hand(p); if (h.err) { log('ERR', h.err); break; } const c = cls(h.cards); if (!i) log('first', h.prompt, h.cards, c); if (!['BTN', 'SB'].includes(h.hero) || !['22','33','44','55','A2','A3','A4','A5','KJ'].includes(c.slice(0, 2))) { bad++; log('BAD', h.hero, c); } seen[`${h.hero}/${c}`] = (seen[`${h.hero}/${c}`] ?? 0) + 1; await answer(p, i % 2 ? 'f' : 'p'); if (i < 24) await p.locator('.dr-actions .primary').click(); }
  log('25 hands bad=', bad, seen);
  log('custom session', await session()); await p.waitForTimeout(1300); log('level unchanged', (await lvl()) === l0);
  await p.getByRole('button', { name: 'Báo cáo phiên' }).click(); await p.locator('.dr-report h3').waitFor(); log('report', await p.locator('.dr-report h3').textContent());
  await p.getByRole('button', { name: 'Thoát bài' }).click(); log('after quit start label', await p.locator('.dr-start').textContent(), 'spots', await p.locator('.dr-spot').count());
  const rb = p.locator('.dr-report button.primary'); log('replay btn', await rb.textContent(), await rb.isDisabled());
  await rb.click(); const h = await hand(p); log('replay', await p.locator('.dr-replay-banner').textContent(), h.prompt, 'changed-warn', await p.getByText('Thiết lập giải đã đổi').count(), 'custom label', await p.locator('.dr-custom').count());
  await answer(p);
  await p.getByRole('button', { name: 'Thoát bài' }).click();
  await p.locator('.dr-start').click(); const n = await hand(p); await answer(p); await p.waitForTimeout(1300); log('normal again', await session(), 'level counts', (await lvl()) !== l0, await p.locator('.dr-custom').count(), n.sum);
  // history session of the custom drill -> replay from there (run is the normal drill)
  await p.locator('.dr-history button', { hasText: 'Báo cáo' }).nth(1).click(); await p.locator('.dr-report h3').waitFor(); log('ended report', await p.locator('.dr-report h3').textContent(), await p.locator('.dr-report button.primary').textContent());
  log('errors', b.errors); await b.browser.close();
})().catch((e) => { console.log('FATAL', e.message); process.exit(1); });
