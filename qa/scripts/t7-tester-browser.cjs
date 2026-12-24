// QA T-7 tester: tournament run mode in a headless browser. Usage: node qa/scripts/t7-tester-browser.cjs /tmp/t7-env.json [baseUrl] [scenario...]
const { chromium } = require('playwright');
const fs = require('fs');
const env = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const BASE = process.argv[3] || 'http://localhost:4173/';
const only = process.argv.slice(4);
const out = [];
const rec = (name, pass, detail = '') => { out.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 400) : ''}`); };

async function open(browser, envKey, viewport) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('t7init')) { localStorage.setItem('gto.tournamentSettings:anon', v); sessionStorage.setItem('t7init', '1'); } }, ['x', JSON.stringify(env[envKey])]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => { page.__dialog = d.message(); (page.__dialogAccept === false ? d.dismiss() : d.accept()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  await page.getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
  await page.locator('h2', { hasText: 'Chơi cả giải' }).waitFor();
  return { ctx, page, errors };
}
async function setup(page, { start, avg, speed, model, autoFold }) {
  const sel = page.locator('.tr-run-config select');
  if (start) await sel.nth(0).selectOption(start);
  if (avg) await sel.nth(1).selectOption(String(avg));
  if (speed) await sel.nth(2).selectOption(speed);
  if (model) await page.locator(`input[name="tr-model"]`).nth({ auto: 0, icm: 1, chipEV: 2 }[model]).check();
  if (autoFold !== undefined) await page.locator('.tr-run-config input[type=checkbox]').setChecked(autoFold);
}
const state = (page) => page.evaluate(() => {
  if (document.querySelector('.tr-finish')) return 'finish';
  if (document.querySelector('.dr-actions button:not([disabled])') && !document.querySelector('.dr-feedback')) return 'ask';
  if ([...document.querySelectorAll('button')].some((b) => b.textContent.startsWith('Ván tiếp') && !b.disabled)) return 'next';
  if (document.querySelector('[role=alert]')) return 'error';
  return 'wait';
});
async function waitState(page, timeout = 90000) {
  const t0 = Date.now();
  for (;;) {
    const s = await state(page);
    if (s !== 'wait') return s;
    if (Date.now() - t0 > timeout) return 'timeout';
    await page.waitForTimeout(100);
  }
}
/** Plays until finish or maxSteps; returns stats. pick(i) → 'play'|'fold'. Uses keys. */
async function play(page, maxSteps, pick = (i) => (i % 3 === 0 ? 'play' : 'fold'), opts = {}) {
  const st = { asked: 0, next: 0, finish: false, issues: [], times: [], last: '' };
  let t = Date.now();
  for (let i = 0; i < maxSteps; i++) {
    const s = await waitState(page);
    st.last = s;
    if (s === 'finish') { st.finish = true; break; }
    if (s === 'timeout' || s === 'error') { st.issues.push(`${s} at step ${i}: ${await page.locator('.drill').first().innerText().catch(() => '')}`.slice(0, 500)); break; }
    st.times.push(Date.now() - t);
    if (s === 'ask') {
      const prompt = await page.locator('.dr-prompt').textContent();
      const call = /Call hay fold/.test(prompt);
      const btn = await page.locator('.dr-actions button').first().textContent();
      if (call !== btn.startsWith('Call')) st.issues.push(`prompt/button mismatch: ${prompt} / ${btn}`);
      if (opts.beforeAsk) await opts.beforeAsk(page, st);
      const a = pick(st.asked);
      const before = await page.locator('.drill .panel').nth(1).innerText();
      await page.keyboard.press(a === 'fold' ? 'f' : call ? 'c' : 's');
      await page.locator('.dr-spot .dr-feedback').waitFor({ timeout: 5000 }).catch(async () => st.issues.push('no feedback after key ' + JSON.stringify(await page.evaluate(() => ({ act: document.activeElement && (document.activeElement.outerHTML || '').slice(0, 120), btns: [...document.querySelectorAll('.dr-actions button')].map((b) => b.textContent + (b.disabled ? '[dis]' : '')), status: document.querySelector('[role=status]')?.textContent, spot: document.querySelector('.dr-spot')?.innerText.slice(0, 300) })))));
      const fb = await page.locator('.dr-spot .dr-feedback').innerText().catch(() => '');
      if (!/Best|Correct|Inaccuracy|Mistake|Blunder/.test(fb)) st.issues.push('feedback has no grade: ' + fb);
      st.asked++;
      if (opts.onAsk) await opts.onAsk(page, st);
    } else if (s === 'next') {
      st.next++;
      if (opts.onNext) await opts.onNext(page, st);
      if (await state(page) === 'next') {
        // focus is on the button: press Space on body to exercise the window handler too
        await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
        await page.keyboard.press(' ');
      }
    }
    t = Date.now();
  }
  return st;
}
const head = (page) => page.locator('.tr-run-head').innerText().catch(() => '');
const overflow = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth, wide: [...document.querySelectorAll('.drill *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 5).map((e) => e.className || e.tagName) }));

const scenarios = {
  async pko(browser) {
    const { ctx, page, errors } = await open(browser, 'pko');
    const note = await page.locator('.pf-notice').innerText().catch(() => '');
    rec('pko: settings note about bounties shown', /bounty/.test(note), note);
    await setup(page, { start: 'finalTable', model: 'chipEV', speed: 'hyper' });
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const r = await play(page, 6);
    rec('pko: a run starts and plays', r.asked + r.next > 0 && !r.issues.length, JSON.stringify(r.issues));
    rec('pko: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  },
  async ftChip(browser) {
    const { ctx, page, errors } = await open(browser, 'default');
    rec('ft: no PKO note for freezeout', (await page.locator('.pf-notice').count()) === 0);
    await setup(page, { start: 'finalTable', model: 'chipEV', speed: 'hyper', avg: 10 });
    const prev = await page.locator('.tr-run-config + p, .tr-run-config ~ p.muted').last().innerText();
    rec('ft: preview line', /còn 8 người/.test(prev) || /còn \d+ người/.test(prev), prev);
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    let counts = [];
    const r = await play(page, 400, (i) => (i % 2 ? 'play' : 'fold'), { onAsk: async (p) => { const t = await p.locator('.drill .panel').nth(1).innerText(); const m = t.match(/Quyết định: (\d+)/); counts.push(m ? +m[1] : -1); } });
    const mono = counts.every((c, i) => i === 0 || c === counts[i - 1] + 1);
    rec('ft: decision counter increments by one per answer', counts.length > 0 && mono && counts[0] === 1, counts.slice(0, 20).join(','));
    rec('ft chipEV: run reaches a finish', r.finish, `asked ${r.asked} next ${r.next} last ${r.last} ${r.issues.join(' | ')}`);
    const fin = await page.locator('.tr-finish').innerText().catch(() => '');
    rec('ft: finish text', /Vô địch|Bị loại ở hạng [1-8]\//.test(fin), fin);
    rec('ft: Giải mới button on finish', (await page.getByRole('button', { name: 'Giải mới' }).count()) === 1);
    // Space after finish must not do anything
    await page.keyboard.press(' ');
    rec('ft: no page errors', errors.length === 0, errors.join(' | '));
    rec('ft: hand times (ms) max', true, `max ${Math.max(...r.times)} median ${r.times.sort((a, b) => a - b)[r.times.length >> 1]}`);
    await page.getByRole('button', { name: 'Giải mới' }).click();
    rec('ft: Giải mới returns to setup', await page.getByRole('button', { name: 'Bắt đầu giải' }).isVisible());
    await ctx.close();
  },
  async bubbleIcm(browser) {
    const { ctx, page, errors } = await open(browser, 'default');
    await setup(page, { start: 'nearBubble', model: 'auto', speed: 'turbo', avg: 15 });
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const t0 = Date.now();
    let s = await waitState(page, 120000);
    rec('bubble auto: first hand ready', s === 'ask' || s === 'next', `${s} after ${Date.now() - t0}ms; head ${await head(page)}`);
    rec('bubble auto: ICM mode in header', /ICM/.test(await head(page)), await head(page));
    // Reload mid decision: same cards?
    let tries = 0;
    while (s !== 'ask' && tries++ < 30) { if (s === 'next') await page.getByRole('button', { name: /Ván tiếp/ }).click(); s = await waitState(page, 120000); }
    if (s === 'ask') {
      const before = { cards: await page.locator('.dr-spot .hand').innerText(), prompt: await page.locator('.dr-prompt').innerText(), h: await head(page) };
      await page.reload();
      await page.locator('.tr-run-head').waitFor({ timeout: 30000 });
      s = await waitState(page, 120000);
      const after = s === 'ask' ? { cards: await page.locator('.dr-spot .hand').innerText(), prompt: await page.locator('.dr-prompt').innerText(), h: await head(page) } : null;
      rec('reload mid-decision: same hand and prompt dealt again', after && after.cards === before.cards && after.prompt === before.prompt, JSON.stringify({ before, after, s }));
      // Answer via button click this time
      await page.getByRole('button', { name: /^Fold/ }).click();
      await page.locator('.dr-spot .dr-feedback').waitFor({ timeout: 5000 });
      rec('button answer gives feedback', true);
      // reload after answer: decision kept, next hand
      const dec1 = (await page.locator('.drill .panel').nth(1).innerText()).match(/Quyết định: (\d+)/)?.[1];
      await page.reload();
      await page.locator('.tr-run-head').waitFor({ timeout: 30000 });
      const dec2 = (await page.locator('.drill .panel').nth(1).innerText()).match(/Quyết định: (\d+)/)?.[1];
      rec('reload after an answer keeps the decision count', dec1 === dec2, `${dec1} → ${dec2}`);
    } else rec('reload mid-decision: reached a decision', false, s);
    const r = await play(page, 8);
    rec('bubble auto: several ICM hands play', r.asked + r.next > 0 && !r.issues.length, `asked ${r.asked} next ${r.next} times ${r.times.join(',')} ${r.issues.join(' | ')}`);
    // Bỏ giải: dismiss keeps, accept quits
    page.__dialogAccept = false;
    await page.getByRole('button', { name: 'Bỏ giải này' }).click();
    await page.waitForTimeout(300);
    rec('Bỏ giải: cancel in the confirm keeps the run', (await page.locator('.tr-run-head').count()) === 1, page.__dialog);
    page.__dialogAccept = true;
    await page.getByRole('button', { name: 'Bỏ giải này' }).click();
    await page.getByRole('button', { name: 'Bắt đầu giải' }).waitFor({ timeout: 10000 });
    const stored = await page.evaluate(() => localStorage.getItem('gto.tourneyRun'));
    rec('Bỏ giải: confirm returns to setup and clears storage', stored === null, String(stored).slice(0, 80));
    await page.reload();
    await page.locator('h2', { hasText: 'Chơi cả giải' }).waitFor().catch(() => {});
    rec('after Bỏ giải + reload: setup shown (no resumed run)', (await page.locator('.tr-run-head').count()) === 0);
    rec('bubble: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  },
  async sat(browser) {
    const { ctx, page, errors } = await open(browser, 'sat');
    await setup(page, { start: 'finalTable' });
    const errs = await page.locator('ul.warn').innerText().catch(() => '');
    rec('sat: final table start (8 left, 6 seats) allowed', !(await page.getByRole('button', { name: 'Bắt đầu giải' }).isDisabled()), errs);
    await setup(page, { start: 'bubble', model: 'chipEV', speed: 'hyper' });
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const r = await play(page, 400, () => 'fold');
    const fin = await page.locator('.tr-finish').innerText().catch(() => '');
    rec('sat: run reaches a finish (fold everything)', r.finish, `${fin} ${r.issues.join('|')}`);
    rec('sat: finish text is seat or bust', /Có vé|Bị loại/.test(fin), fin);
    rec('sat: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  },
  async hu(browser) {
    const { ctx, page, errors } = await open(browser, 'hu');
    await setup(page, { start: 'mid', model: 'chipEV', speed: 'hyper' });
    const prev = await page.locator('.tr-run-config ~ p.muted').last().innerText().catch(() => '');
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const tables = new Set();
    const r = await play(page, 600, (i) => (i % 2 ? 'play' : 'fold'), { onAsk: async (p) => { tables.add((await p.locator('.dr-spot p.small.muted').first().innerText()).split('·')[1]); } });
    const fin = await page.locator('.tr-finish').innerText().catch(() => '');
    const log = await page.locator('.tr-log').innerText().catch(() => '');
    rec('hu (table size 2): run finishes', r.finish, `${prev} | ${fin} | ${r.issues.join('|')}`);
    rec('hu: table labels seen', true, [...tables].join(','));
    rec('hu: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  },
  async six(browser) {
    const { ctx, page, errors } = await open(browser, 'six');
    await setup(page, { start: 'nearBubble', model: 'chipEV', speed: 'hyper' });
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    const seen = [];
    const r = await play(page, 600, (i) => (i % 2 ? 'play' : 'fold'), { beforeAsk: async (p) => { const h = await head(p); const left = +(h.match(/Còn (\d+)/)?.[1] ?? 0); const n = await p.locator('.dr-seat').count(); seen.push(`${left}:${n}`); } });
    const bad = seen.filter((x) => { const [l, n] = x.split(':').map(Number); return n !== Math.ceil(l / Math.ceil(l / 6)); });
    rec('6-max: seats at the table = balanced seats for players left', seen.length > 0 && bad.length === 0, `bad ${bad.join(',')} | seen ${seen.slice(0, 30).join(',')}`);
    rec('6-max: run finishes', r.finish, r.issues.join('|'));
    rec('6-max: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  },
  async phone(browser) {
    const { ctx, page, errors } = await open(browser, 'default', { width: 375, height: 740 });
    let o = await overflow(page);
    rec('phone 375: setup has no horizontal overflow', o.sw <= o.w, JSON.stringify(o));
    await setup(page, { start: 'finalTable', model: 'chipEV' });
    await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
    let s = await waitState(page);
    let k = 0;
    while (s !== 'ask' && k++ < 30) { if (s === 'next') await page.getByRole('button', { name: /Ván tiếp/ }).click(); s = await waitState(page); }
    o = await overflow(page);
    await page.screenshot({ path: '/home/user/wt-t7/qa/reports/T-7/tester-phone-ask.png', fullPage: true });
    rec('phone 375: hand view has no horizontal overflow', o.sw <= o.w, JSON.stringify(o));
    if (s === 'ask') { await page.getByRole('button', { name: /^(Shove|Call)/ }).tap?.().catch(() => {}); await page.getByRole('button', { name: /^(Shove|Call)/ }).click().catch(() => {}); }
    await page.waitForTimeout(500);
    o = await overflow(page);
    await page.screenshot({ path: '/home/user/wt-t7/qa/reports/T-7/tester-phone-result.png', fullPage: true });
    rec('phone 375: result + side panel no horizontal overflow', o.sw <= o.w, JSON.stringify(o));
    rec('phone: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  },
};
(async () => {
  const browser = await chromium.launch();
  for (const [k, f] of Object.entries(scenarios)) {
    if (only.length && !only.includes(k)) continue;
    try { await f(browser); } catch (e) { rec(`${k}: scenario threw`, false, e.message); }
  }
  await browser.close();
  console.log(`${out.filter((x) => x.pass).length}/${out.length} passed`);
})();
