// Player lookups: the bot game's own setup (9-max, open 2.2bb), then uneven stacks.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(8000); p.on('dialog', d => { console.log('dialog', d.message()); d.accept(); });
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  const dir = __dirname + '/../reports/cold-calls/player-bots/';
  const busy = async () => { const t = Date.now(); await p.waitForTimeout(600); await p.waitForFunction(() => !document.querySelector('[aria-busy=true]') && !/Đang giải/.test(document.body.innerText), null, { timeout: 240000 }).catch(() => console.log('STILL BUSY')); return Date.now() - t; };
  const show = async (h) => { console.log(h, '\n' + (await p.locator('main').innerText()).split('\n').filter(l => l.trim() && !/^[AKQJT2-9]{2}[so]?$/.test(l.trim())).slice(3).join(' ~ ').slice(0, 3200)); };
  const hand = async (h) => { await p.getByText(h, { exact: true }).first().click(); await p.waitForTimeout(300); };
  try {
    await p.goto('http://localhost:4178');
    await p.getByRole('button', { name: 'Tra cứu' }).first().click();
    await p.getByRole('button', { name: 'Preflop 15–60bb' }).click();
    await p.getByRole('button', { name: 'Thiết lập giải' }).first().click();
    await p.getByLabel('Số ghế mỗi bàn').selectOption({ label: '9-max' });
    await p.getByLabel('Open size').fill('2.2');
    await p.getByRole('button', { name: 'Lưu', exact: true }).click();
    console.log('ms', await busy());
    await p.getByText('SB limp (4').click(); await p.getByText('SB limp, gặp raise').click(); console.log('ms', await busy());
    await hand('66'); await show('LOOKUP 1');
    await p.getByRole('button', { name: 'Nhập stack từng ghế' }).click(); await p.waitForTimeout(400);
    await p.getByLabel('Stack từng ghế (bb', { exact: false }).first().fill('40, 25, 18, 3, 32, 27, 22, 50, 30');
    await p.waitForTimeout(400);
    console.log('PANEL', (await p.locator('[role=dialog]').innerText()).split('\n').slice(-16).join(' ~ '));
    await p.screenshot({ path: dir + '12-stacks.png' });
    await p.getByRole('button', { name: 'Lưu', exact: true }).click();
    await p.waitForTimeout(500); await show('AFTER SAVE');
    await p.getByText('Stack từng ghế (thiết lập giải)').click().catch(e => console.log('radio', e.message.slice(0, 100)));
    console.log('solve ms', await busy()); await show('UNEVEN');
    const pick = async (hero, opener) => { await p.getByLabel('Vị trí hero').selectOption({ label: hero }); await busy(); if (opener) { await p.locator('main').getByRole('combobox', { name: 'Người open' }).selectOption({ label: opener }); await busy(); } };
    const brief = async (h) => { const t = (await p.locator('main').innerText()).split('\n').filter(l => l.trim() && !/^[AKQJT2-9]{2}[so]?$/.test(l.trim())); console.log('##', h, '\n' + t.slice(t.findIndex(l => /chipEV\)/.test(l)) + 1).join(' ~ ').slice(0, 1200)); };
    await p.getByText('Open (RFI)', { exact: true }).click(); await busy(); await pick('UTG'); await hand('A6s'); await brief('UTG 3bb opens');
    await p.screenshot({ path: dir + '13-utg-3bb.png', fullPage: true });
    await p.getByText('Gặp open raise', { exact: true }).click(); await busy(); await pick('BB', 'UTG'); await hand('A6s').catch(() => (async () => { console.log('NO GRID ' + (await p.locator('main').innerText()).slice(-420).replace(/\n+/g, ' ~ ')); await p.screenshot({ path: dir + '14-3bb-raise.png' }); })()); await brief('BB 18 vs UTG 3bb raise');
    await p.getByText('Gặp open shove', { exact: true }).click(); await busy(); await pick('BB', 'UTG'); await hand('A6s').catch(() => (async () => { console.log('NO GRID ' + (await p.locator('main').innerText()).slice(-420).replace(/\n+/g, ' ~ ')); await p.screenshot({ path: dir + '14-3bb-raise.png' }); })()); await brief('BB vs UTG 3bb shove');
    await p.getByText('Mọi người cùng stack').click(); await p.getByRole('button', { name: '30', exact: true }).click(); await busy();
    await p.getByText('Gặp open raise', { exact: true }).click(); await busy(); await pick('BB', 'CO'); await hand('A6s'); await brief('EVEN 30 BB vs CO');
  } catch (e) { console.log('ERR', e.message.slice(0, 400)); await p.screenshot({ path: dir + 'err.png' }); }
  await b.close();
})();
