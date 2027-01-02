// "Gặp shove và call", always calling, until somebody goes all-in over the call: node qa/scripts/r14-realism-drill.cjs <base> <seconds> <stage>
const { chromium } = require('playwright');
(async () => {
  const [base, secs, stage = 'mid'] = process.argv.slice(2), b = await chromium.launch(), page = await b.newPage({ viewport: { width: 390, height: 844 } }), errors = [], t0 = Date.now();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base); await page.getByRole('button', { name: 'Luyện tập' }).or(page.getByRole('link', { name: 'Luyện tập' })).first().click();
  await page.getByRole('button', { name: 'Gặp shove và call' }).or(page.getByRole('link', { name: 'Gặp shove và call' })).first().click();
  await page.locator('.tr-run-config select').selectOption(stage); await page.getByRole('button', { name: 'Bắt đầu luyện' }).click();
  let n = 0, twice = 0, over = 0, noGrade = 0, noteMissing = 0;
  const text = async () => (await page.locator('.dr-spot').first().innerText()).replace(/\s*\n\s*/g, ' / ');
  while (Date.now() - t0 < +secs * 1000) {
    await page.locator('.dr-actions button:not([disabled])').first().waitFor({ timeout: 15000 }); n++;
    const t = await text(); if (/all-in lại \d/.test(t.split('Bạn ở')[0])) over++;
    if (/All-in lại/.test(t) && !/Raise nhỏ hơn all-in/.test(t)) noteMissing++;
    await page.locator('.dr-actions button', { hasText: /^(Call|Check)/ }).first().click(); await page.waitForTimeout(60);
    await page.waitForFunction(() => document.querySelector('.tr-result') || document.querySelector('.dr-actions button:not([disabled])'), null, { timeout: 15000 });
    if (!(await page.locator('.tr-result').count())) {
      twice++; const q = await text(); console.log('\nAGAIN', q.slice(q.search(/[A-Z+\d]+ shove/))); if (twice === 1) await page.screenshot({ path: '/tmp/r14-drill-again.png', fullPage: true });
      await page.locator('.dr-actions button', { hasText: twice % 2 ? /^Fold/ : /^Call/ }).first().click(); await page.locator('.tr-result').waitFor({ timeout: 15000 });
      const d = await text(); console.log(' =>', d.slice(d.indexOf('Bạn ở')));
    }
    if (/không chấm/.test(await text())) noGrade++;
    await page.getByRole('button', { name: /Câu tiếp/ }).click();
  }
  console.log({ n, 'all-in lại before him': over, twice, noGrade, noteMissing, errors }); console.log((await page.locator('.drill .panel').last().innerText()).slice(0, 200)); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
