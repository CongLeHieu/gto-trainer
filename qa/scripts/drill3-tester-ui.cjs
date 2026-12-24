// DRILL-3 tester UI check: final-table note + table sizes, Cấp 1 run, both-node-types run, settings with small fields.
// Usage: node qa/scripts/drill3-tester-ui.cjs [url] (vite preview on 4173)
const { chromium } = require('playwright');
const URL_ = process.argv[2] || 'http://localhost:4173/';
let bad = 0;
const rec = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ' -- ' + d : ''}`); };
(async () => {
  const b = await chromium.launch();
  const open = async () => {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errors = [];
    p.on('pageerror', (e) => errors.push('pageerror ' + e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto(URL_); await p.locator('.dr-start').waitFor(); return { p, errors };
  };
  const notes = (p) => p.locator('.dr-config p.muted.small').allTextContents();
  const play = async (p, n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      await p.waitForFunction(() => (document.querySelector('.dr-spot .hand .card') && !document.querySelector('.dr-feedback')) || [...document.querySelectorAll('.drill .error')].some((e) => !e.closest('.dr-feedback')), null, { timeout: 120000 });
      const s = await p.evaluate(() => ({ prompt: document.querySelector('.dr-prompt')?.textContent ?? '', summary: document.querySelector('.dr-summary')?.textContent ?? '', seats: document.querySelectorAll('.dr-seat').length, txt: [...document.querySelectorAll('.dr-seat')].map((e) => e.textContent.trim()).join(' / '), err: [...document.querySelectorAll('.drill .error')].filter((e) => !e.closest('.dr-feedback')).map((e) => e.textContent).join() }));
      if (s.err) { out.push(s); break; }
      await p.waitForTimeout(400);
      const call = /call hay fold\?/i.test(s.prompt);
      await p.keyboard.press(i % 2 ? 'f' : call ? 'c' : 's');
      await p.locator('.dr-feedback').waitFor({ timeout: 20000 });
      s.fb = (await p.locator('.dr-feedback').innerText()).slice(0, 200); s.call = call; out.push(s);
      await p.keyboard.press(' ');
    }
    return out;
  };
  const custom = async (p, stage, seats) => {
    await p.getByLabel('Độ khó').selectOption('custom');
    if (!await p.getByLabel('Giai đoạn').isVisible()) await p.locator('.dr-config summary').click();
    await p.getByLabel('Giai đoạn').selectOption(stage); await p.getByLabel('Số ghế').selectOption(String(seats));
  };
  { // final table, both node types
    const { p, errors } = await open();
    for (const n of [9, 8, 6, 2]) { await custom(p, 'finalTable', n); const t = (await notes(p)).filter((x) => /Bàn cuối còn|chỉ còn/.test(x)); rec(`final table ${n} seats: note`, n === 2 ? !t.length : t.length === 1 && t[0].includes(`từ 3 đến ${n} người`), t.join(' | ') || '(none)'); }
    for (const st of ['early', 'mid', 'bubble', 'itm']) { await custom(p, st, 8); const t = (await notes(p)).filter((x) => /Bàn cuối còn|chỉ còn/.test(x)); rec(`${st}: no players-left note at 1,000 runners`, !t.length, t.join()); }
    await custom(p, 'finalTable', 8); await p.screenshot({ path: '/tmp/d3/ft-config.png' });
    await p.evaluate(() => document.activeElement.blur()); await p.locator('.dr-start').click();
    const r = await play(p, 16), sizes = r.map((s) => s.seats);
    rec('final table: sizes vary within 3–8', new Set(sizes).size >= 3 && sizes.every((x) => x >= 3 && x <= 8), sizes.join(','));
    rec('final table: no error row', r.every((s) => !s.err), r.map((s) => s.err).join(''));
    rec('both node types: open and call dealt', r.some((s) => s.call) && r.some((s) => !s.call), r.map((s) => (s.call ? 'C' : 'O')).join(''));
    console.log('NOTE ', r[0].summary, '|', r[0].txt); await p.screenshot({ path: '/tmp/d3/ft-run.png' });
    rec('final table: no console errors', !errors.length, errors.join(' | ')); await p.context().close();
  }
  { // Cấp 1
    const { p, errors } = await open(); await p.getByLabel('Độ khó').selectOption('1'); await p.evaluate(() => document.activeElement.blur());
    await p.locator('.dr-start').click(); const r = await play(p, 12);
    const bbs = r.map((s) => +((s.prompt.match(/ở (?:BTN|SB) \(([\d.,]+)bb/) || [])[1] || 'NaN').replace(',', '.'));
    rec('Cấp 1: 12 hands, open from BTN / SB at 8–13bb', bbs.length === 12 && bbs.every((x) => x >= 8 && x <= 13), bbs.join(','));
    rec('Cấp 1: every summary mid stage', r.every((s) => /Giữa giải/.test(s.summary)), r[0].summary);
    rec('Cấp 1: no console errors', !errors.length, errors.join(' | ')); await p.context().close();
  }
  { // both node types, mid
    const { p, errors } = await open(); await custom(p, 'mid', 6); await p.evaluate(() => document.activeElement.blur());
    await p.locator('.dr-start').click(); const r = await play(p, 20);
    rec('mid both node types: 20 hands, open and call', r.length === 20 && r.some((s) => s.call) && r.some((s) => !s.call), r.map((s) => (s.call ? 'C' : 'O')).join(''));
    console.log('NOTE ', r.slice(0, 3).map((s) => s.summary).join(' || '));
    rec('mid both: no console errors', !errors.length, errors.join(' | ')); await p.context().close();
  }
  await b.close(); console.log(bad ? `${bad} failed` : 'all passed');
})().catch((e) => { console.error(e); process.exit(1); });
