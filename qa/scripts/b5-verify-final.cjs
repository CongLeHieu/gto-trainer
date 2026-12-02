// QA B-5 final verification (tester): checks not covered by b5-tester / fx-B5-ui.
// Usage: node qa/scripts/b5-verify-final.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).replace(/\s+/g, ' ').slice(0, 400) : ''}`);
};
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field').first().waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select, textarea').first();
const idle = (page) => page.waitForFunction(
  () => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn') && !!document.querySelector('.st-title'),
  null, { timeout: 180000 });
const title = async (page) => (await page.locator('h3.st-title').textContent()).trim();
const heroSel = (page) => page.getByLabel('Vị trí hero');
const parsePct = (aria) => { const m = aria.match(/(\d+)%/); return m ? +m[1] : NaN; };

async function pushFoldRows(page) {
  await tab(page, 'Push/Fold 8–9 người');
  await page.getByRole('button', { name: 'Solve', exact: true }).click();
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('button.primary')].find((x) => /Solve|Đang/.test(x.textContent)); return b && b.textContent === 'Solve'; }, null, { timeout: 120000 });
  await page.waitForSelector('.pf-summary');
  const rows = await page.locator('.pf-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent).join('|')));
  return { rows, summary: await page.locator('.pf-summary').textContent() };
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const mk = async (opts) => {
    const p = await browser.newPage(opts);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    return p;
  };
  try {
    // ---- Push/Fold baseline on a fresh page ----
    const p0 = await mk();
    await p0.goto(BASE);
    const pfFresh = await pushFoldRows(p0);
    await p0.close();

    const page = await mk();
    await page.goto(BASE);
    await tab(page, 'Study');
    await page.waitForSelector('.st-grid', { timeout: 60000 });
    await idle(page);
    // Default spot solved in Study → Push/Fold must give the same table.
    const pfAfter = await pushFoldRows(page);
    // By design (B-5 fix): a converged Study solve (tighter target 0.0002) is reused, so numbers may differ by rounding.
    let maxDev = 0;
    pfAfter.rows.forEach((r, i) => { const x = r.split('|'), y = pfFresh.rows[i].split('|');
      x.forEach((v, k) => { if (/%$/.test(v) && /%$/.test(y[k])) maxDev = Math.max(maxDev, Math.abs(parseFloat(v) - parseFloat(y[k]))); }); });
    rec('Push/Fold after a Study solve: same positions, values within 1pp of a fresh solve, reports "(cache)" and converged',
      pfAfter.rows.length === pfFresh.rows.length && pfAfter.rows.every((r, i) => r.split('|')[0] === pfFresh.rows[i].split('|')[0]) && maxDev <= 1
      && /\(cache\)/.test(pfAfter.summary) && /đã đạt/.test(pfAfter.summary), `max dev ${maxDev.toFixed(1)}pp | ${pfAfter.summary.slice(0, 160)}`);
    await tab(page, 'Study');
    await idle(page);

    // ---- Rare (non-zero reach) node: poker-critic gg PKO example ----
    await settings(page, async (d) => {
      await field(d, 'Giai đoạn').selectOption('mid');
      await field(d, 'Stack từng ghế').fill('12, 30, 8, 15, 20, 10, 25, 18');
      await field(d, 'Bounty từng ghế').fill('1, 2, 1, 1.5, 1, 1, 3, 1');
      await field(d, 'Ghế của bạn').fill('3');
      await field(d, 'Ghế button').fill('1');
    });
    await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
    await idle(page);
    const pko = page.getByRole('checkbox', { name: /Tính bounty/ });
    if (!(await pko.isChecked())) await pko.check();
    await page.getByRole('radio', { name: /Facing shove/ }).check();
    await heroSel(page).selectOption({ label: 'BB' });
    await page.getByLabel('Người shove').selectOption({ label: 'BTN' });
    await idle(page);
    const rareTxt = (await page.locator('.st-rare').count()) ? await page.locator('.st-rare').textContent() : '';
    rec('rare node (gg PKO, BB vs BTN): "rất hiếm" message, no grid, no borderline', /rất hiếm/.test(rareTxt) && (await page.locator('.st-grid').count()) === 0
      && (await page.locator('.st-borderline').count()) === 0, `${await title(page)} | ${rareTxt}`);
    await heroSel(page).selectOption({ label: 'SB' });
    await idle(page);
    rec('same table, SB vs BTN: normal node with grid', (await page.locator('.st-rare').count()) === 0 && (await page.locator('.st-grid').count()) === 1, await title(page));
    // compare ICM on the rare node: diff grid hidden
    await heroSel(page).selectOption({ label: 'BB' });
    await page.getByRole('group', { name: 'So sánh' }).getByRole('button', { name: /ICM/ }).click();
    await idle(page);
    rec('rare node in ICM compare: no diff grid', (await page.locator('.st-diff').count()) === 0, `rare blocks=${await page.locator('.st-rare').count()} | ${await title(page)}`);

    // mobile 390 snapshot of the rare node
    const vp = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    rec('mobile 390: rare-node view, no horizontal overflow', sw <= 390, `scrollWidth ${sw}`);
    await page.setViewportSize(vp);

    // ---- Remove per-seat stacks + bounties: settings consistency ----
    await settings(page, async (d) => {
      await field(d, 'Stack từng ghế').fill('');
      await field(d, 'Bounty từng ghế').fill('');
    });
    await idle(page);
    const uni = await page.getByRole('radio', { name: /Mọi người cùng stack/ }).isChecked();
    const seatDis = await page.getByRole('radio', { name: /Stack từng ghế/ }).isDisabled();
    const pkoOn = await pko.isChecked();
    const t1 = await title(page);
    rec('stacks removed: uniform radio checked, per-seat disabled, bounty box matches title', uni && seatDis && pkoOn === /bounty/.test(t1), `uni=${uni} seatDis=${seatDis} pko=${pkoOn} | ${t1}`);
    const bBtn = page.getByRole('group', { name: 'So sánh' }).getByRole('button', { name: /bounty/i });
    const nB = await bBtn.count();
    rec('uniform stacks: bounty compare disabled', nB > 0 && await bBtn.first().isDisabled(), `buttons=${nB}`);
    const opt0 = await heroSel(page).locator('option').first().textContent();
    rec('"Theo thiết lập" label names seat + position', /Theo thiết lập \(ghế 3: [A-Z+0-9]+/.test(opt0), opt0);

    // ---- ICM compare at a call node (bubble), chipEV→ICM break-even primary line, BF/RP secondary ----
    await settings(page, async (d) => { await field(d, 'Giai đoạn').selectOption({ label: 'Bubble' }); });
    if (await pko.isChecked()) await pko.uncheck();
    await page.getByRole('radio', { name: /Facing shove/ }).check();
    await heroSel(page).selectOption({ label: 'BB' });
    await page.getByLabel('Người shove').selectOption({ label: 'SB' });
    await idle(page);
    await page.getByRole('group', { name: 'So sánh' }).getByRole('button', { name: /ICM/ }).click();
    await idle(page);
    const grids = await page.locator('.st-grid').count();
    const ex = (await page.locator('.st-explain').count()) ? await page.locator('.st-explain').textContent() : '';
    const m = ex.match(/chipEV ([\d.]+)% → ICM ([\d.]+)%/);
    rec('ICM explain: primary line "equity cần … chipEV X% → ICM Y%" with Y > X on the bubble', !!m && +m[2] > +m[1], `grids=${grids} ${m ? m[0] : ex.slice(0, 200)}`);
    rec('ICM explain: BF/RP table marked "Thông tin phụ" and after the primary line', /Thông tin phụ/.test(ex) && ex.indexOf('chipEV') < ex.indexOf('Bubble factor'));
    const bfCells = await page.locator('.st-explain table tbody td:nth-child(2)').allTextContents();
    rec('BF cells formatted (x.xx | > 100 | ∞ | —)', bfCells.length > 0 && bfCells.every((t) => /^(\d+\.\d\d|> 100|∞|—)$/.test(t.trim())), bfCells.join(','));
    const sum = await page.locator('.st-summary').allTextContents();
    rec('summaries show "equity cần để call ≈"', sum.filter((t) => /equity cần để call ≈ [\d.]+%/.test(t)).length >= 2, sum.join(' || ').slice(0, 300));
    rec('ICM summary EV in "(bb tương đương)"', sum.some((t) => /\(bb tương đương\)/.test(t)));
    const bl = await page.locator('.st-borderline').allTextContents();
    rec('ICM borderline header in "(bb tương đương)"', bl.some((t) => /bb \(bb tương đương\)/.test(t)), String(bl.length));

    // ---- Diff grid matches shown actions ----
    const ariaOf = (i) => page.locator('.st-grids > div').nth(i).locator('.st-cell').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const a = await ariaOf(0), b = await ariaOf(1), dd = await ariaOf(2);
    let mism = [];
    for (let i = 0; i < 169; i++) {
      const changed = (parsePct(a[i]) >= 50) !== (parsePct(b[i]) >= 50);
      if (changed !== /đổi hành động/.test(dd[i])) mism.push(`${a[i]} / ${b[i]} / ${dd[i]}`);
    }
    const dsum = await page.locator('.st-grids > div').nth(2).locator('.st-summary').textContent();
    const nChanged = dd.filter((x) => /đổi hành động/.test(x)).length;
    const nSum = +(dsum.match(/Đổi hành động: (\d+)/) || [])[1];
    rec('diff grid "đổi hành động" == shown action differs (169 cells), summary count matches', a.length === 169 && b.length === 169 && dd.length === 169 && mism.length === 0 && nSum === nChanged,
      `changed=${nChanged} summary=${nSum} mism=${mism.slice(0, 3).join(' ; ')}`);
    // diff % = ICM% − chipEV% (shown frequency) within rounding
    let dErr = 0;
    for (let i = 0; i < 169; i++) {
      const d = (dd[i].match(/: ([+−])(\d+)%/) || []);
      const v = (d[1] === '−' ? -1 : 1) * +d[2];
      if (Math.abs(v - (parsePct(b[i]) - parsePct(a[i]))) > 1) dErr++;
    }
    rec('diff % consistent with the two shown grids (±1)', dErr === 0, `${dErr} cells off`);

    // detail row: ICM line labelled "bb chip TB bàn" / "bb chip hero"
    await page.locator('.st-grids > div').nth(0).locator('.st-cell').first().click();
    const det = await page.locator('.st-detail, .st-hand-detail, table.st-table').first().textContent().catch(() => '');
    rec('compare detail: ICM row converts to bb (chip TB bàn / chip hero)', /bb chip TB bàn/.test(det) && /bb chip hero/.test(det), det.slice(0, 250));

    // ---- Mobile 390 ICM compare ----
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const sw2 = await page.evaluate(() => document.documentElement.scrollWidth);
    await page.screenshot({ path: (process.env.SHOTS || '/tmp') + '/b5-verify-icm-mobile.png', fullPage: true });
    rec('mobile 390: ICM compare (3 grids + explain), no horizontal overflow', sw2 <= 390, `scrollWidth ${sw2}`);

    rec('no pageerror / console errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    rec('script crashed', false, e.stack);
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
