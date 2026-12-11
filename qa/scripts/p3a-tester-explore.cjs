// P3-1a tester: node picker / selects, push/fold link at 15–20bb, notices, fast switching (stale results), Huỷ while
// queued, settings hero, keyboard. Usage: node qa/scripts/p3a-tester-explore.cjs [baseUrl]
const L = require('./p3a-tester-lib.cjs');
const { rec, info } = L;
(async () => {
  const { browser, page } = await L.open();
  await L.gotoPreflop(page);
  await L.idle(page);
  const hero = (l) => page.getByLabel('Vị trí hero').selectOption({ label: l });
  const opener = (l) => page.getByLabel('Người open').selectOption({ label: l });
  const kind = (k) => page.getByRole('radio', { name: k, exact: true }).check();
  const pfTitle = async () => ((await page.locator('h3.st-title').textContent({ timeout: 60000 })) || '').trim();

  // ---- notices (default GG = 8-max PKO, SB limp) ----
  const notices = async () => (await page.locator('.pf-notice').allTextContents()).join(' | ');
  info('default notices', await notices());
  for (const [ev, stage, sb, expIcm, expLimp] of [
    ['freezeout', 'early', 'raiseOnly', false, false],
    ['freezeout', 'mid', 'limpRaise', false, true],
    ['freezeout', 'nearBubble', 'raiseOnly', true, false],
    ['freezeout', 'bubble', 'raiseOnly', true, false],
    ['freezeout', 'itm', 'raiseOnly', true, false],
    ['freezeout', 'ftBubble', 'raiseOnly', true, false],
    ['freezeout', 'finalTable', 'raiseOnly', true, false],
    ['pko', 'early', 'raiseOnly', true, false],
    ['reentry', 'mid', 'raiseOnly', false, false],
    ['pko', 'bubble', 'limpRaise', true, true],
  ]) {
    await L.setSettings(page, { event: ev, stage, sb });
    const t = await notices();
    const icm = /chưa tính ICM \/ bounty/.test(t);
    const limp = /SB chỉ raise trong đợt này/.test(t);
    rec(`notice ${ev}/${stage}/${sb}: ICM/bounty=${expIcm} limp=${expLimp}`, icm === expIcm && limp === expLimp, t);
  }
  await L.setSettings(page, { table: 2, sb: 'limpRaise', event: 'freezeout', stage: 'early' });
  rec('HU + limp setting: no SB-limp notice (HU SB opens the setting)', !/SB chỉ raise/.test(await notices()), await notices());
  info('HU limp settings line', await L.text(page, '.pf-settings'));
  // Other event types offered by the drawer
  await page.locator('button.settings-btn').click();
  const evs = await page.getByRole('dialog').locator('label.field', { hasText: 'Loại giải' }).locator('option').evaluateAll((o) => o.map((x) => x.value));
  await page.getByRole('dialog').getByRole('button', { name: 'Huỷ' }).click();
  for (const ev of evs) {
    await L.setSettings(page, { table: 8, event: ev, stage: 'mid' });
    info(`event ${ev} mid notices`, await notices() || '(none)');
  }
  await L.setSettings(page, { table: 8, event: 'freezeout', stage: 'mid', sb: 'raiseOnly', hero: 1, button: 1 });

  // ---- settings hero ----
  for (const [h, b] of [[1, 1], [2, 1], [3, 1], [8, 1], [5, 3]]) {
    await L.setSettings(page, { hero: h, button: b });
    await page.reload();
    await L.gotoPreflop(page);
    await L.idle(page);
    info(`settings hero seat ${h} button ${b}`, `${await L.title(page)} | hero select ${await page.getByLabel('Vị trí hero').inputValue()}`);
  }

  // ---- node picker ----
  await page.reload(); // module store resets with the page
  await L.gotoPreflop(page);
  await L.idle(page);
  await kind('Gặp open raise');
  await hero('UTG+1');
  rec('UTG+1 facing: opener list = [UTG]', JSON.stringify(await L.options(page, 'Người open')) === '["UTG"]', (await L.options(page, 'Người open')).join(','));
  await L.idle(page);
  rec('UTG+1 vs UTG title', /^UTG\+1 vs UTG open 2bb — 25bb/.test(await L.title(page)), await L.title(page));
  await hero('BB'); await opener('SB'); await L.idle(page);
  rec('BB vs SB open 3bb (SB open = setting + 1)', /^BB vs SB open 3bb — 25bb/.test(await L.title(page)), await L.title(page));
  await hero('SB');
  const op = await page.getByLabel('Người open').inputValue();
  const opLbl = await page.getByLabel('Người open').locator(`option[value="${op}"]`).textContent();
  rec('hero BB → SB resets the opener to the default (BTN)', opLbl === 'BTN', opLbl);
  await kind('Open (RFI)');
  rec('facing SB → RFI keeps hero SB', /^SB open \(RFI\)/.test(await (async () => { await L.idle(page); return L.title(page); })()), await L.title(page));
  await kind('Gặp open raise'); await hero('BB'); await kind('Open (RFI)'); await L.idle(page);
  rec('facing BB → RFI clamps the hero to SB', /^SB open \(RFI\)/.test(await L.title(page)), await L.title(page));
  await kind('Gặp open raise'); await hero('UTG+1'); await kind('Open (RFI)'); await L.idle(page);
  rec('facing UTG+1 → RFI keeps UTG+1', /^UTG\+1 open \(RFI\)/.test(await L.title(page)), await L.title(page));
  // table change with a deep position chosen (9-max UTG+2 → 6-max)
  await L.setSettings(page, { table: 9 });
  await hero('UTG+2'); await L.idle(page);
  await L.setSettings(page, { table: 6 });
  await L.idle(page);
  const sel = await page.getByLabel('Vị trí hero').inputValue();
  info('9-max UTG+2 → 6-max', `${await L.title(page)} | select value ${sel} | options ${(await L.options(page, 'Vị trí hero')).join(',')}`);
  rec('9-max UTG+2 → 6-max: hero clamped to UTG, select shows UTG', /^UTG open \(RFI\)/.test(await L.title(page)) && (await page.getByLabel('Vị trí hero').evaluate((s) => s.options[s.selectedIndex]?.text)) === 'UTG');
  await kind('Gặp open raise'); await hero('BB'); await opener('UTG');
  await L.setSettings(page, { table: 2 }); await L.idle(page);
  rec('6-max BB vs UTG → HU: BB vs SB', /^BB vs SB open/.test(await L.title(page)), await L.title(page));
  await L.setSettings(page, { table: 8 }); await L.idle(page);
  info('HU BB vs SB → 8-max', await L.title(page));

  // ---- rare node hiding ----
  await kind('Gặp open shove'); await hero('BB'); await opener('UTG'); await L.quick(page, 40); await L.idle(page);
  const rare = await L.text(page, '.pfs-results [role=note]');
  rec('rare: BB vs UTG all-in 40bb → note, no grid / legend / summary / filters', !!rare && (await page.locator('.pf-grid, .pf-legend, .pf-summary, .pf-detail').count()) === 0, rare);
  rec('rare: footer still shown', (await page.locator('.pf-footer').count()) === 1, await L.text(page, '.pf-footer'));
  await kind('Gặp open raise'); await L.idle(page);
  rec('rare → vs raise brings the grid back', (await page.locator('.pf-grid .pf-cell').count()) === 169);

  // ---- push/fold link ----
  const cases = [
    ['Open (RFI)', 'UTG+1', null, 15, /^UTG\+1 shove khi được fold tới — 15bb/],
    ['Open (RFI)', 'SB', null, 18, /^SB shove khi được fold tới — 18bb/],
    ['Gặp open raise', 'BB', 'CO', 20, null],
    ['Gặp open shove', 'SB', 'BTN', 16, /^SB call vs BTN shove — 16bb/],
    ['Gặp open shove', 'HJ', 'UTG', 17, /^HJ call vs UTG shove( \(.*\))? — 17bb/],
  ];
  for (const [k, h, o, s, exp] of cases) {
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.locator('.pfs-spot').waitFor();
    await kind(k); await hero(h); if (o) await opener(o);
    await page.locator('#pfs-stack').fill(String(s));
    await L.idle(page);
    const btn = page.getByRole('button', { name: `Mở Study push/fold ${s}bb` });
    if (!exp) { // fixer P3-1a R-7 / T-5: facing a min-raise has no push/fold counterpart
      rec(`${k} ${h} ${o || ''} ${s}bb: no link (facing a raise)`, (await btn.count()) === 0);
      continue;
    }
    rec(`${k} ${h} ${o || ''} ${s}bb: link present`, (await btn.count()) === 1);
    await btn.click();
    await page.waitForFunction((s) => new RegExp(`— ${s}bb`).test(document.querySelector('h3.st-title')?.textContent || ''), s, { timeout: 60000 });
    const t = await pfTitle();
    rec(`${k} ${h} ${o || ''} ${s}bb → push/fold node`, exp.test(t), t);
  }
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.locator('.pfs-spot').waitFor();
  await page.locator('#pfs-stack').fill('21'); await L.idle(page);
  rec('21bb: no push/fold link / note', (await page.locator('.pf-pushfold-note').count()) === 0);
  info('state after returning to preflop', await L.title(page));
  // HU link
  await L.setSettings(page, { table: 2 });
  await kind('Open (RFI)'); await L.quick(page, 15); await L.idle(page);
  await page.getByRole('button', { name: 'Mở Study push/fold 15bb' }).click();
  await page.waitForFunction(() => /15bb/.test(document.querySelector('h3.st-title')?.textContent || ''), null, { timeout: 60000 });
  info('HU link → push/fold', await pfTitle());
  rec('HU RFI 15bb → push/fold SB shove 15bb', /^(SB|BTN|SB\/BTN) shove khi được fold tới — 15bb/.test(await pfTitle()), await pfTitle());
  await L.setSettings(page, { table: 8 });

  // ---- fast switching / stale results ----
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.locator('.pfs-spot').waitFor();
  await kind('Open (RFI)');
  await hero('UTG');
  for (const s of [60, 50, 40, 30, 15, 57]) await L.quick(page, s).catch(() => page.locator('#pfs-stack').fill(String(s)));
  for (const h of ['UTG+1', 'LJ', 'HJ']) await hero(h);
  const t0 = Date.now();
  await L.idle(page, 180000);
  info('rapid switching settle time', `${Date.now() - t0}ms`);
  // final choice: HJ at 57? (57 is not a quick stack → slider fill)
  const finalTitle = await L.title(page);
  const sliderVal = await page.locator('#pfs-stack').inputValue();
  const heroSel = await page.getByLabel('Vị trí hero').evaluate((s) => s.options[s.selectedIndex].text);
  rec('after rapid switching: shown title matches the controls', finalTitle === `${heroSel} open (RFI) — ${sliderVal}bb — chipEV`, `${finalTitle} | controls ${heroSel} ${sliderVal}`);
  rec('after rapid switching: no stale warning, no status', (await page.locator('.pfs-results > .warn').count()) === 0 && (await page.locator('.pfs-spot [role=status]').count()) === 0);

  // Stale banner while solving: switch to an unsolved key and look at the banner + title immediately
  await page.locator('#pfs-stack').fill('53');
  await page.waitForTimeout(400);
  const stale = await L.text(page, '.pfs-results > .warn');
  info('while solving 53bb', `${stale} | title ${await L.title(page)} | status ${await L.text(page, '.pfs-spot [role=status]')}`);
  rec('stale banner while the new spot is solving', /đang hiển thị lời giải trước/.test(stale), stale);
  await L.idle(page);

  // Back to a cached key while another solve runs: is the status left on?
  await hero('UTG');
  await page.locator('#pfs-stack').fill('58'); // new key UTG 58 starts solving
  await page.waitForTimeout(350);
  await page.locator('#pfs-stack').fill('53'); // HJ? no: UTG 53 not solved; go to a cached key instead
  await hero('HJ'); // HJ 53 solved above
  await page.waitForTimeout(200);
  const st1 = await L.text(page, '.pfs-spot [role=status]');
  const st1warn = await page.locator('.pfs-results > .warn').count();
  info('cached key while another solve runs', `title ${await L.title(page)} | status "${st1}" | stale banner ${st1warn} | Huỷ ${await page.getByRole('button', { name: 'Huỷ' }).count()}`);
  await L.idle(page);

  // Huỷ while a solve is queued behind a superseded one
  await hero('UTG'); await page.locator('#pfs-stack').fill('46');
  await page.waitForTimeout(300);
  await hero('UTG+1'); // UTG 46 is still running in the worker; UTG+1 46 queued
  await page.waitForTimeout(100);
  const tq = Date.now();
  await page.getByRole('button', { name: 'Huỷ' }).click();
  await page.waitForTimeout(100);
  rec('Huỷ (queued request): status cleared + Solve offered', (await page.locator('.pfs-spot [role=status]').count()) === 0 && (await page.getByRole('button', { name: 'Giải', exact: true }).count()) === 1);
  await hero('LJ'); // new key: should solve now
  await L.idle(page);
  info('time to LJ 46 after Huỷ of a queued request (superseded UTG 46 may still be running)', `${Date.now() - tq}ms | ${await L.text(page, '.pf-footer')}`);
  rec('LJ 46 shown after Huỷ', /^LJ open \(RFI\) — 46bb/.test(await L.title(page)), await L.title(page));

  // superseded request is not aborted: measure. UTG 60 at 9-max takes ~1.5s; switch away after 100ms to an IP spot
  await L.setSettings(page, { table: 9 });
  await hero('UTG'); await page.locator('#pfs-stack').fill('59');
  await page.waitForTimeout(150);
  const tb = Date.now();
  await hero('SB');
  await L.idle(page);
  info('9-max UTG 59 → SB 59 after 150ms: SB result after', `${Date.now() - tb}ms | ${await L.text(page, '.pf-footer')}`);
  // Going back to UTG 59: was the superseded result cached (worker LRU)?
  const tc = Date.now();
  await hero('UTG'); await L.idle(page);
  info('back to UTG 59', `${Date.now() - tc}ms | ${await L.text(page, '.pf-footer')}`);

  // ---- keyboard: focus a cell shows the detail; click selects ----
  await page.locator('.pf-grid .pf-cell').nth(14).focus();
  rec('keyboard focus on a cell shows its detail (KK)', /KK \(6 combo\)/.test(await L.text(page, '.pf-detail')), (await L.text(page, '.pf-detail')).slice(0, 60));
  await page.locator('.pf-grid .pf-cell').nth(0).click();
  await page.mouse.move(5, 5);
  await page.locator('h3.pf-title').hover();
  info('after click AA and moving away', (await L.text(page, '.pf-detail')).slice(0, 60));

  // ---- detail numbers sanity ----
  await kind('Gặp open raise'); await hero('BB'); await opener('BTN'); await L.quick(page, 40); await L.idle(page);
  for (const i of [0, 168, 13 * 12 + 7]) {
    await page.locator('.pf-grid .pf-cell').nth(i).hover();
    info(`detail cell ${i}`, (await L.text(page, '.pf-detail')).replace(/\s+/g, ' '));
  }
  await L.finish(browser, __dirname + '/p3a-tester-explore-results.json');
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
