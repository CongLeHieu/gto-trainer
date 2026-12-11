// B-4 final verification (tester): checks not covered by b4-tester.cjs.
// Usage: node qa/scripts/b4-verify-final.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 220) : ''}`);
};
const TAB = 'Push/Fold';
async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return { ctx, page, errors };
}
const tab = (page, name) => page.locator('nav button', { hasText: name }).first().click();
const openChart = async (page) => {
  await tab(page, TAB);
  await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
  await page.getByLabel('Số người ở bàn').waitFor({ timeout: 30000 });
};
const openers = (page) => page.locator('[role=group][aria-label^="Vị trí shove"], [role=group][aria-label="Người shove"]').getByRole('button');
const computeBtn = (page) => page.getByRole('button', { name: /^(Tính chart|Đang tính)/ });
async function settings(page, fn) {
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field').first().waitFor();
  await fn(d);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
}
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select').first();

(async () => {
  const browser = await chromium.launch();

  // ---- 1. every shipped setup × opener × kind: no "20+*" anywhere, hatched cells present somewhere ----
  {
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await openChart(page);
    await page.waitForSelector('.nc-grid', { timeout: 30000 });
    const bad = [];
    let views = 0, hatchedTotal = 0, starTotal = 0;
    for (const n of ['9', '8', '7', '6', '2']) {
      await page.getByLabel('Số người ở bàn').selectOption(n);
      for (const ante of ['none:0', 'bb:1', 'classic:0.125']) {
        await page.getByLabel('Ante').selectOption(ante);
        await page.waitForSelector('.nc-grid');
        for (const kind of ['Open shove (được fold tới)', 'Gặp shove (call / fold)']) {
          await page.getByLabel(kind).check();
          const no = await openers(page).count();
          for (let k = 0; k < no; k++) {
            await openers(page).nth(k).click();
            const callers = kind === 'Gặp shove (call / fold)' ? await page.getByLabel('Người call').locator('option').count() : 1;
            for (let c = 0; c < callers; c++) {
              if (kind === 'Gặp shove (call / fold)') await page.getByLabel('Người call').selectOption({ index: c });
              views++;
              const d = await page.evaluate(() => ({
                vals: [...document.querySelectorAll('.nc-grid .nc-val')].map((e) => e.textContent),
                foot: document.querySelector('.nc-foot')?.textContent || '',
                titles: [...document.querySelectorAll('.nc-grid .nc-cell')].map((e) => e.title).join('\n'),
                mixed: document.querySelectorAll('.nc-grid .nc-mixed').length,
              }));
              hatchedTotal += d.mixed;
              starTotal += d.vals.filter((v) => v.endsWith('*')).length;
              if (d.vals.some((v) => v === '20+*') || /20\+\*/.test(d.foot) || /20\+–20\+|20–20\+/.test(d.foot + d.titles)) bad.push(`${n}|${ante} ${kind} k=${k} c=${c}`);
            }
          }
        }
        await page.getByLabel('Open shove (được fold tới)').check();
      }
    }
    rec('no "20+*" cell / "20–20+" range in any shipped setup, opener, caller', bad.length === 0, `${views} views; ${bad.slice(0, 3).join('; ')}`);
    rec('hatched (≈ hoà EV) and * cells appear across shipped charts', hatchedTotal > 0 && starTotal > 0, `hatched=${hatchedTotal} star=${starTotal}`);
    const notes = await page.locator('.panel ul.muted').textContent();
    rec('EV-margin classification note (EV(shove/call) − EV(fold) ≥ −eps, not frequency)', /Phân loại theo EV, không theo tần suất/.test(notes) && /Ô gạch chéo/.test(notes));
    rec('deep-stack note (open-raise/limp above ~12–15bb)', /Trên ~12–15bb, open-raise\/limp/.test(notes));
    rec('one-caller model note (max 1 caller, differs from HRC/ICMIZER)', /tối đa 1 người call/.test(notes) && /HRC\/ICMIZER/.test(notes));
    // hatched cell CSS actually draws a pattern
    await page.getByLabel('Số người ở bàn').selectOption('9');
    await page.getByLabel('Ante').selectOption('none:0');
    await openers(page).nth(0).click();
    const bgImg = await page.locator('.nc-grid .nc-cell.nc-mixed').first().evaluate((e) => getComputedStyle(e).backgroundImage);
    rec('hatched cells have a visible stripe pattern', /gradient/.test(bgImg), bgImg.slice(0, 80));
    rec('shipped sweep: no page/console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 2. HU 10% ante shipped (via settings) ----
  {
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await settings(page, async (d) => { await field(d, 'Ante').selectOption('classic'); await field(d, 'Mức ante (bb)').fill('0.1'); });
    await openChart(page);
    await page.getByLabel('Số người ở bàn').selectOption('2');
    await page.waitForSelector('.nc-grid', { timeout: 30000 });
    const ctl = await page.locator('.nc-controls').textContent();
    const t = await page.locator('h3.nc-title').textContent();
    rec('HU 10% classic ante: shipped chart, no compute button', /Chart có sẵn/.test(ctl) && (await computeBtn(page).count()) === 0, `${t} | ante=${await page.getByLabel('Ante').inputValue()}`);
    rec('HU 10%: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 3. ICM / equity / HU solver not blocked during a chart build ----
  {
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('9'); await field(d, 'Ante').selectOption('bb'); await field(d, 'Mức ante (bb)').fill('0.6'); });
    await openChart(page);
    await computeBtn(page).click();
    await page.waitForFunction(() => /Stack \d+\/\d+/.test(document.querySelector('[role=status]')?.textContent || ''), null, { timeout: 60000 });
    // Equity
    await tab(page, 'Equity');
    let t0 = Date.now();
    await page.getByRole('button', { name: 'Tính equity' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('.eq')].filter((e) => e.textContent).length >= 2, null, { timeout: 30000 });
    const eqMs = Date.now() - t0;
    const eqs = await page.locator('.eq').allTextContents();
    rec('equity computes while a 9-max chart builds', eqMs < 15000, `${eqMs}ms ${eqs.join(' / ')}`);
    // ICM
    await tab(page, 'ICM');
    t0 = Date.now();
    await page.waitForSelector('.bf-matrix', { timeout: 30000 });
    await page.getByLabel('Stack ghế 1').fill('41');
    await page.waitForFunction(() => !/Đang tính/.test(document.querySelector('.icm-status')?.textContent || ''), null, { timeout: 30000 });
    const icmMs = Date.now() - t0;
    rec('ICM computes while a 9-max chart builds', icmMs < 15000 && (await page.locator('.bf-matrix').count()) === 1, `${icmMs}ms`);
    // still running?
    await openChart(page);
    const st = await page.locator('[role=status]').first().textContent().catch(() => '');
    rec('chart build still running after ICM/equity use', /Stack \d+\/\d+/.test(st), st);
    // cancel, then reload: nothing persisted for an unfinished build
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await page.reload();
    await page.waitForSelector('nav button');
    await openChart(page);
    rec('cancelled build not persisted (compute button after reload)', (await computeBtn(page).count()) === 1 && (await page.locator('.nc-grid').count()) === 0);
    rec('busy page: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 4. blocked data chunk: no automatic retry loop; "Tải lại chart" retries exactly once per click; per-setup error ----
  {
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    let block = true; let hits = 0;
    await page.route(/\/nash-9-none-0-[^/]*\.js/, (r) => { hits++; return block ? r.abort() : r.continue(); });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await openChart(page);
    await page.getByLabel('Số người ở bàn').selectOption('9');
    await page.getByLabel('Ante').selectOption('none:0');
    await page.waitForSelector('p.error', { timeout: 15000 });
    const h0 = hits;
    await page.waitForTimeout(3000);
    rec('blocked chunk: no automatic retry loop (requests stable over 3s)', hits === h0 && h0 >= 1, `hits ${h0} → ${hits}`);
    await page.getByRole('button', { name: 'Tải lại chart' }).click();
    await page.waitForTimeout(1500);
    const h1 = hits;
    rec('"Tải lại chart" while still blocked: one more request, error still shown, no loop', h1 >= h0 + 1 && h1 <= h0 + 2 && (await page.locator('p.error').count()) === 1, `hits ${h0} → ${h1}`);
    await page.waitForTimeout(2000);
    rec('… and no further requests after that', hits === h1, `${hits}`);
    // per-setup: other setup shows no error
    await page.getByLabel('Ante').selectOption('bb:1');
    await page.waitForSelector('.nc-grid', { timeout: 15000 });
    rec('per-setup error: 9|bb setup loads with no error', (await page.locator('p.error').count()) === 0);
    await page.getByLabel('Số người ở bàn').selectOption('8');
    await page.getByLabel('Ante').selectOption('none:0');
    await page.waitForSelector('.nc-grid', { timeout: 15000 });
    rec('per-setup error: 8|none loads with no error', (await page.locator('p.error').count()) === 0);
    block = false;
    await page.getByLabel('Số người ở bàn').selectOption('9');
    await page.waitForSelector('.nc-grid', { timeout: 15000 });
    rec('back on 9|none after network restored: chart loads, error gone', (await page.locator('p.error').count()) === 0 && (await page.locator('.nc-grid').count()) === 1);
    const nonNet = errors.filter((e) => !/Failed to load resource|ERR_FAILED|dynamically imported|net::/.test(e));
    rec('blocked chunk: no unexpected page errors', nonNet.length === 0, nonNet.join(' | '));
    await ctx.close();
  }

  // ---- 5. blocked view chunk: "Thử lại" works, no retry loop ----
  {
    const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    let block = true; let hits = 0;
    await page.route(/\/NashChart-[^/]*\.js/, (r) => { hits++; return block ? r.abort() : r.continue(); });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await tab(page, TAB);
    await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
    await page.getByRole('button', { name: 'Thử lại', exact: true }).waitFor({ timeout: 15000 });
    const h0 = hits;
    await page.waitForTimeout(3000);
    rec('view chunk blocked: no automatic retry loop', hits === h0, `hits ${h0} → ${hits}`);
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await page.waitForTimeout(1500);
    const h1 = hits;
    rec('"Thử lại" while blocked: bounded requests, error boundary shown again', h1 - h0 <= 2 && (await page.getByRole('button', { name: 'Thử lại', exact: true }).count()) === 1, `hits ${h0} → ${h1}`);
    await page.waitForTimeout(2000);
    rec('… no further requests', hits === h1, `${hits}`);
    block = false;
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await page.waitForSelector('.nc-grid', { timeout: 15000 }).catch(() => {});
    rec('"Thử lại" after network restored loads the view', (await page.locator('.nc-grid').count()) === 1);
    await ctx.close();
  }

  // ---- 6. blocked chart worker during compute: Vietnamese error, "Tính chart" works again ----
  {
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    let block = true;
    await page.route(/\/(chartWorker|pushfoldMulti|equity-matrix|equity-ties)-[^/]*\.js/, (r) => (block ? r.abort() : r.continue()));
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('6'); await field(d, 'Ante').selectOption('bb'); await field(d, 'Mức ante (bb)').fill('0.7'); });
    await openChart(page);
    await computeBtn(page).click();
    const errShown = await page.waitForSelector('p.error', { timeout: 30000 }).then(() => true, () => false);
    const msg = errShown ? await page.locator('p.error').textContent() : '';
    rec('compute with blocked worker/data: Vietnamese error naming "Tính chart"', errShown && /Tính chart/.test(msg), msg || (await page.locator('[role=status]').allTextContents()).join(' | '));
    rec('compute button enabled again after the failure', errShown && (await computeBtn(page).isEnabled()));
    block = false;
    if (errShown) {
      await computeBtn(page).click();
      const ok = await page.waitForSelector('.nc-grid', { timeout: 120000 }).then(() => true, () => false);
      rec('retry "Tính chart" after network restored builds the chart, error cleared', ok && (await page.locator('p.error').count()) === 0);
    }
    await ctx.close();
  }

  // ---- 7. "Theo thiết lập giải" options ----
  {
    const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    await openChart(page);
    await page.waitForSelector('.nc-grid', { timeout: 30000 });
    const nOpts0 = await page.getByLabel('Số người ở bàn').locator('option').allTextContents();
    rec('initially following settings: no "Theo thiết lập giải" option', !nOpts0.some((o) => /Theo thiết lập/.test(o)), nOpts0.join(' | '));
    const def = await page.getByLabel('Số người ở bàn').inputValue();
    await page.getByLabel('Số người ở bàn').selectOption('6');
    await page.getByLabel('Ante').selectOption('none:0');
    const nOpts = await page.getByLabel('Số người ở bàn').locator('option').allTextContents();
    const aOpts = await page.getByLabel('Ante').locator('option').allTextContents();
    rec('after override: "Theo thiết lập giải (…)" offered in both selects', /Theo thiết lập giải/.test(nOpts[0]) && /Theo thiết lập giải/.test(aOpts[0]), `${nOpts[0]} / ${aOpts[0]}`);
    await page.getByLabel('Số người ở bàn').selectOption('follow');
    await page.getByLabel('Ante').selectOption('follow');
    await page.waitForSelector('.nc-grid');
    const after = await page.getByLabel('Số người ở bàn').inputValue();
    const nOpts2 = await page.getByLabel('Số người ở bàn').locator('option').allTextContents();
    rec('choosing "Theo thiết lập giải" restores the settings setup and hides the option', after === def && !nOpts2.some((o) => /Theo thiết lập/.test(o)), `${def} → ${after}`);
    await settings(page, async (d) => { await field(d, 'Số ghế mỗi bàn').selectOption('7'); });
    rec('following again: settings change (7-max) is picked up', (await page.getByLabel('Số người ở bàn').inputValue()) === '7' && (await openers(page).count()) === 6);
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
