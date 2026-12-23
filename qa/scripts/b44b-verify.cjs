// B-44b verify round: T-1..T-3 + UX fixes (U-1 corner flag, U-4 375px table, U-5 disabled reason, U-7 situation line)
// and a regression sweep of every Preflop Study node / hero in both models. Usage: node qa/scripts/b44b-verify.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const out = [];
const errors = [];
const log = (name, ok, detail = '') => { out.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const SWEEP = process.env.SWEEP !== '0';

async function openStudy(page) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  const dismiss = page.getByRole('button', { name: 'Đã hiểu' });
  if (await dismiss.count()) await dismiss.first().click().catch(() => {});
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await openStudy(page);
  const txt = async (sel) => ((await page.locator(sel).count()) ? ((await page.locator(sel).first().textContent()) || '').trim() : '');
  const title = () => txt('h3.pf-title');
  const icmRadio = () => page.getByRole('radio', { name: /^ICM/ });
  const chipRadio = () => page.getByRole('radio', { name: 'chipEV', exact: true });
  const quick = (s) => page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: s, exact: true }).click();
  const setHero = (h) => page.getByLabel('Vị trí hero').selectOption({ label: h });
  const settle = async (model) => {
    await page.waitForFunction((m) => document.querySelector('.pf-missing') || (new RegExp('— ' + m).test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]') && !document.querySelector('.pfs-results > .warn')), model, { timeout: 180000 });
  };

  // --- U-7 situation line + U-6 format + U-1 corner flag (default 8-max mid, BTN RFI 25bb)
  await setHero('BTN');
  await icmRadio().check();
  await settle('ICM');
  const sit = await txt('.pf-icm-situation');
  log('U-7 situation line under the ICM title', /^ICM · Giữa giải \(mid\) · còn [\d.]+\/[\d.]+ người · bàn này stack đều 25bb, các bàn khác theo stack trung bình \d+bb/.test(sit), sit);
  const cmp = await txt('.pf-compare');
  log('U-6 comparison line "chipEV → ICM: … → …", fold last', /^chipEV → ICM: /.test(cmp) && / → /.test(cmp.slice(14)) && cmp.indexOf('Fold') > cmp.indexOf('Raise'), cmp);
  const flag = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.pf-grid .pf-cell.pf-moved')];
    if (!cells.length) return null;
    const st = getComputedStyle(cells[0], '::after');
    return { n: cells.length, content: st.content, z: st.zIndex, bw: st.borderRightWidth, bh: st.borderBottomWidth, color: st.borderRightColor, pos: st.position, filter: st.filter };
  });
  const m = /(\d+) loại tay đổi/.exec(cmp);
  log('U-1 corner flag ::after rendered on moved cells (10px, brand colour, z-index 1, drop-shadow)', !!flag && flag.content !== 'none' && flag.bw === '10px' && flag.color !== 'rgba(0, 0, 0, 0)' && flag.z === '1' && /drop-shadow/.test(flag.filter), JSON.stringify(flag));
  log('U-1 moved count = comparison line', !!flag && m && +m[1] === flag.n, `cells ${flag && flag.n}, line ${m && m[1]}`);
  if (flag) {
    const cell = page.locator('.pf-grid .pf-cell.pf-moved').first();
    await cell.screenshot({ path: '/tmp/b44b-moved-cell.png' });
    log('U-1 legend swatch present', (await page.locator('.pf-moved-swatch').count()) === 1);
  }
  await page.locator('.pf-grid .pf-cell').first().click();
  const heads = (await page.locator('.pf-detail thead th').allTextContents()).join('|');
  log('U-3 detail headers "Tần suất ICM | Tần suất chipEV | EV ICM (bb tương đương, so với fold)"', /Tần suất ICM/.test(heads) && /Tần suất chipEV/.test(heads) && /EV ICM/.test(heads) && /bb tương đương/.test(heads), heads);
  const describedOn = await icmRadio().getAttribute('aria-describedby');
  log('U-5 enabled ICM radio described by the note', describedOn === 'pfs-model-note' && (await page.locator('#pfs-model-note').count()) === 1, String(describedOn));

  // --- T-2: LJ facing 5-bet shove at 40bb
  await quick('40');
  for (const hero of ['LJ', 'HJ', 'UTG+1']) {
    await page.getByRole('radio', { name: 'Gặp 5-bet shove', exact: true }).check();
    await setHero(hero);
    await settle('ICM');
    const c = await txt('.pf-compare');
    const rare = await txt('.st-rare');
    log(`T-2 40bb 5-bet shove hero ${hero}: no fake "chipEV 0.0%" comparison`, !/chipEV 0[.,]0%/.test(c) && !/^chipEV → ICM: \S+ 0[.,]0% → /.test(c) && (c.length > 0 || rare.length > 0), c || ('rare: ' + rare));
  }
  await page.getByRole('radio', { name: 'Open (RFI)', exact: true }).check();
  await quick('25');
  await setHero('BTN');
  await settle('ICM');

  // --- T-3: off-grid 27, ICM disabled, real click on chipEV → back to 25 stays chipEV
  await page.getByLabel('Stack khác (bb)').fill('27');
  await page.getByRole('button', { name: 'Giải 27bb' }).click();
  await settle('chipEV');
  const off1 = await txt('.pf-model-off');
  log('T-3 disabled ICM says it is remembered ("Đang hiển thị chipEV; ICM bật lại…")', /Đang hiển thị chipEV; ICM bật lại khi áp dụng được/.test(off1), off1);
  const dis = await icmRadio().isDisabled();
  const desc = await icmRadio().getAttribute('aria-describedby');
  const ttl = await icmRadio().getAttribute('title');
  log('U-5 disabled ICM radio: aria-describedby="pfs-model-off", no title, actionable copy', dis && desc === 'pfs-model-off' && ttl === null && /chọn 15, 20, 25, 30, 40, 50 hoặc 60bb/.test(off1), `desc=${desc} title=${ttl}`);
  const lblColor = await page.evaluate(() => { const l = document.querySelector('input[name=pfs-model]:disabled')?.closest('label'); return l ? getComputedStyle(l).cursor : null; });
  log('U-5 disabled label cursor not-allowed', lblColor === 'not-allowed', String(lblColor));
  await chipRadio().click(); // real click on an already-checked radio
  await page.waitForTimeout(200);
  const off2 = await txt('.pf-model-off');
  log('T-3 click chipEV while ICM disabled: remembered-ICM note goes away', !/Đang hiển thị chipEV/.test(off2), off2);
  await quick('25');
  await settle('chipEV').catch(() => {});
  log('T-3 back to 25bb stays chipEV after picking chipEV', /— chipEV/.test(await title()) && !(await icmRadio().isChecked()), await title());
  // and without the click: remembered ICM comes back (intended)
  await icmRadio().check();
  await settle('ICM');
  await page.getByLabel('Stack khác (bb)').fill('27');
  await page.getByRole('button', { name: 'Giải 27bb' }).click();
  await settle('chipEV');
  await quick('25');
  await settle('ICM').catch(() => {});
  log('T-3 without clicking chipEV the remembered ICM comes back at 25bb (documented behaviour)', /— ICM/.test(await title()), await title());

  // --- T-1 satellite all seated
  const settings = async (fn) => {
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await fn(d);
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
  };
  const field = (d, l) => d.locator('label.field', { hasText: l });
  await settings(async (d) => {
    await field(d, 'Loại giải').locator('select').selectOption({ label: 'Satellite' });
    await page.waitForTimeout(200);
    await field(d, 'Số ghế (seat)').locator('input').fill('20');
    await field(d, 'Số người còn lại').locator('input').fill('15');
  });
  const off3 = await txt('.pf-model-off');
  log('T-1 satellite all seated: prefix once', (off3.match(/ICM không áp dụng/g) || []).length === 1 && /đều có ghế/.test(off3), off3);
  await settings(async (d) => { await field(d, 'Loại giải').locator('select').selectOption({ label: 'Freezeout' }); });
  await page.close();

  // --- U-4 / U-9 / U-13 at 375px touch
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const mp = await ctx.newPage();
  await openStudy(mp);
  await mp.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
  await mp.getByRole('radio', { name: /^ICM/ }).check();
  await mp.waitForFunction(() => /— ICM/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 180000 });
  for (const hand of ['AKs', 'Q5s', '72o']) {
    const cell = mp.locator('.pf-grid .pf-cell', { hasText: new RegExp('^' + hand + '$') }).first();
    await cell.tap().catch(() => cell.click());
    await mp.waitForTimeout(200);
    const dims = await mp.evaluate(() => {
      const t = document.querySelector('.pf-detail table'); const d = document.querySelector('.pf-detail');
      const best = document.querySelector('.pf-detail .pf-best-text');
      return { tSW: t?.scrollWidth, dCW: d?.clientWidth, dSW: d?.scrollWidth, docSW: document.documentElement.scrollWidth, head: document.querySelector('.pf-detail h4, .pf-detail caption, .pf-detail p')?.textContent, bestW: best ? best.getBoundingClientRect().width : null };
    });
    log(`U-4 375px detail table ${hand}: no horizontal overflow`, dims.dSW <= dims.dCW && dims.docSW <= 375 && (dims.bestW === null || dims.bestW <= 1), JSON.stringify(dims));
  }
  const lh = await mp.evaluate(() => [...document.querySelectorAll('.pf-model label')].map((l) => Math.round(l.getBoundingClientRect().height)));
  log('U-9 model labels ≥ 40px on touch', lh.length === 2 && lh.every((h) => h >= 40), JSON.stringify(lh));
  log('U-13 fieldset/legend "Mô hình:"', (await mp.locator('fieldset.pf-model legend').textContent()).trim() === 'Mô hình:');
  const sit375 = await mp.locator('.pf-icm-situation').textContent();
  log('U-7 situation line visible at 375px', (await mp.locator('.pf-icm-situation').isVisible()) && sit375.length > 0, sit375.trim());
  await mp.screenshot({ path: '/tmp/b44b-375.png', fullPage: false });
  await ctx.close();

  // --- Regression sweep: every node and hero, both models, 8-max mid, 25 / 40bb
  if (SWEEP) {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    await openStudy(p);
    const kinds = ['Open (RFI)', 'Gặp open raise', 'Gặp open shove', 'Gặp 3-bet', 'Gặp 3-bet shove', 'Gặp 4-bet', 'Gặp 4-bet shove', 'Gặp 5-bet shove'];
    const counts = { ok: 0, fail: 0, missing: 0, rare: 0, chipNone: 0, chipRare: 0 };
    for (const model of ['chipEV', 'ICM']) {
      if (model === 'ICM') await p.getByRole('radio', { name: /^ICM/ }).check(); else await p.getByRole('radio', { name: 'chipEV', exact: true }).click();
      for (const stack of (process.env.STACKS || '25,40').split(',')) {
        await p.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: stack, exact: true }).click();
        for (const k of kinds) {
          await p.getByRole('radio', { name: k, exact: true }).check();
          const heroes = await p.getByLabel('Vị trí hero').locator('option').allTextContents();
          for (const h of heroes) {
            await p.getByLabel('Vị trí hero').selectOption({ label: h });
            const name = `${model} ${stack}bb ${k} ${h}`;
            try {
              await p.waitForFunction((mm) => document.querySelector('.pf-missing') || (new RegExp('— ' + mm).test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]') && !document.querySelector('.pfs-results > .warn')), model, { timeout: 180000 });
            } catch (e) { counts.fail++; log(name, false, 'timeout'); continue; }
            const s = await p.evaluate(() => ({
              missing: !!document.querySelector('.pf-missing'),
              rare: !!document.querySelector('.st-rare:not(.pf-missing)'),
              title: document.querySelector('h3.pf-title')?.textContent || '',
              cmp: document.querySelector('.pf-compare')?.textContent || '',
              moved: document.querySelectorAll('.pf-grid .pf-moved').length,
              sit: document.querySelector('.pf-icm-situation')?.textContent || '',
              cells: document.querySelectorAll('.pf-grid .pf-cell').length,
              summary: document.querySelector('.pf-summary')?.textContent || '',
            }));
            if (s.missing) { counts.missing++; counts.ok++; continue; }
            const problems = [];
            if (!s.rare && s.cells !== 169) problems.push('cells ' + s.cells);
            if (s.rare && s.cells !== 0) problems.push('rare node shows a grid');
            if (s.rare) counts.rare++;
            if (model === 'chipEV') {
              if (s.cmp || s.moved || s.sit) problems.push('ICM artefacts in chipEV view');
            } else {
              if (!s.sit) problems.push('no situation line');
              if (!s.rare) {
                if (!s.cmp) problems.push('no comparison line');
                else if (/chipEV không đến được/.test(s.cmp)) counts.chipNone++;
                else if (/chipEV hiếm khi/.test(s.cmp)) counts.chipRare++;
                else {
                  const pairs = [...s.cmp.matchAll(/([\d.,]+)% → ([\d.,]+)%/g)].map((x) => [parseFloat(x[1].replace(',', '.')), parseFloat(x[2].replace(',', '.'))]);
                  const cs = pairs.reduce((a, x) => a + x[0], 0), is = pairs.reduce((a, x) => a + x[1], 0);
                  if (Math.abs(cs - 100) > 1.5 || Math.abs(is - 100) > 1.5) problems.push(`sums chip ${cs.toFixed(1)} icm ${is.toFixed(1)}`);
                  const mm = /(\d+) loại tay đổi/.exec(s.cmp);
                  if ((mm ? +mm[1] : 0) !== s.moved) problems.push(`moved ${s.moved} vs line ${mm ? mm[1] : 0}`);
                }
              }
            }
            if (problems.length) { counts.fail++; log(name, false, problems.join('; ') + ' | ' + s.cmp.slice(0, 200)); } else counts.ok++;
          }
        }
        await p.getByRole('radio', { name: 'Open (RFI)', exact: true }).check();
      }
    }
    log('regression sweep: all nodes/heroes, chipEV + ICM, ' + (process.env.STACKS || '25,40') + 'bb', counts.fail === 0, JSON.stringify(counts));
    await p.close();
  }

  log('no pageerror / console errors', errors.length === 0, errors.join(' || ').slice(0, 1500));
  await browser.close();
  console.log(`\n${out.filter((r) => r.ok).length}/${out.length} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
