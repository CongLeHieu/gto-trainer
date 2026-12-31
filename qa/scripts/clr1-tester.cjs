// CLR-1 tester browser checks (B-94, B-95, B-96, B-107, B-108). Usage: node qa/scripts/clr1-tester.cjs [baseUrl]
// Expects `npx vite preview --bypass-lock --port 4173`.
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
let failed = 0;
const rec = (name, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const PLACES = { Trainer: ['Luyện tập', 'Push/fold ≤ 20bb'], Preflop: ['Luyện tập', 'Preflop 15–60bb'], Plan: ['Hôm nay'], ICM: ['Tra cứu', 'ICM'] };
async function tab(page, name) {
  const [section, view] = PLACES[name];
  await page.locator('.main-nav button', { hasText: section }).click();
  if (view) await page.locator('.section-nav').getByRole('button', { name: view, exact: true }).click();
}
const N_PF = +(process.env.N_PF || 24), N_PFD = +(process.env.N_PFD || 50);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  await tab(page, 'Trainer');
  await page.waitForSelector('text=Drill giải đấu');

  // ---- Push/fold drill Cấp 1: level progress shows Accuracy N/100 ----
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await page.waitForSelector('.dr-spot .hand .card', { timeout: 60000 });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('KeyF');
  await page.waitForSelector('.dr-feedback');
  const sess1 = await page.locator('.dr-session').textContent();
  rec('B-108: Cấp 1 level progress "Accuracy N/100" (integer)', /Accuracy \d+\/100/.test(await page.locator('.dr-level').first().textContent()), (await page.locator('.dr-level').first().textContent()).slice(0, 160));
  // D-4 (fixer): one item "EV mất: Xbb (Ybb /100 QĐ)", the rate only from 10 decisions on (RATE_MIN_N); 1 decision here.
  const sl1 = sess1.slice(sess1.indexOf('Quyết định:'));
  rec('B-108: session line "Accuracy: N/100" integer, no /100 QĐ rate below 10 decisions', /Accuracy: \d+\/100/.test(sl1) && /EV mất: [\d.]+bb/.test(sl1) && !/\/100 QĐ/.test(sl1) && !/bb\/100/.test(sl1), sl1.slice(0, 200));

  // ---- Cấp 3, Bàn ngẫu nhiên (U-3 repro): stage label vs players left vs seats ----
  await page.locator('.dr-config summary').click();
  await page.getByLabel('Độ khó').selectOption('3');
  await page.getByRole('button', { name: /Áp dụng & chia lại|Chia lại/ }).click();
  const headers = [], verdicts = [];
  let bad = [];
  for (let i = 0; i < N_PF; i++) {
    await page.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback'), null, { timeout: 90000 });
    const sum = (await page.locator('.dr-summary').textContent()).replace(/\s+/g, ' ').trim();
    const seats = await page.locator('.dr-seat').count();
    headers.push(sum);
    const m = sum.match(/còn ([\d,]+)\/([\d,]+) người/);
    const left = m ? +m[1].replace(/,/g, '') : NaN;
    const ftb = /Bubble bàn cuối/.test(sum), ft = /Bàn cuối \(final table\)/.test(sum);
    const tm = sum.match(/giải (\d)-max/) || sum.match(/· (\d)-max ·/);
    const T = tm ? +tm[1] : NaN;
    if (ftb && !(left === T + 1 && new RegExp(`bàn ${seats} người \\(giải ${T}-max\\)`).test(sum))) bad.push(`FTB ${seats} seats: ${sum}`);
    if (ft && !ftb && left > seats) bad.push(`FT ${seats} seats: ${sum}`);
    if (/\d\.\d{3}\//.test(sum) || /còn \d+\.\d{3}/.test(sum)) bad.push(`vi-VN number: ${sum}`);
    if (!m) bad.push(`no "còn N/M": ${sum}`);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press(i % 2 ? 'KeyF' : (await page.locator('.dr-spot button.dr-play').textContent()).trim().startsWith('Shove') ? 'KeyS' : 'KeyC');
    await page.waitForSelector('.dr-feedback');
    verdicts.push({ sum, fb: (await page.locator('.dr-feedback').innerText()) });
    await page.keyboard.press('Space');
  }
  await page.waitForFunction(() => document.querySelector('.dr-spot .hand .card'), null, { timeout: 90000 });
  const stagesSeen = [...new Set(headers.map((h) => h.split(' · ')[0]))];
  rec(`B-95: ${N_PF} Cấp 3 random-table headers: stage / table / players left agree`, bad.length === 0, bad.slice(0, 4).join(' || ') + ` | stages seen: ${stagesSeen.join(', ')}`);
  console.log('   sample headers:', [...new Set(headers.filter((h) => /Bubble bàn cuối|Bàn cuối/.test(h)).map((h) => h.slice(0, 110)))].slice(0, 6).join(' || '));

  // B-107: verdict in bb; $EV row muted, ≤ 2 decimals; % pool 2 decimals; no 4-decimal %.
  let vbad = [];
  let icmSeen = 0;
  for (const { sum, fb } of verdicts) {
    const line = fb.split('\n').find((l) => /tốt nhất là|EV cao hơn một chút là/.test(l)) || '';
    if (/ — mất /.test(line) && !/ — mất (≈ )?[\d.]+bb/.test(line) && !/một ghế/.test(line)) vbad.push(`verdict not bb-first: ${line}`);
    if (/% pool/.test(line)) vbad.push(`% pool in verdict line: ${line}`);
    if (/\d\.\d{4}%/.test(fb)) vbad.push(`4-decimal %: ${fb.slice(0, 200)}`);
    const ev = fb.match(/\$EV[^\n]*/);
    if (/ICM/.test(sum)) {
      icmSeen++;
      if (!ev) vbad.push(`ICM without $EV row: ${sum}`);
      else if (/\d\.\d{3,} buy-in/.test(ev[0]) && !/0\.00\d+ buy-in/.test(ev[0])) vbad.push(`>2 decimals: ${ev[0]}`);
      else if (/\d,\d{1,2} buy-in/.test(ev[0])) vbad.push(`comma decimal: ${ev[0]}`);
    }
  }
  rec(`B-107: verdict lines lead with bb, $EV / % pool only in the EV-table row (${icmSeen} ICM spots)`, vbad.length === 0 && icmSeen > 0, vbad.slice(0, 3).join(' || '));
  const lastIcm = verdicts.filter((v) => /ICM/.test(v.sum)).pop();
  if (lastIcm) console.log('   sample ICM feedback:', lastIcm.fb.replace(/\n+/g, ' | ').slice(0, 400));
  const mutedRow = await page.locator('.dr-feedback').count() ? null : null; // feedback gone after Space
  void mutedRow;

  // Session report groups use the header labels.
  await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
  await page.waitForSelector('.dr-report h3', { timeout: 15000 });
  const rep = await page.locator('.dr-report').innerText();
  const repLabels = stagesSeen.filter((s) => !rep.includes(s));
  rec('B-95: session report lists every stage label shown in the headers', repLabels.length === 0, `missing: ${repLabels.join(', ')}`);
  rec('B-108: session report Accuracy column header "/100" and integer cells', /Accuracy \/100/.test(rep) && !/\t\d+\.\d\t/.test(rep), rep.slice(0, 200).replace(/\n/g, ' | '));
  await page.getByRole('button', { name: 'Đóng báo cáo' }).click();
  const hist = await page.locator('.dr-history').innerText();
  const histRows = hist.split('\n').filter((l) => /\t/.test(l));
  rec('B-108: push/fold local history "Accuracy /100", integer accuracy cells', /Accuracy \/100/.test(hist) && histRows.every((l) => !/\t\d+\t\d+\.\d\t/.test(l)), histRows.slice(0, 3).join(' | '));

  // ---- Preflop drill: Accuracy in history, best ≠ top EV verdict ----
  await tab(page, 'Preflop');
  await page.waitForSelector('text=Drill preflop 15–60bb');
  // Deep stacks make the tie rule (BEST_TIE_BB) likely; try Tự chọn with 40–60bb if available.
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  const tops = [], contradictions = [];
  for (let i = 0; i < N_PFD; i++) {
    await page.locator('.pfd-act').first().waitFor({ timeout: 90000 });
    const nb = await page.locator('.pfd-act').count();
    await page.locator('.pfd-act').nth(i % nb).click();
    await page.locator('.dr-feedback').waitFor({ timeout: 10000 });
    const verdict = (await page.locator('.dr-feedback p[role=status]').innerText()).replace(/\s+/g, ' ');
    // Parse the EV table: rows "Action  EV".
    const rows = await page.locator('.dr-feedback tbody tr').allInnerTexts();
    const evs = rows.map((r) => { const c = r.split('\t'); const v = (c[1] || '').match(/[+−-]?\d+\.\d+/); return [c[0].trim(), v ? +v[0].replace('−', '-') : NaN]; }).filter(([, v]) => Number.isFinite(v));
    const bestName = (verdict.match(/tốt nhất là (\S+)/) || verdict.match(/^\S+ (\S+) là lựa chọn tốt nhất/) || [])[1];
    if (evs.length && bestName) {
      const max = Math.max(...evs.map(([, v]) => v));
      const bestRow = evs.find(([k]) => k.startsWith(bestName));
      if (bestRow && bestRow[1] < max - 1e-9 && !/coi (hai lựa chọn )?là ngang nhau|EV chênh dưới 0\.01bb/.test(verdict)) contradictions.push(`${verdict} | ${rows.join(' / ')}`);
    }
    if (/coi (hai lựa chọn )?là ngang nhau|EV chênh dưới 0\.01bb/.test(verdict)) tops.push(`${verdict} | ${rows.join(' / ').replace(/\t/g, ' ')}`);
    if (/EV cao hơn 0\.00bb|hơn \S+ 0\.00bb/.test(verdict)) contradictions.push(`0.00bb edge: ${verdict}`);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !document.querySelector('.drill .dr-feedback') && !document.querySelector('.drill .pfd-busy'), null, { timeout: 90000 });
  }
  rec(`B-94: ${N_PFD} preflop answers: verdict never names a best below the table's top EV without the tie note`, contradictions.length === 0, contradictions.slice(0, 3).join(' || '));
  console.log(`   tie notes seen: ${tops.length}`, tops.slice(0, 4).join(' || '));
  const ph = await page.locator('.dr-history').innerText();
  rec('B-108: preflop history "Accuracy /100", integer cells', /Accuracy \/100/.test(ph) && !ph.split('\n').some((l) => /\t\d+\t\d+\.\d\t/.test(l)), ph.split('\n').slice(0, 4).join(' | '));
  const pfSess = await page.locator('.drill .panel').nth(1).innerText();
  const pfl = pfSess.slice(pfSess.indexOf('Quyết định:'));
  rec('B-108: preflop session line Accuracy integer /100, "EV mất: Xbb (Ybb /100 QĐ)" (50 decisions)', /Accuracy: \d+\/100/.test(pfl) && /EV mất: [\d.]+bb \([\d.]+bb \/100 QĐ\)/.test(pfl) && !/bb\/100/.test(pfl), pfl.slice(0, 200).replace(/\n/g, ' | '));

  // ---- Training plan (Hôm nay) ----
  await tab(page, 'Plan');
  await page.waitForTimeout(1500);
  const plan = await page.locator('main').innerText();
  rec('B-108: Hôm nay has no "bb/100" and no "tay lệch"', !/bb\/100/.test(plan) && !/tay lệch hoặc sai/.test(plan), (plan.match(/.{0,60}(EV mất \/100 QĐ|Accuracy).{0,60}/) || [''])[0]);
  console.log('   plan excerpt:', (plan.match(/[^\n]*(quyết định lệch|Accuracy \/100|EV mất \/100 QĐ)[^\n]*/g) || []).slice(0, 4).join(' | '));

  // ---- ICM tab (B-96 deferred to UX-3a): report the number format seen ----
  await tab(page, 'ICM');
  await page.waitForTimeout(2500);
  const icm = await page.locator('main').innerText();
  const viNums = icm.match(/\b\d+,\d{1,2}\b(?!\d)|\b\d{1,3}\.\d{3}\b(?! ?bb)/g) || [];
  rec('B-96: ICM tab numbers use "." decimals / "," thousands (no vi-VN "3,53" / "1.000")', viNums.length === 0, viNums.slice(0, 8).join(' '));

  rec('no pageerror / console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
