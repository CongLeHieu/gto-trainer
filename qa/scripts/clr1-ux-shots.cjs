// CLR-1 ux-critic screenshots. Usage: node qa/scripts/clr1-ux-shots.cjs [baseUrl] -> qa/reports/CLR-1/ux/
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:4175/';
const OUT = path.join(__dirname, '../reports/CLR-1/ux');
const PLACES = { Trainer: ['Luyện tập', 'Push/fold ≤ 20bb'], Preflop: ['Luyện tập', 'Preflop 15–60bb'], Plan: ['Hôm nay'], ICM: ['Tra cứu', 'ICM'], Study: ['Tra cứu', 'Lời giải'] };
async function tab(page, name) {
  const [section, view] = PLACES[name];
  await page.locator('.main-nav button', { hasText: section }).click();
  if (view) await page.locator('.section-nav').getByRole('button', { name: view, exact: true }).click();
}
const shot = (p, n, full = false) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full });
const info = {};

(async () => {
  const browser = await chromium.launch();
  for (const [w, h, tag] of (process.env.ONLY_D ? [[1280, 800, 'd']] : process.env.ONLY_M ? [[390, 844, 'm']] : [[1280, 800, 'd'], [390, 844, 'm']])) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE);
    // Preflop Study
    await tab(page, 'Study');
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await shot(page, `${tag}-study-first`);
    await shot(page, `${tag}-study-full`, true);
    const why = page.locator('details#pfs-why');
    await why.scrollIntoViewIfNeeded();
    await shot(page, `${tag}-study-why-closed`);
    info[`${tag}-why-summary`] = await why.locator('summary').evaluate((s) => ({ h: s.getBoundingClientRect().height, w: s.scrollWidth, cw: s.clientWidth, txt: s.textContent }));
    info[`${tag}-scrollW`] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    info[`${tag}-modelnote`] = await page.locator('.pfs-results .pf-model-note').first().innerText().catch(() => '');
    await page.locator('.pfs-results .pf-model-note button', { hasText: 'Vì sao?' }).click();
    await page.waitForTimeout(500);
    await shot(page, `${tag}-study-why-open`);
    info[`${tag}-gridTop`] = await page.locator('.pf-grid').evaluate((g) => g.getBoundingClientRect().top + scrollY);
    info[`${tag}-resultsTop`] = await page.locator('.pfs-results').evaluate((g) => g.getBoundingClientRect().top + scrollY);
    info[`${tag}-whyTop`] = await why.evaluate((g) => g.getBoundingClientRect().top + scrollY);
    info[`${tag}-pageH`] = await page.evaluate(() => document.documentElement.scrollHeight);

    // Push/fold drill Cấp 3 (ICM)
    await tab(page, 'Trainer');
    await page.waitForSelector('text=Drill giải đấu');
    if (tag === 'm') await page.getByLabel('Độ khó').selectOption('3');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await page.waitForSelector('.dr-spot .hand .card', { timeout: 60000 });
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('KeyF');
    await page.waitForSelector('.dr-feedback');
    await page.locator('.dr-feedback').scrollIntoViewIfNeeded();
    await shot(page, `${tag}-pf-c1-feedback`);
    info[`${tag}-c1-fb`] = await page.locator('.dr-feedback').innerText();
    info[`${tag}-c1-session`] = await page.locator('.dr-session').innerText().catch(() => '');
    info[`${tag}-c1-level`] = await page.locator('.dr-level').first().innerText().catch(() => '');
    await page.locator('.dr-session').scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, `${tag}-pf-c1-session`);
    if (tag === 'd') { const s = page.locator('.dr-config summary >> visible=true'); if (await s.count()) await s.first().click(); else { await page.locator('.dr-config').first().evaluate((d) => { d.open = true; let p = d.parentElement; while (p) { if (p.tagName === 'DETAILS') p.open = true; p = p.parentElement; } }); } }
    if (tag === 'd') { await page.getByLabel('Độ khó').selectOption('3');
    await page.getByRole('button', { name: /Áp dụng & chia lại|Chia lại/ }).click(); } else await page.keyboard.press('Space');
    let got = 0;
    for (let i = 0; i < 30 && got < 2; i++) {
      await page.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback'), null, { timeout: 90000 });
      const sum = await page.locator('.dr-summary').textContent();
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      // play the wrong-ish action: alternate
      const play = (await page.locator('.dr-spot button.dr-play').textContent()).trim();
      await page.keyboard.press(i % 2 ? 'KeyF' : play.startsWith('Shove') ? 'KeyS' : 'KeyC');
      await page.waitForSelector('.dr-feedback');
      const fb = await page.locator('.dr-feedback').innerText();
      if (/ICM/.test(sum) && / — mất /.test(fb)) {
        await page.locator('.dr-feedback').scrollIntoViewIfNeeded();
        await shot(page, `${tag}-pf-c3-icm-feedback-${got}`);
        await page.locator('.dr-summary').scrollIntoViewIfNeeded();
        await shot(page, `${tag}-pf-c3-icm-spot-${got}`);
        info[`${tag}-c3-fb-${got}`] = sum.trim() + '\n---\n' + fb;
        info[`${tag}-c3-muted-${got}`] = await page.locator('.dr-feedback tr.muted td').evaluateAll((tds) => tds.map((t) => { const cs = getComputedStyle(t); return [t.textContent, cs.color, cs.backgroundColor, cs.fontSize]; }));
        got++;
      }
      await page.keyboard.press('Space');
    }
    await page.waitForFunction(() => document.querySelector('.dr-spot .hand .card'), null, { timeout: 90000 });
    await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
    await page.waitForSelector('.dr-report h3', { timeout: 15000 });
    await shot(page, `${tag}-pf-report`);
    info[`${tag}-report`] = (await page.locator('.dr-report').innerText()).slice(0, 1500);
    await page.getByRole('button', { name: 'Đóng báo cáo' }).click();
    await page.locator('.dr-history').scrollIntoViewIfNeeded();
    await shot(page, `${tag}-pf-history`);
    info[`${tag}-session-c3`] = await page.locator('.dr-session').innerText().catch(() => '');

    // Preflop drill
    await tab(page, 'Preflop');
    await page.waitForSelector('text=Drill preflop 15–60bb');
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    for (let i = 0; i < 4; i++) {
      await page.locator('.pfd-act').first().waitFor({ timeout: 90000 });
      await page.locator('.pfd-act').first().click();
      await page.locator('.dr-feedback').waitFor({ timeout: 10000 });
      if (i === 3 || / — EV mất /.test(await page.locator('.dr-feedback p[role=status]').innerText())) {
        await page.locator('.dr-feedback').scrollIntoViewIfNeeded();
        await shot(page, `${tag}-pfd-feedback`);
        info[`${tag}-pfd-fb`] = await page.locator('.dr-feedback').innerText();
        break;
      }
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('Space');
      await page.waitForFunction(() => !document.querySelector('.drill .dr-feedback') && !document.querySelector('.drill .pfd-busy'), null, { timeout: 90000 });
    }
    // Plan
    await tab(page, 'Plan');
    await page.waitForTimeout(1500);
    await shot(page, `${tag}-plan`, true);
    info[`${tag}-plan`] = (await page.locator('main').innerText()).slice(0, 2500);
    // ICM tab
    await tab(page, 'ICM');
    await page.waitForTimeout(2500);
    await shot(page, `${tag}-icm`);
    info[`${tag}-errs`] = errs;
    await page.close();
  }
  await browser.close();
  console.log(JSON.stringify(info, null, 1));
})();
