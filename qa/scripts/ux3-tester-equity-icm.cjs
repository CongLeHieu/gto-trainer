// UX-3: the Equity range grid (mouse, keyboard, exact cards, removed players, invalid text) and the ICM buy-in price.
const { run, nav, ready, BASE } = require('./ux3-tester-lib.cjs');
const equity = async (open, o) => { const p = await open(o); await p.goto(BASE); await ready(p); await nav(p, 'Tra cứu', 'Equity'); await p.locator('.grid').waitFor(); return p; };
const cell = (p, h) => p.locator(`.grid [data-h="${h}"]`);
const val = (p, i = 1) => p.locator(`#eq-p${i}`).inputValue();
const heading = (p) => p.locator('.eq-pick').innerText();
const mouse = async (p, h) => { await cell(p, h).scrollIntoViewIfNeeded(); const b = await cell(p, h).boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 }); };
run({
  async drag({ open, rec }) {
    const p = await equity(open); await p.locator('#eq-p1').fill('');
    await mouse(p, 0); await p.mouse.down(); await mouse(p, 3); await p.mouse.up();
    rec('a drag adds AA..AJs', await val(p) === 'AA, AKs, AQs, AJs', await val(p));
    await mouse(p, 1); await p.mouse.down(); await mouse(p, 5); await p.mouse.up();
    rec('a drag that starts on a picked hand removes', await val(p) === 'AA', await val(p));
    await mouse(p, 14); await p.mouse.down(); await mouse(p, 16); const o = await p.locator('.eq-pick').boundingBox(); await p.mouse.move(o.x, o.y); await p.mouse.up(); await mouse(p, 20);
    const v = await val(p); await mouse(p, 24); rec('released outside: hovering does not paint', await val(p) === v, v);
    await mouse(p, 0); await p.mouse.down(); await p.mouse.up(); rec('a click toggles one hand off', !/AA/.test(await val(p)), await val(p));
  },
  async keys({ open, rec }) {
    const p = await equity(open); await p.locator('#eq-p1').fill('');
    await cell(p, 0).focus(); await p.keyboard.press('Space'); rec('Space adds', await val(p) === 'AA', await val(p));
    await p.keyboard.press('Space'); rec('Space again removes', await val(p) === '', await val(p));
    await p.keyboard.press('Enter'); rec('Enter right after a Space adds', await val(p) === 'AA', await val(p));
    await p.locator('#eq-p1').fill(''); await cell(p, 0).focus();
    await p.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); await p.keyboard.up('Shift');
    rec('Shift + 3 separate arrow presses add AA, AKs, AQs, AJs', await val(p) === 'AA, AKs, AQs, AJs', await val(p));
    await p.locator('#eq-p1').fill(''); await cell(p, 0).focus();
    await p.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await p.keyboard.down('ArrowRight'); await p.keyboard.up('ArrowRight'); await p.keyboard.up('Shift');
    rec('Shift + a held arrow adds the same', await val(p) === 'AA, AKs, AQs, AJs', await val(p));
    await p.locator('#eq-p1').fill('AKs'); await cell(p, 0).focus(); await p.keyboard.press('Space');
    const before = await val(p); await cell(p, 1).click(); rec('a mouse click right after Space removes a picked hand', await val(p) === 'AA', { before, after: await val(p) });
  },
  async rows({ open, rec }) {
    const p = await equity(open); const grid = (i) => p.getByRole('button', { name: `Lưới: chọn range của P${i}`, exact: true });
    await grid(1).click(); rec('exact cards row: an empty grid, the text kept', await val(p, 0) === 'AsKs' && /P1: 0\.0%/.test(await heading(p)), await heading(p));
    await cell(p, 0).click(); rec('first hand replaces the exact cards', await val(p, 0) === 'AA', await val(p, 0));
    await grid(2).click();
    for (const bad of ['QQ+, zz', 'AKx', '22-', '💥', 'AsKs,', '100%', 'A'.repeat(5000)]) { await p.locator('#eq-p1').fill(bad); await p.waitForTimeout(30); if (!/P2: /.test(await heading(p))) rec('grid with ' + bad.slice(0, 9), false); }
    await p.locator('#eq-p1').fill('QQ+, zz'); await p.getByRole('button', { name: 'Tính equity' }).click(); await p.locator('.error').waitFor();
    const e = await p.locator('.error').innerText(); await cell(p, 0).click(); await p.waitForTimeout(50);
    rec('invalid text: error on compute, the grid replaces it', await val(p) === 'AA', { e, after: await val(p), staleError: await p.locator('.error').count() });
    await p.getByRole('button', { name: 'Tính equity' }).click(); await p.locator('.eq-bar').first().waitFor(); rec('then computes and clears the error', !(await p.locator('.error').count()));
    await cell(p, 14).click(); rec('an edit drops the result', !(await p.locator('.eq-bar').count()));
    for (const t of ['KK', 'QQ', 'JJ']) { await p.getByRole('button', { name: '+ Người chơi' }).click(); await p.locator('.eq-row input').last().fill(t); }
    await grid(4).click(); await p.getByRole('button', { name: 'Bỏ P2', exact: true }).click(); rec('a player before the open one removed: the grid follows it', /P3: /.test(await heading(p)) && await val(p, 2) === 'QQ' && /0\.5%/.test(await heading(p)), [await heading(p), await val(p, 2)]);
    await p.getByRole('button', { name: 'Bỏ P4', exact: true }).click(); rec('one after it: it stays', /P3: 0\.5/.test(await heading(p)), await heading(p));
    await p.getByRole('button', { name: 'Bỏ P3', exact: true }).click(); rec('the open one removed: the grid closes', !(await p.locator('.grid').count()));
    await grid(2).click(); await p.getByRole('button', { name: 'Chọn tất cả' }).click(); rec('all hands', /100\.0%/.test(await heading(p)), await val(p));
    await p.getByRole('button', { name: 'Tính equity' }).click(); await p.locator('.eq-bar').first().waitFor();
    await p.getByRole('button', { name: 'Xoá hết' }).click(); await p.getByRole('button', { name: 'Tính equity' }).click(); await p.locator('.error').waitFor(); rec('an emptied row: a clear error', /ít nhất 2/.test(await p.locator('.error').innerText()));
    await p.getByRole('button', { name: 'Đóng lưới' }).click(); await nav(p, 'Tra cứu', 'ICM'); await p.goBack(); await ready(p); rec('inputs survive Back', await val(p, 0) === 'AA', await val(p, 0));
  },
  async touch({ open, rec }) {
    const p = await equity(open, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await p.locator('#eq-p1').fill('');
    await cell(p, 0).tap(); await cell(p, 1).tap(); await cell(p, 0).tap(); rec('taps toggle', await val(p) === 'AKs', await val(p));
  },
  async icm({ open, rec }) {
    const p = await open(); await p.goto(BASE); await ready(p); await nav(p, 'Tra cứu', 'ICM'); await p.locator('.icm-seats').waitFor();
    const price = p.getByLabel('Giá buy-in, để xem $EV ra tiền'), left = p.getByLabel('Số người còn lại');
    const seats = () => p.locator('.icm-seats tbody tr:has(input[type=radio])');
    const row = async () => (await p.locator('.icm-seats tbody tr').first().innerText()).replace(/\s+/g, ' '); const head = () => p.locator('.icm-seats thead').innerText();
    await p.waitForFunction(() => /\d%/.test(document.querySelector('.icm-seats tbody tr').innerText.split('\t').slice(3).join()));
    await p.waitForTimeout(1500); const base = await row(); const w0 = await p.evaluate(() => document.documentElement.scrollWidth);
    for (const v of ['0', '-5', '', '0.01', '10', '1e9', '1e308', '99999999999999999999']) {
      await price.fill(v); await p.waitForTimeout(60); const r = await row(), h = await head(), sw = await p.evaluate(() => document.documentElement.scrollWidth);
      const plain = !(Number(v) > 0);
      rec(`price "${v}"`, !/NaN/.test(r) && sw <= Math.max(w0, 1280) && plain === /buy-in/.test(h) && (!plain || r === base), { r, sw });
    }
    await price.fill('10'); const del = p.locator('.icm-seats tbody button');
    while (await seats().count() > 3) await del.last().click();
    await left.fill('3'); await p.getByRole('columnheader', { name: 'Chia theo chip' }).waitFor(); await p.waitForTimeout(1500);
    for (const s of [['20', '20', '20'], ['50', '30', '1']]) {
      for (let i = 0; i < 3; i++) await p.getByLabel(`Stack ghế ${i + 1}`).fill(s[i]);
      await p.waitForTimeout(400); await p.waitForFunction(() => /%/.test(document.querySelector('.icm-seats tbody tr').innerText), null, { timeout: 30000 }).catch(async () => rec('3 left: a result', false, await p.locator('main .error, main .warn').allInnerTexts())); const t = await seats().allInnerTexts();
      console.log('INFO  icm 3 left', s.join('/'), JSON.stringify(t));
      const sums = await seats().evaluateAll((rs) => [5, 6].map((c) => rs.reduce((a, r) => a + Number(r.cells[r.cells.length > 8 ? c : c - 1].innerText.replace(/\./g, '').replace(',', '.')), 0)));
      rec('3 left: ICM and chip chop pay the same total', sums[0] > 0 && Math.abs(sums[0] - sums[1]) <= 3, sums);
    }
    for (const v of ['0', '-5', '1e308']) { await price.fill(v); await p.waitForTimeout(60); const t = (await p.locator('.icm-seats').innerText()).replace(/\s+/g, ' '); rec(`3 left, price ${v}`, !/NaN/.test(t), t.slice(0, 260)); }
    await price.fill('10'); await p.getByLabel('Stack ghế 1').fill('0'); await p.waitForTimeout(500); rec('3 left, a stack of 0: an error, no chop', !/NaN/.test(await p.locator('main').innerText()), (await p.locator('.icm-seats').innerText()));
  },
});
