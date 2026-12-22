// P3-1a tester probe: superseded solves keep running (the new spot waits, measured); Huỷ while a cached spot is displayed.
// Usage: node qa/scripts/p3a-tester-probe-stale.cjs [baseUrl]
const L = require('./p3a-tester-lib.cjs');
const { rec, info } = L;
(async () => {
  const { browser, page } = await L.open();
  await L.setSettings(page, { table: 9, event: 'freezeout', sb: 'raiseOnly' });
  await L.gotoPreflop(page);
  await L.idle(page);
  const hero = (l) => page.getByLabel('Vị trí hero').selectOption({ label: l });
  await hero('UTG'); await L.quick(page, 60); await L.idle(page);
  info('UTG 60', await L.text(page, '.pf-footer'));
  await hero('SB'); await L.idle(page);
  const sbAlone = await L.text(page, '.pf-footer');
  info('SB 60 alone', sbAlone);
  await L.setStack(page, 59); await L.idle(page); // move to a new depth with nothing cached (off the grid: Stack khác, B-85)
  // A: UTG+1 59 (slow) starts at once; after 200ms switch to SB 59 (cached? no: SB 59 was just solved) -> use BTN
  await hero('UTG+1');
  await page.waitForTimeout(200);
  const t0 = Date.now();
  await hero('BTN');
  await L.idle(page);
  const wait = Date.now() - t0;
  const foot = await L.text(page, '.pf-footer');
  info('BTN 59 after superseding UTG+1 59 at 200ms', `${wait}ms wall | ${foot}`);
  // Measurement only: a superseded solve that has already started finishes into the cache by design (QA P3-1a fixer
  // T-3 / F-5); only queued requests are dropped, so the wait depends on timing (flaky as a check, P3-1a simplify).
  info('superseded solve: new spot delay beyond its own solve time', `${wait - parseFloat(foot.match(/([\d.]+) s/)[1]) * 1000}ms`);
  const t1 = Date.now();
  await hero('UTG+1'); await L.idle(page);
  info('back to UTG+1 59', `${Date.now() - t1}ms | ${await L.text(page, '.pf-footer')}`);

  // Huỷ while a cached spot is displayed and another key is solving
  await L.quick(page, 50); await L.idle(page); // UTG+1 50
  await hero('UTG'); // UTG 50 starts (0 ms)
  await page.waitForTimeout(150);
  await hero('UTG+1'); // cached (main-thread recent)
  await page.waitForTimeout(100);
  const status = await L.text(page, '.pfs-spot [role=status]');
  rec('cached spot shown while another spot solves: no "Đang giải…" for a spot not on screen', status === '', `status "${status}" title ${await L.title(page)}`);
  if (await page.getByRole('button', { name: 'Huỷ' }).count()) {
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await page.waitForTimeout(100);
    const solveBtn = await page.getByRole('button', { name: 'Giải', exact: true }).count();
    rec('after Huỷ on a displayed, already-solved spot: no Solve button', solveBtn === 0, `Solve buttons ${solveBtn}, title ${await L.title(page)}, stale ${await page.locator('.pfs-results > .warn').count()}`);
    await hero('UTG'); await page.waitForTimeout(300);
    info('back to UTG 50 after that Huỷ', `${await L.title(page)} | status "${await L.text(page, '.pfs-spot [role=status]')}" | Solve ${await page.getByRole('button', { name: 'Giải', exact: true }).count()} | stale ${await L.text(page, '.pfs-results > .warn')}`);
  }
  await L.finish(browser);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
