// B-45 tester: headless checks of the preflop drill 15–60bb. Usage: node qa/scripts/b45-tester-drill.cjs [baseUrl] [section...]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const ONLY = process.argv.slice(3);
const out = [];
const rec = (name, ok, info = '') => { out.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  -- ' + String(info).slice(0, 300) : ''}`); };
const DEF = { tableSize: 8, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'mid', startingStackBb: 100, heroSeat: 1, buttonSeat: 1, site: 'gg', open: { openBb: 2, sb: 'limpRaise' }, playersLeft: 500, avgStackBb: 40 };
const env = (s) => JSON.stringify({ v: 2, updatedAt: 1, settings: { ...DEF, ...s } });
const KINDS = ['rfi', 'vsRaise', 'vsJam', 'vs3bet', 'vs3betJam', 'vs4bet', 'vs4betJam', 'vs5bet'];
const TITLE = { rfi: /open \(RFI\)/, vsRaise: / vs \S+ open /, vsJam: / vs \S+ shove/, vs3bet: / vs \S+ 3-bet \d/, vs3betJam: / vs \S+ 3-bet shove/, vs4bet: / vs \S+ 4-bet \d/, vs4betJam: / vs \S+ 4-bet shove/, vs5bet: / vs \S+ 5-bet shove/ };

async function open(browser, { settings = {}, config, viewport, store } = {}) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') p.errs.push('console: ' + m.text()); });
  await ctx.addInitScript(([s, c, extra]) => {
    if (sessionStorage.getItem('init')) return; sessionStorage.setItem('init', '1');
    localStorage.setItem('gto.tournamentSettings:anon', s);
    localStorage.setItem('gto.trainerView', 'preflop');
    localStorage.setItem('gto.beginner', JSON.stringify({ on: false, seen: [] }));
    if (c !== undefined) localStorage.setItem('gto.pfDrillConfig', c);
    for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v);
  }, [env(settings), config === undefined ? undefined : (typeof config === 'string' ? config : JSON.stringify(config)), store]);
  await p.goto(BASE);
  await p.waitForSelector('text=Drill preflop 15–60bb', { timeout: 30000 });
  return p;
}
const session = async (p) => +((await p.locator('.drill .panel').nth(1).textContent()).match(/Quyết định: (\d+)/) || [0, 0])[1];
const waitHand = (p, t = 90000) => Promise.race([
  p.locator('.pfd-act').first().waitFor({ timeout: t }).then(() => 'ok'),
  p.locator('.drill [role=alert]').waitFor({ timeout: t }).then(async () => 'err: ' + await p.locator('.drill [role=alert]').textContent()),
]);
async function handInfo(p) {
  return p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      title: q('.dr-summary')?.textContent || '', prompt: q('.dr-prompt')?.textContent || '',
      btns: [...document.querySelectorAll('.pfd-act')].map((b) => b.textContent),
      seats: [...document.querySelectorAll('.dr-seat')].map((s) => s.className.replace('dr-seat ', '') + ':' + s.querySelector('.dr-act').textContent),
      cards: document.querySelectorAll('.dr-spot .hand .card').length,
      notes: [...document.querySelectorAll('.dr-spot > p.muted.small, .dr-spot p.warn')].map((x) => x.textContent),
    };
  });
}
const keyOf = (btn) => (btn.match(/\((\w)\)/) || [])[1];
function sane(h, kind) {
  const bad = [];
  const txt = h.title + h.prompt + h.btns.join('|') + h.seats.join('|');
  if (/NaN|undefined|Infinity|null/.test(txt)) bad.push('NaN/undefined in text');
  if (h.cards !== 2) bad.push('cards ' + h.cards);
  if (h.btns.length < 2) bad.push('btns ' + h.btns.length);
  if (h.seats.filter((s) => s.startsWith('dr-hero')).length !== 1) bad.push('hero seats');
  if (kind && !TITLE[kind].test(h.title)) bad.push('title kind mismatch');
  if (kind && /Jam|5bet/.test(kind) && h.btns.some((b) => /^(Raise|3-bet|4-bet|All-in)/.test(b))) bad.push('raise option facing all-in');
  if (new Set(h.btns.map(keyOf)).size !== h.btns.length) bad.push('duplicate keys');
  return bad;
}

