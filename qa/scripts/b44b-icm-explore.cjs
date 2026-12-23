// B-44b exploratory check of the Preflop Study ICM model. Usage: node qa/scripts/b44b-icm-explore.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const out = [];
const errors = [];
const log = (name, ok, detail = '') => { out.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  const dismiss = page.getByRole('button', { name: 'Đã hiểu' });
  if (await dismiss.count()) await dismiss.first().click().catch(() => {});
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });

  const idle = (t = 180000) => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results') && !document.querySelector('.pfs-results > .warn'), null, { timeout: t });
  const title = async () => ((await page.locator('h3.pf-title').count()) ? ((await page.locator('h3.pf-title').textContent()) || '').trim() : '(no title)');
  const icmRadio = () => page.getByRole('radio', { name: /^ICM/ });
  const chipRadio = () => page.getByRole('radio', { name: 'chipEV', exact: true });
  const offText = async () => ((await page.locator('.pf-model-off').count()) ? (await page.locator('.pf-model-off').textContent()).trim() : '');
  const cmpText = async () => ((await page.locator('.pf-compare').count()) ? (await page.locator('.pf-compare').textContent()).trim() : '');
  const settings = async (fn) => {
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await fn(d);
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
  };
  const field = (d, label) => d.locator('label.field', { hasText: label });
  const waitIcmTitle = async (t = 180000) => { await page.waitForFunction(() => /— ICM/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: t }); await idle(t); };
  const setHero = async (label) => { await page.getByLabel('Vị trí hero').selectOption({ label }); };
  const timeIcm = async (name) => {
    const t0 = Date.now();
    await waitIcmTitle();
    const ms = Date.now() - t0;
    const footer = (await page.locator('.pf-footer').textContent()).trim();
    log(`${name}: ICM answer`, /— ICM/.test(await title()) && (await cmpText()).startsWith('chipEV → ICM'), `${ms}ms | ${await title()} | ${await cmpText()} | ${footer}`);
    return ms;
  };

  // 1. Default settings (8-max, mid): ICM enabled.
  log('default mid 8-max: ICM radio enabled', !(await icmRadio().isDisabled()), await offText());
  await setHero('BTN');
  await idle();
  await icmRadio().check();
  await timeIcm('8-max mid BTN RFI');
  // detail column
  await page.locator('.pf-grid .pf-cell').first().hover();
  log('detail table has chipEV column + "EV ICM (so với fold)"', (await page.locator('.pf-detail thead th').allTextContents()).join('|').includes('chipEV|EV ICM'), (await page.locator('.pf-detail thead th').allTextContents()).join('|'));
  log('moved cells count = number in compare text', true, `${await page.locator('.pf-grid .pf-moved').count()} moved cells`);
  {
    const n = await page.locator('.pf-grid .pf-moved').count();
    const m = /(\d+) loại tay đổi/.exec(await cmpText());
    log('ringed .pf-moved count matches compare text', (m ? +m[1] : 0) === n, `cells ${n} vs text ${m ? m[1] : 0}`);
  }

  // 2. All nodes and heroes in ICM mode (8-max, 25bb).
  const kinds = ['Open (RFI)', 'Gặp open raise', 'Gặp open shove', 'Gặp 3-bet', 'Gặp 3-bet shove', 'Gặp 4-bet', 'Gặp 4-bet shove', 'Gặp 5-bet shove'];
  for (const stack of ['25', '40']) {
    await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: stack, exact: true }).click();
    for (const k of kinds) {
      await page.getByRole('radio', { name: k, exact: true }).check();
      const heroes = await page.getByLabel('Vị trí hero').locator('option').allTextContents();
      for (const h of heroes) {
        await setHero(h);
        const t0 = Date.now();
        try {
          await page.waitForFunction(() => document.querySelector('.pf-missing') || /— ICM/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 180000 });
          await page.waitForFunction(() => document.querySelector('.pf-missing') || (!document.querySelector('.pfs-spot [role=status]') && !document.querySelector('.pfs-results > .warn')), null, { timeout: 180000 });
        } catch (e) { log(`${stack}bb ${k} hero ${h}`, false, 'timeout ' + e.message.slice(0, 80)); continue; }
        const missing = await page.locator('.pf-missing').count();
        const t = await title();
        const c = await cmpText();
        const rare = await page.locator('.st-rare:not(.pf-missing)').count();
        const ok = missing > 0 || (/— ICM/.test(t) && (c.startsWith('chipEV → ICM') || rare > 0));
        log(`${stack}bb ${k} hero ${h}`, ok, `${Date.now() - t0}ms | ${missing ? 'missing: ' + (await page.locator('.pf-missing').textContent()).slice(0, 80) : t + ' | ' + c.slice(0, 160)}`);
      }
    }
    await page.getByRole('radio', { name: 'Open (RFI)', exact: true }).check();
  }
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '25', exact: true }).click();
  await setHero('BTN');

  // 3. Switching model back and forth.
  for (let i = 0; i < 3; i++) {
    await chipRadio().check();
    await page.waitForFunction(() => /— chipEV/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
    const chipHasCmp = await page.locator('.pf-compare').count();
    const chipMoved = await page.locator('.pf-moved').count();
    const chipCol = (await page.locator('.pf-detail thead th').allTextContents()).includes('chipEV');
    await icmRadio().check();
    const t0 = Date.now();
    await waitIcmTitle();
    log(`switch #${i + 1}: chipEV view clean, ICM back (cached)`, chipHasCmp === 0 && chipMoved === 0 && !chipCol && /\(cache\)/.test(await page.locator('.pf-footer').textContent()), `${Date.now() - t0}ms; chip cmp=${chipHasCmp} moved=${chipMoved} col=${chipCol}; footer ${(await page.locator('.pf-footer').textContent()).trim()}`);
  }

  // 4. Stages.
  const stageCmp = {};
  for (const stage of ['Đầu giải (early)', 'Gần bubble', 'Bubble', 'ITM (vừa vào tiền)', 'Bubble bàn cuối (còn 1 bàn + 1 người)', 'Bàn cuối (final table)']) {
    await settings(async (d) => { await field(d, 'Giai đoạn').locator('select').selectOption({ label: stage }); });
    const off = await offText();
    const notice = (await page.locator('.pfs-spot .warn.pf-notice').allTextContents()).join(' | ');
    if (off) { log(`stage ${stage}: ICM`, false, 'disabled: ' + off); continue; }
    const checked = await icmRadio().isChecked();
    await icmRadio().check();
    await timeIcm(`stage ${stage} 8-max BTN RFI (radio still checked=${checked}) notice="${notice}"`);
    stageCmp[stage] = await cmpText();
  }
  // Late-stage notice when chipEV is shown
  await chipRadio().check();
  await page.waitForTimeout(500);
  log('final table + chipEV: notice suggests ICM model', /chọn Mô hình ICM/.test((await page.locator('.pfs-spot .warn.pf-notice').allTextContents()).join(' ')), (await page.locator('.pfs-spot .warn.pf-notice').allTextContents()).join(' | '));
  await icmRadio().check();
  await waitIcmTitle();

  // 5. Table sizes 6 / 9 (final table stage still on: playersLeft may change with table size).
  await settings(async (d) => { await field(d, 'Giai đoạn').locator('select').selectOption({ label: 'Giữa giải (mid)' }); });
  for (const size of ['6', '9']) {
    await settings(async (d) => { await field(d, 'Số ghế mỗi bàn').locator('select').selectOption(size); });
    const off = await offText();
    if (off) { log(`${size}-max: ICM`, false, off); continue; }
    await icmRadio().check();
    await setHero('BTN');
    await timeIcm(`${size}-max mid BTN RFI`);
  }
  // UTG 9-max timing (uncached)
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '30', exact: true }).click();
  await idle().catch(() => {});
  await setHero('UTG');
  await timeIcm('9-max mid UTG RFI 30bb (uncached, timing)');
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '60', exact: true }).click();
  await timeIcm('9-max mid UTG RFI 60bb (uncached, timing)');
  // 9-max final table
  await settings(async (d) => { await field(d, 'Giai đoạn').locator('select').selectOption({ label: 'Bàn cuối (final table)' }); });
  await timeIcm('9-max final table UTG RFI 60bb');

  // 6. Cancel during an ICM solve.
  await settings(async (d) => { await field(d, 'Giai đoạn').locator('select').selectOption({ label: 'Bubble' }); });
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '50', exact: true }).click();
  await setHero('UTG+1');
  try {
    await page.getByRole('status').filter({ hasText: /Đang giải ICM/ }).waitFor({ timeout: 20000 });
    const st = (await page.getByRole('status').filter({ hasText: /Đang giải/ }).first().textContent()).trim();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await page.waitForTimeout(800);
    const giai = await page.getByRole('button', { name: 'Giải', exact: true }).count();
    const stillRunning = await page.locator('.pfs-spot [role=status]').count();
    log('cancel ICM solve: status gone, "Giải" button offered', giai === 1 && stillRunning === 0, `status was "${st}"; Giải=${giai}; running=${stillRunning}; title "${await title().catch(() => '')}"`);
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await timeIcm('re-solve after cancel (UTG+1 bubble 50bb 9-max)');
  } catch (e) { log('cancel ICM solve', false, e.message.slice(0, 200)); }

  // 7. Off-grid stack 27 → ICM disabled with reason; model state when coming back.
  await page.getByLabel('Stack khác (bb)').fill('27');
  await page.getByRole('button', { name: 'Giải 27bb' }).click();
  await page.waitForTimeout(500);
  {
    const off = await offText();
    log('Stack khác 27: ICM disabled with reason', (await icmRadio().isDisabled()) && off.length > 0 && (await chipRadio().isChecked()), off);
    await page.waitForFunction(() => /27bb — chipEV/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 180000 }).catch(() => {});
    log('Stack khác 27: chipEV answer shown', /27bb — chipEV/.test(await title()), await title());
  }
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '25', exact: true }).click();
  await page.waitForTimeout(500);
  log('back to 25bb: model radio state', true, `ICM checked=${await icmRadio().isChecked()}, title "${await title()}"`);

  // 8. Satellite, everyone seated.
  await settings(async (d) => {
    await field(d, 'Loại giải').locator('select').selectOption({ label: 'Satellite' });
    await page.waitForTimeout(200);
    await field(d, 'Số ghế (seat)').locator('input').fill('20');
    await field(d, 'Số người còn lại').locator('input').fill('15');
  });
  {
    const off = await offText();
    log('satellite all seated: ICM disabled with reason', (await icmRadio().isDisabled()) && /đều có ghế/.test(off), off);
    log('satellite reason not duplicated ("ICM không áp dụng" once)', (off.match(/ICM không áp dụng/g) || []).length === 1, off);
    log('satellite: title falls back to chipEV', /— chipEV/.test(await title()), await title());
  }
  // satellite with not everyone seated → ICM available
  await settings(async (d) => { await field(d, 'Số người còn lại').locator('input').fill('25'); });
  {
    const off = await offText();
    log('satellite 25 left / 20 seats: ICM enabled', !(await icmRadio().isDisabled()), off);
    if (!off) { await icmRadio().check(); await timeIcm('satellite bubble 25 left 20 seats 9-max UTG 25bb'); }
  }

  // 9. Off-grid family (BB ante 0.5) → ICM disabled.
  await settings(async (d) => {
    await field(d, 'Loại giải').locator('select').selectOption({ label: 'Freezeout' });
    await field(d, 'Mức ante (bb)').locator('input').fill('0.5');
  });
  log('off-grid family (BB ante 0.5): ICM disabled with reason', await icmRadio().isDisabled(), await offText());

  await page.waitForTimeout(500);
  log('no pageerror / console errors', errors.length === 0, errors.join(' || ').slice(0, 1500));
  await browser.close();
  console.log(`\n${out.filter((r) => r.ok).length}/${out.length} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
