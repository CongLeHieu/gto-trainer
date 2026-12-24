// T-9 tester: damaged / hostile links, hashchange in an open tab on another app tab, re-opening, two browser tabs saving, storage full.
const { boot, BASE, SETTINGS, settingsKey, openCd, hand, answer, errs, log } = require('./tester-lib.cjs');
const enc = (o) => '#bai=' + Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
(async () => {
  const b = await boot({ [settingsKey]: JSON.stringify(SETTINGS.pko) }); const p = await b.newPage(); let cd = await openCd(p);
  await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill('Link <img src=x onerror=alert(1)> ệ🂡'); await cd.getByLabel('Ghi chú').fill('ghi chú'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click();
  await cd.getByRole('button', { name: /^Chia sẻ/ }).click(); const url = await cd.getByLabel('Link chia sẻ').inputValue(); const hash = url.slice(url.indexOf('#')); log('url len', url.length);
  const good = JSON.parse(Buffer.from(hash.slice(5), 'base64url').toString());
  const mod = (f) => { const x = structuredClone(good); f(x); return enc(x); };
  const cases = { truncated: hash.slice(0, -20), empty: '#bai=', garbage: '#bai=%%%', notjson: enc('hello'), array: enc([]), null: enc('null'), future: mod((x) => { x.v = 2; }), futureSettings: mod((x) => { x.settings.v = 99; }), noname: mod((x) => { x.name = ' '; }), badVillain: mod((x) => { x.config.nodes = ['call']; x.config.villain = 8; }), nanStack: mod((x) => { x.settings.settings.stacks[0] = 'a'; }), proto: mod((x) => { x.settings.settings.payoutPreset = '__proto__'; }), badHands: mod((x) => { x.config.hands = 'zz'; }), hugeName: mod((x) => { x.name = 'A\u202E' + 'w'.repeat(5000); }), extra: mod((x) => { x.evil = 1; x.config.zzz = 1; }), padded: hash + '=', trailingText: hash + '.', percent: '#bai%3D' + hash.slice(5), good: hash };
  for (const [k, h] of Object.entries(cases)) { const q = await b.newPage(BASE + h); try { const s = q.locator('.cd-shared'); await s.waitFor({ timeout: 3500 }); log(k, '=>', (await s.innerText()).replace(/\s+/g, ' ').slice(0, 130), '| hash left', new URL(q.url()).hash.length); } catch { log(k, '=> NO PANEL', q.url().slice(0, 60)); } await q.close(); }
  // open tab on other app tabs / other trainer view, form open
  for (const t of ['Ranges', 'Equity']) { await p.locator('nav button', { hasText: t }).first().click(); await p.evaluate((h) => { location.hash = h; }, hash); await p.locator('.cd-shared').waitFor({ timeout: 5000 }); log('hashchange on', t, 'shown', await p.locator('nav button[aria-current], nav button.active').first().textContent(), 'url', p.url()); await p.locator('.cd-shared').getByRole('button', { name: 'Bỏ qua' }).click(); }
  await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill('draft form'); await p.evaluate((h) => { location.hash = h; }, hash); await p.locator('.cd-shared').waitFor(); log('form kept with link', await cd.getByLabel('Tên bài').inputValue());
  await p.locator('.cd-shared').getByRole('button', { name: 'Lưu vào bài của tôi' }).click(); await p.locator('.cd-shared').waitFor({ state: 'detached' }); log('saved from link; form still', await cd.getByLabel('Tên bài').inputValue(), await cd.locator('.ok').allTextContents()); await cd.getByRole('button', { name: 'Huỷ' }).click(); log('count', await cd.locator('.cd-list > li').count());
  // play link while another drill's hand is on screen, then same link again
  await p.evaluate((h) => { location.hash = h; }, hash); await p.locator('.cd-shared').getByRole('button', { name: 'Chơi ngay' }).click(); let h = await hand(p); log('link play', h.prompt, h.err); await answer(p);
  await p.locator('nav button', { hasText: 'Ranges' }).first().click(); await p.evaluate((x) => { location.hash = x; }, hash); await p.waitForTimeout(600); log('same pending link again: panel', await p.locator('.cd-shared').count(), 'hand kept', await p.locator('.dr-spot').count());
  await p.evaluate(() => { location.hash = '#bai=xx'; }); await p.waitForTimeout(400); log('bad link after good', (await p.locator('.cd-shared').innerText()).replace(/\s+/g, ' ')); await p.locator('.cd-shared').getByRole('button').click();
  // two browser tabs
  const q = await b.newPage(); const cq = await openCd(q); const count = (c) => c.locator('.cd-list > li').count(); cd = await openCd(p); log('tabs', await count(cd), await count(cq));
  const mk = async (c, n) => { await c.getByRole('button', { name: 'Tạo tình huống' }).click(); await c.getByLabel('Tên bài').fill(n); await c.getByRole('button', { name: 'Lưu', exact: true }).click(); await c.locator('.cd-list').waitFor(); };
  await mk(cd, 'fromP'); await mk(cq, 'fromQ'); await mk(cd, 'fromP2'); log('P', await cd.locator('.cd-list b').allTextContents(), 'Q (stale until action)', await cq.locator('.cd-list b').allTextContents());
  await cq.getByRole('button', { name: 'Xoá bài fromQ' }).click(); await cq.getByRole('button', { name: 'Xoá hẳn' }).click(); log('Q after delete', await cq.locator('.cd-list b').allTextContents());
  await cd.getByRole('button', { name: 'Sửa bài fromQ' }).click(); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); await cd.locator('.cd-list').waitFor(); log('P edits drill deleted in Q', await cd.locator('.cd-list b').allTextContents());
  // storage failure and damaged storage
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; });
  await cd.getByRole('button', { name: 'Tạo tình huống' }).click(); await cd.getByLabel('Tên bài').fill('nofit'); await cd.getByRole('button', { name: 'Lưu', exact: true }).click(); log('quota', await cd.locator('[role=alert]').allTextContents(), 'form kept', await cd.locator('.cd-form').count()); await cd.getByRole('button', { name: 'Huỷ' }).click();
  await cd.getByRole('button', { name: 'Xoá bài fromP', exact: true }).click(); await cd.getByRole('button', { name: 'Xoá hẳn' }).click(); log('delete with blocked storage', await cd.locator('.cd-list b').allTextContents(), await cd.locator('[role=alert]').allTextContents());
  await b.seed({ 'gto.customDrills:anon': '{bad' }); const r = await b.newPage(); const cr = await openCd(r); log('damaged storage', await cr.locator('.cd-list > li').count());
  log('errors', b.errors); await b.browser.close();
})().catch((e) => { console.log('FATAL', e.message); process.exit(1); });
