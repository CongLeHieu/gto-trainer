// QA B-44a verify (copy of b44a-tester-probe.cjs: idle accepts the missing notice, villain select by role prefix; adds T-2 and BB-defence checks).
// QA B-44a tester: targeted probes of the Preflop Study batch-2 nodes (hero switching, villain keep, off-grid solve,
// unreached cells, mobile layout). Usage: node qa/scripts/b44a-tester-probe.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const errors = [];
const log = (...a) => console.log(...a);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  const idle = async () => {
    await page.waitForTimeout(150);
    await page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && (document.querySelector('.pf-missing')
      || (document.querySelector('.pfs-results') && !document.querySelector('.pfs-results .warn'))), null, { timeout: 180000 });
  };
  const txt = async (sel) => (await page.locator(sel).count()) ? (await page.locator(sel).first().textContent()).trim() : '';
  const sel = async (l) => (await page.getByLabel(l, { exact: true }).count()) ? page.getByLabel(l, { exact: true }).locator('option:checked').textContent() : '-';
  const vsel = async () => { const l = await page.locator('.pfs-spot select[aria-label^="Người"]').first().getAttribute('aria-label').catch(() => null);
    return l ? `${l}=${await page.getByLabel(l, { exact: true }).locator('option:checked').textContent()}` : '-'; };
  const vpick = async (v) => { const l = await page.locator('.pfs-spot select[aria-label^="Người"]').first().getAttribute('aria-label'); await page.getByLabel(l, { exact: true }).selectOption({ label: v }); };
  const quick = (s) => page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: s, exact: true }).click();
  const radio = (k) => page.getByRole('radio', { name: k, exact: true }).check();
  const snap = async (tag) => log(tag, '| hero', await sel('Vị trí hero'), '| villain', await vsel(),
    '| note', await txt('.pf-hero-note'), '| title', await txt('h3.pf-title'), '| miss', await txt('.pf-missing'), '| rare', await txt('.st-rare'));

  await page.waitForSelector('.pf-grid');
  await quick('60'); await idle();
  log('radios', await page.locator('[role=radiogroup][aria-label="Tình huống"] input[type=radio]').count());
  await radio('Gặp open raise'); await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' }); await idle();
  await radio('Gặp 3-bet'); await idle(); await snap('vsRaise BB -> vs3bet');
  await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' }); await idle();
  await vpick('CO'); await idle(); await snap('UTG vs CO');
  await page.getByLabel('Vị trí hero').selectOption({ label: 'HJ' }); await idle(); await snap('hero -> HJ (keep CO?)');
  await page.getByLabel('Vị trí hero').selectOption({ label: 'CO' }); await idle(); await snap('hero -> CO (CO villain invalid)');
  await radio('Gặp 3-bet shove'); await idle(); await snap('-> 3-bet shove');
  await radio('Gặp 5-bet shove'); await idle(); await snap('-> 5-bet shove');
  await radio('Gặp 4-bet'); await idle(); await snap('-> 4-bet (hero role flips to 3-bettor)');
  await radio('Gặp 4-bet shove'); await idle(); await snap('-> 4-bet shove');
  await radio('Gặp open shove'); await idle(); await snap('-> open shove');
  await radio('Open (RFI)'); await idle(); await snap('-> RFI');
  await radio('Gặp 3-bet'); await idle(); await snap('RFI -> 3-bet');
  // Unreached class detail.
  await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' }); await vpick('BTN'); await idle();
  await page.locator('.pf-grid .pf-cell', { has: page.locator('.pf-hand', { hasText: /^72o$/ }) }).hover();
  log('72o detail:', (await txt('.pf-detail')).replace(/\s+/g, ' ').slice(0, 400));
  log('72o aria:', await page.locator('.pf-grid .pf-cell', { has: page.locator('.pf-hand', { hasText: /^72o$/ }) }).getAttribute('aria-label'));
  await page.locator('.pf-grid .pf-cell', { has: page.locator('.pf-hand', { hasText: /^AA$/ }) }).hover();
  log('AA detail:', (await txt('.pf-detail')).replace(/\s+/g, ' ').slice(0, 400));
  log('pushfold note:', await txt('.pf-pushfold-note'), '| pf link count', await page.getByRole('button', { name: /Mở Study push\/fold/ }).count());
  log('summary:', await txt('.pf-summary'));
  // Off-grid stack: on-demand solve of a later node.
  for (const S of ['45', '33']) {
    const t0 = Date.now();
    await page.getByLabel('Stack khác (bb)').fill(S);
    await page.getByRole('button', { name: `Giải ${S}bb` }).click();
    await page.waitForFunction((s) => new RegExp(`— ${s}bb —`).test(document.querySelector('h3.pf-title')?.textContent || '') || document.querySelector('.pf-missing'), S, { timeout: 180000 });
    await idle();
    await snap(`off-grid ${S}bb (${Date.now() - t0}ms) src=${await txt('.pfs-results .pf-source')} legend=${await txt('.pf-legend')}`);
  }
  // T-1 / T-2 at 15bb, then BB defence at 15bb vs UTG / BTN.
  await quick('15'); await idle();
  for (const [k, h, v] of [['Gặp 4-bet', 'HJ', 'UTG'], ['Gặp 4-bet shove', 'HJ', 'UTG'], ['Gặp 5-bet shove', 'UTG', 'HJ'], ['Gặp 3-bet', 'UTG', 'BTN']]) {
    await radio(k); await idle(); await page.getByLabel('Vị trí hero').selectOption({ label: h }); await idle(); await vpick(v); await idle();
    await snap(`15bb ${k} ${h} vs ${v}`);
    if (await page.locator('.pf-missing button').count()) {
      await page.locator('.pf-missing button').click(); await idle();
      await snap(`  -> followed: ${(await page.locator('.pf-nodes label:has(input:checked)').textContent()).trim()}`);
    }
  }
  for (const S of ['15', '20']) {
    await quick(S); await idle();
    await radio('Gặp open raise'); await idle(); await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' }); await idle();
    for (const v of ['UTG', 'BTN', 'SB']) {
      await vpick(v); await idle();
      log(`BB defence ${S}bb vs ${v}: title=${await txt('h3.pf-title')} | summary=${await txt('.pf-summary')} | legend=${await txt('.pf-legend')}`);
    }
  }
  // HU + 15bb path from the settings, then mobile layout of the node row.
  await page.setViewportSize({ width: 375, height: 800 });
  await quick('60'); await idle();
  const ov = await page.evaluate(() => {
    const row = document.querySelector('.pf-nodes');
    return { docSw: document.documentElement.scrollWidth, vw: innerWidth, rowSw: row.scrollWidth, rowCw: row.clientWidth, rowH: row.getBoundingClientRect().height };
  });
  log('mobile node row', JSON.stringify(ov));
  await page.screenshot({ path: '/tmp/b44a-mobile.png', fullPage: false });
  log('ERRORS', JSON.stringify(errors));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); console.error('ERRORS', JSON.stringify(errors)); process.exit(1); });