const sections = {
  // Each node kind alone, every stack; answer with a letter key, then Space / Enter / click next.
  async kinds(browser) {
    for (const kind of KINDS) {
      const p = await open(browser, { config: { kinds: [kind], stacks: [15, 20, 25, 30, 40, 50, 60], model: 'chipEV', hardShare: 0.6 } });
      await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
      const issues = [], titles = new Set();
      let n = 0;
      for (let i = 0; i < 5; i++) {
        const w = await waitHand(p);
        if (w !== 'ok') { issues.push(w); break; }
        const h = await handInfo(p);
        titles.add(h.title.split(' · ')[0]);
        issues.push(...sane(h, kind).map((x) => `${x} [${h.title}]`));
        const j = i % h.btns.length;
        const k = keyOf(h.btns[j]);
        await p.keyboard.press(i % 2 ? k.toLowerCase() : k);
        await p.locator('.dr-feedback').waitFor({ timeout: 5000 });
        const chosen = (await p.locator('.pfd-act.dr-chosen').textContent()).replace(' ✓ tốt nhất', '');
        if (chosen !== h.btns[j]) issues.push(`key ${k} chose ${chosen} not ${h.btns[j]}`);
        const rows = await p.locator('.dr-feedback tbody tr').count();
        if (rows !== h.btns.length) issues.push(`rows ${rows}`);
        const best = await p.locator('.pfd-act .dr-best').count();
        if (best !== 1) issues.push(`best marks ${best}`);
        n++;
        // second key press after answer must not re-answer
        await p.keyboard.press(k);
        if (await session(p) !== n) issues.push(`session ${await session(p)} != ${n}`);
        const nextHow = i % 3;
        if (nextHow === 0) await p.keyboard.press('Space');
        else if (nextHow === 1) await p.keyboard.press('Enter');
        else await p.getByRole('button', { name: /^Tiếp/ }).click();
      }
      rec(`kind ${kind}: 5 hands, sane texts, key ↔ chosen button, feedback rows, session`, !issues.length && !p.errs.length, [...titles].join(' / ') + ' ' + issues.concat(p.errs).join('; '));
      await p.context().close();
    }
  },
  // Digits 1-4, number out of range, keys of absent actions, modifiers.
  async keys(browser) {
    const p = await open(browser, { config: { kinds: ['vsRaise'], stacks: [40], model: 'chipEV', hardShare: 0.6 } });
    await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await waitHand(p);
    let h = await handInfo(p);
    const issues = [];
    await p.keyboard.press('9'); await p.keyboard.press('Control+f'); await p.keyboard.press('x');
    if (await p.locator('.dr-feedback').count()) issues.push('9 / ctrl+f / x answered');
    const absent = ['F', 'C', 'R', 'A'].find((k) => !h.btns.some((b) => keyOf(b) === k));
    if (absent) { await p.keyboard.press(absent); if (await p.locator('.dr-feedback').count()) issues.push(`absent key ${absent} answered`); }
    for (let d = 1; d <= Math.min(4, h.btns.length); d++) {
      if (d > 1) { await p.keyboard.press('Space'); await waitHand(p); h = await handInfo(p); }
      if (d > h.btns.length) continue;
      await p.keyboard.press(String(d));
      await p.locator('.dr-feedback').waitFor({ timeout: 5000 });
      const chosen = (await p.locator('.pfd-act.dr-chosen').textContent()).replace(' ✓ tốt nhất', '');
      if (chosen !== h.btns[d - 1]) issues.push(`digit ${d} chose ${chosen}`);
    }
    // Space before answering: no next hand, no scroll
    await p.keyboard.press('Space'); await waitHand(p);
    const t0 = await handInfo(p);
    const y0 = await p.evaluate(() => scrollY);
    await p.keyboard.press('Space');
    const t1 = await handInfo(p);
    if (t0.title + t0.prompt !== t1.title + t1.prompt || (await p.locator('.dr-feedback').count())) issues.push('Space before answer changed hand');
    if (await p.evaluate(() => scrollY) !== y0) issues.push('Space scrolled');
    // Focus a config checkbox: Space toggles it natively, letters still answer
    await p.locator('.dr-config summary').click();
    const cb = p.locator('.dr-config input[type=checkbox]').first();
    await cb.focus(); const c0 = await cb.isChecked(); await p.keyboard.press('Space');
    if ((await cb.isChecked()) === c0) issues.push('Space on checkbox did not toggle');
    if (await p.locator('.dr-feedback').count()) issues.push('Space on checkbox answered');
    await p.keyboard.press('f');
    if (!(await p.locator('.dr-feedback').count())) issues.push('F with checkbox focused did not answer');
    // Typing in the select does not answer
    rec('keys: digits 1-4 map to buttons; 9 / ctrl / absent letters ignored; Space before answer no-op; checkbox Space native', !issues.length && !p.errs.length, issues.concat(p.errs).join('; '));
    await p.context().close();
  },
  // Config UI: empty kinds/stacks errors, Apply & redeal uses the new config, persisted config, invalid stored configs.
  async config(browser) {
    const p = await open(browser, {});
    const issues = [];
    const startBtn = p.locator('.dr-start');
    await p.locator('.dr-config summary').click();
    const sum0 = await p.locator('.dr-config summary').textContent();
    if (!/8\/8 loại/.test(sum0)) issues.push('default summary ' + sum0);
    await startBtn.click(); await waitHand(p);
    if ((await startBtn.textContent()) !== 'Chia lại') issues.push('after start: ' + await startBtn.textContent());
    // uncheck all kinds
    const kinds = p.locator('.dr-config fieldset').nth(0).locator('input');
    for (let i = 0; i < 8; i++) await kinds.nth(i).uncheck();
    const err1 = await p.locator('.drill ul.warn').textContent().catch(() => '');
    if (!/Chọn ít nhất một loại/.test(err1) || !(await startBtn.isDisabled())) issues.push('empty kinds: ' + err1);
    // the running hand is still playable
    await p.keyboard.press('f');
    if (!(await p.locator('.dr-feedback').count())) issues.push('hand not answerable while config invalid');
    await kinds.nth(KINDS.indexOf('vs4betJam')).check();
    const stacks = p.locator('.dr-config fieldset').nth(1).locator('input');
    for (let i = 0; i < 7; i++) await stacks.nth(i).uncheck();
    if (!/Chọn ít nhất một mức stack/.test(await p.locator('.drill ul.warn').textContent().catch(() => ''))) issues.push('empty stacks no error');
    await stacks.nth(4).check(); // 40
    const btnTxt = await startBtn.textContent();
    if (btnTxt !== 'Áp dụng & chia lại') issues.push('btn ' + btnTxt);
    if (!(await p.getByText('Cấu hình hoặc thiết lập giải đã đổi').count())) issues.push('no changed warning');
    await startBtn.click();
    const titles = [];
    for (let i = 0; i < 4; i++) {
      const w = await waitHand(p); if (w !== 'ok') { issues.push(w); break; }
      const h = await handInfo(p); titles.push(h.title.split(' · ')[0]);
      if (!TITLE.vs4betJam.test(h.title) || !/40bb/.test(h.title)) issues.push('not vs4betJam 40bb: ' + h.title);
      await p.keyboard.press('f'); await p.keyboard.press('Space');
    }
    if ((await startBtn.textContent()) !== 'Chia lại') issues.push('after apply: ' + await startBtn.textContent());
    const stored = await p.evaluate(() => localStorage.getItem('gto.pfDrillConfig'));
    await p.reload(); await p.waitForSelector('text=Drill preflop 15–60bb');
    const sum1 = await p.locator('.dr-config summary').textContent();
    if (!/1\/8 loại.*stack 40bb/.test(sum1)) issues.push('after reload: ' + sum1 + ' stored ' + stored);
    rec('config: empty kinds / stacks errors + disabled start, Apply & redeal uses new config (vs4betJam 40bb only), persisted on reload', !issues.length && !p.errs.length, titles.join(' / ') + ' ' + issues.concat(p.errs).join('; '));
    // hardShare select
    const sel = p.locator('.dr-config select');
    await p.locator('.dr-config summary').click();
    await sel.selectOption('1');
    const hs = JSON.parse(await p.evaluate(() => localStorage.getItem('gto.pfDrillConfig'))).hardShare;
    rec('config: hardShare select stores 1 (only hard hands)', hs === 1, hs);
    await p.context().close();
    // stored configs edge cases
    for (const [label, cfg, expect] of [
      ['garbage JSON', '{not json', /8\/8 loại/],
      ['empty kinds', { kinds: [] }, /8\/8 loại/],
      ['unknown stack only', { stacks: [33] }, /8\/8 loại/],
      ['hardShare 0.3 (not an option)', { kinds: ['rfi'], stacks: [25], model: 'chipEV', hardShare: 0.3 }, /1\/8 loại/],
      ['string stacks', { stacks: ['25'] }, /8\/8/],
    ]) {
      const q = await open(browser, { config: cfg });
      const s = await q.locator('.dr-config summary').textContent();
      const selVal = await q.locator('.dr-config select').inputValue().catch(() => '?');
      const errs = await q.locator('.drill ul.warn').count();
      rec(`stored config "${label}" → usable config`, expect.test(s) && !errs && !q.errs.length, `${s} · select=${selVal}`);
      await q.context().close();
    }
  },
  // ICM model: bubble (ICM answer) and early (ICM off line) on the grid family; off-grid family + ICM.
  async icm(browser) {
    for (const [label, settings, expectIcm] of [['bubble', { stage: 'bubble', playersLeft: 165 }, true], ['early', { stage: 'early', playersLeft: 1000 }, null], ['final table', { stage: 'final', playersLeft: 8 }, true]]) {
      const p = await open(browser, { settings, config: { kinds: KINDS, stacks: [25, 40], model: 'icm', hardShare: 0.6 } });
      await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
      const t0 = Date.now(); const issues = []; const infos = [];
      for (let i = 0; i < 3; i++) {
        const w = await waitHand(p, 120000); if (w !== 'ok') { issues.push(w); break; }
        const h = await handInfo(p);
        infos.push(h.title + ' | ' + h.notes.join(' '));
        issues.push(...sane(h));
        const isIcm = /— ICM/.test(h.title);
        if (expectIcm === true && !isIcm) issues.push('not ICM: ' + h.title);
        if (expectIcm === null && isIcm) issues.push('ICM shown at early? ' + h.title);
        await p.keyboard.press(keyOf(h.btns[h.btns.length - 1]));
        await p.locator('.dr-feedback').waitFor();
        const fb = await p.locator('.dr-feedback p').first().textContent();
        if (isIcm && !/tốt nhất/.test(fb)) issues.push('fb ' + fb);
        await p.keyboard.press('Space');
      }
      rec(`icm ${label}: 3 hands (${((Date.now() - t0) / 1000).toFixed(1)}s)`, !issues.length && !p.errs.length, infos.join(' ## ') + ' ' + issues.concat(p.errs).join('; '));
      await p.context().close();
    }
  },
  // Off-grid settings: 9-max classic ante, open 2.5bb, HU, no ante; also with ICM.
  async offgrid(browser) {
    for (const [label, settings, model] of [
      ['8-max open 3bb', { open: { openBb: 3, sb: 'limpRaise' } }, 'chipEV'],
      ['6-max BB ante 1.5', { tableSize: 6, ante: { type: 'bb', amount: 1.5 } }, 'chipEV'],
      ['8-max open 2.3bb + ICM bubble', { open: { openBb: 2.3, sb: 'limpRaise' }, stage: 'bubble', playersLeft: 165 }, 'icm'],
      ['9-max classic ante (grid) + ICM bubble', { tableSize: 9, ante: { type: 'classic', amount: 0.125 }, stage: 'bubble', playersLeft: 165 }, 'icm'],
    ]) {
      const p = await open(browser, { settings, config: { kinds: KINDS, stacks: [15, 30, 60], model, hardShare: 0.6 } });
      const off = await p.getByText('không có dữ liệu tính sẵn').count();
      const errsUi = await p.locator('.drill ul.warn').allTextContents();
      const startDisabled = await p.locator('.dr-start').isDisabled();
      const issues = []; const infos = [];
      if (startDisabled) issues.push('start disabled: ' + errsUi.join(','));
      else {
        await p.locator('.dr-start').click();
        const t0 = Date.now();
        for (let i = 0; i < 3; i++) {
          const w = await waitHand(p, 150000); if (w !== 'ok') { issues.push(w); break; }
          const h = await handInfo(p);
          infos.push(`${h.title} | ${h.prompt} | ${h.btns.join(',')} | ${h.notes.join(' ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
          issues.push(...sane(h));
          await p.keyboard.press('1'); await p.locator('.dr-feedback').waitFor(); await p.keyboard.press('Space');
        }
      }
      rec(`off-grid ${label}: off-grid notice=${off > 0}, hands deal`, !issues.length && !p.errs.length, infos.join(' ## ') + ' ' + issues.concat(p.errs).join('; '));
      await p.context().close();
    }
  },
  // Phone width: no horizontal overflow, buttons tappable, table seats visible.
  async phone(browser) {
    const p = await open(browser, { viewport: { width: 360, height: 740 }, config: { kinds: ['vsRaise', 'vs4bet'], stacks: [60], model: 'chipEV', hardShare: 0.6 } });
    await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await waitHand(p);
    const m = async () => p.evaluate(() => {
      const vw = innerWidth;
      const over = [...document.querySelectorAll('.drill *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > vw + 1 || r.left < -1); }).map((e) => e.className || e.tagName).slice(0, 6);
      const btns = [...document.querySelectorAll('.pfd-act')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
      return { sw: document.documentElement.scrollWidth, vw, over, btns };
    });
    const a = await m();
    await p.locator('.pfd-act').first().click();
    await p.locator('.dr-feedback').waitFor();
    const b = await m();
    await p.screenshot({ path: '/home/user/gto-trainer/qa/reports/B-45/tester-phone.png', fullPage: true });
    const ok = a.sw <= a.vw && b.sw <= b.vw && !a.over.length && !b.over.length && a.btns.every(([, h]) => h >= 32);
    rec('phone 360px: no horizontal overflow before/after answer, action buttons ≥ 32px tall', ok && !p.errs.length, JSON.stringify({ a, b }) + p.errs.join(';'));
    await p.context().close();
  },
  // Switching tabs / views mid-hand; keys on other tabs must not answer the preflop drill.
  async switching(browser) {
    const p = await open(browser, { config: { kinds: ['rfi', 'vsRaise'], stacks: [25], model: 'chipEV', hardShare: 0.6 } });
    await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await waitHand(p);
    const h0 = await handInfo(p);
    const issues = [];
    await p.locator('nav button', { hasText: 'Ranges' }).first().click();
    await p.waitForTimeout(400);
    await p.keyboard.press('f'); await p.keyboard.press('r'); await p.keyboard.press('Space');
    await p.locator('nav button', { hasText: 'Trainer' }).first().click();
    await p.waitForSelector('text=Drill preflop 15–60bb');
    const h1 = await handInfo(p);
    if (JSON.stringify(h0) !== JSON.stringify(h1)) issues.push('hand changed after tab switch');
    if (await p.locator('.dr-feedback').count()) issues.push('keys on Ranges answered the preflop drill');
    if ((await p.locator('.dr-start').textContent()) !== 'Chia lại') issues.push('start btn ' + await p.locator('.dr-start').textContent());
    // answer, then switch views push/fold <-> preflop
    await p.keyboard.press('f'); await p.locator('.dr-feedback').waitFor();
    await p.getByRole('button', { name: 'Push/fold ≤ 20bb', exact: true }).click();
    await p.waitForTimeout(500);
    await p.keyboard.press('Space'); // must not deal the next preflop hand
    await p.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
    await p.waitForSelector('.dr-feedback', { timeout: 10000 }).catch(() => issues.push('answer lost after view switch'));
    if ((await session(p)) !== 1) issues.push('session ' + await session(p));
    // switch mid-load: next hand requested, leave, come back
    await p.keyboard.press('Space');
    await p.locator('nav button', { hasText: 'Equity' }).first().click();
    await p.waitForTimeout(1500);
    await p.locator('nav button', { hasText: 'Trainer' }).first().click();
    const w = await waitHand(p, 30000); if (w !== 'ok') issues.push('after mid-load switch: ' + w);
    // Restart while a solve is pending (off-grid would be slow; here just double click)
    await p.locator('.dr-start').click(); await p.locator('.dr-start').click();
    const w2 = await waitHand(p, 30000); if (w2 !== 'ok') issues.push('after double redeal: ' + w2);
    await p.keyboard.press('c'); await p.keyboard.press('f'); await p.keyboard.press('r');
    const n = await session(p);
    if (n !== 2) issues.push('session after one more answer ' + n);
    // Phiên mới resets session
    await p.getByRole('button', { name: 'Phiên mới' }).click();
    if ((await session(p)) !== 0) issues.push('Phiên mới did not reset');
    rec('switching: tab switch keeps hand, keys on other tab ignored, view switch keeps answer, mid-load switch, double redeal, Phiên mới', !issues.length && !p.errs.length, issues.concat(p.errs).join('; '));
    await p.context().close();
  },
  // Settings dialog while drilling: keys blocked while open; changing settings → Apply.
  async settings(browser) {
    const p = await open(browser, { config: { kinds: ['rfi'], stacks: [25], model: 'chipEV', hardShare: 0.6 } });
    await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await waitHand(p);
    const issues = [];
    await p.getByRole('button', { name: 'Thiết lập giải' }).first().click();
    await p.locator('[aria-modal="true"]').waitFor();
    await p.keyboard.press('f'); await p.keyboard.press('r');
    await p.keyboard.press('Escape');
    if (await p.locator('.dr-feedback').count()) issues.push('key answered while settings dialog open');
    await p.getByRole('button', { name: 'Thiết lập giải' }).first().click();
    await p.locator('[aria-modal="true"] select').nth(1).selectOption({ label: '6-max' }).catch((e) => issues.push('select: ' + e.message.split('\n')[0]));
    await p.getByRole('button', { name: 'Lưu' }).click();
    if ((await p.locator('.dr-start').textContent()) !== 'Áp dụng & chia lại') issues.push('after settings change: ' + await p.locator('.dr-start').textContent());
    await p.locator('.dr-start').click(); await waitHand(p);
    const h = await handInfo(p);
    if (h.seats.length !== 6) issues.push('seats ' + h.seats.length);
    rec('settings: keys blocked while dialog open; table size change → Apply & redeal → 6 seats', !issues.length && !p.errs.length, h.title + ' ' + issues.concat(p.errs).join('; '));
    await p.context().close();
  },
};

(async () => {
  const browser = await chromium.launch();
  for (const [k, f] of Object.entries(sections)) {
    if (ONLY.length && !ONLY.includes(k)) continue;
    try { await f(browser); } catch (e) { rec(`${k}: threw`, false, e.message.split('\n')[0]); }
  }
  await browser.close();
  console.log(`\n${out.filter((x) => x.ok).length}/${out.length} passed`);
})();
