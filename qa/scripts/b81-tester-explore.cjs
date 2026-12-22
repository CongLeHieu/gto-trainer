// B-81 tester exploration (round B-81): defaults for many tournament settings, every node / action / stack choice of
// both import forms, Huỷ, tab switches, overwrite confirm, mobile, keyboard. Prints PASS/FAIL/INFO lines.
// Usage: npx tsx qa/scripts/b81-tester-settings.mts > /tmp/s.json; node qa/scripts/b81-tester-explore.cjs /tmp/s.json [baseUrl] [part]
const { chromium } = require('playwright');
const fs = require('fs');
const SC = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const BASE = process.argv[3] || 'http://localhost:4173/';
const PART = process.argv[4] || 'all';
let failed = 0;
const rec = (name, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const info = (...a) => console.log('INFO ', ...a);
const PF = 'Nạp từ Preflop 15–60bb', NASH = 'Nạp từ Nash chart';
const KEY = 'gto.tournamentSettings:anon';

function on(page) {
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const h = {
    btn,
    tab: (name) => page.locator('nav button', { hasText: name }).first().click(),
    pct: async () => +(await page.locator('p.muted.small', { hasText: '% combos' }).first().textContent()).match(/([\d.]+)% combos/)[1],
    weight: async (label) => +(await page.locator('.cell', { hasText: new RegExp(`^${label}$`) }).getAttribute('title')).match(/: (\d+)%/)[1],
    weights: () => page.$$eval('.ranges-grid .cell, .cell', (cs) => cs.slice(0, 169).map((c) => +(c.getAttribute('title').match(/: (\d+)%/)[1]))),
    caption: async () => ((await page.locator('.ri-caption').count()) ? (await page.locator('.ri-caption').textContent()).trim() : ''),
    clear: () => btn('Xoá lưới').click(),
    openForm: async (name) => {
      const b = btn(name);
      if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
      await page.waitForSelector('.ri-form', { timeout: 10000 });
    },
    importNow: async ({ confirm = true, timeout = 60000 } = {}) => {
      const before = await h.caption();
      const t0 = Date.now();
      await btn('Nạp vào lưới').click();
      await page.waitForFunction((prev) => {
        const cap = document.querySelector('.ri-caption')?.textContent?.trim() ?? '';
        return document.querySelector('.ri-confirm') || document.querySelector('.ri-form p.error') || (cap && cap !== prev);
      }, before, { timeout });
      const ms = Date.now() - t0;
      if (confirm && (await page.locator('.ri-confirm').count())) { await btn('Thay range').click(); await page.waitForSelector('.ri-loaded', { timeout: 5000 }); }
      return ms;
    },
    setSettings: async (name) => {
      await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [KEY, SC[name].env]);
      await page.reload();
      await page.waitForSelector('nav button');
    },
    selText: async (label) => {
      const l = page.locator(`select[aria-label="${label}"]`);
      return (await l.count()) ? l.evaluate((s) => s.options[s.selectedIndex]?.textContent ?? null) : null;
    },
    opts: (label) => page.locator(`select[aria-label="${label}"] option`).allTextContents(),
    text: (sel) => page.locator(sel).count().then((c) => (c ? page.locator(sel).first().textContent() : null)),
    settings: async (fn) => {
      await page.locator('button.settings-btn').click();
      const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      await d.waitFor();
      await fn(d);
      await d.getByRole('button', { name: 'Lưu' }).click();
      await d.waitFor({ state: 'hidden' });
    },
    errText: () => page.locator('.ri-form p.error').allTextContents(),
  };
  return h;
}

async function newPage(browser, errors, opts) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  return page;
}

const NODE = { rfi: 'Open (RFI)', vsRaise: 'Gặp open raise', vsJam: 'Gặp open shove' };

async function partDefaults(browser, errors) {
  const page = await newPage(browser, errors);
  const p = on(page);
  for (const [name, s] of Object.entries(SC)) {
    await p.setSettings(name);
    await p.tab('Ranges');
    const d = s.defaults, L = s.labels, n = s.n;
    await p.openForm(PF);
    const heroLbl = L[n - 1 - d.preflop.heroFromBb];
    const st = {
      node: await page.getByRole('radio', { name: NODE[d.preflop.kind] }).isChecked(),
      hero: await p.selText('Vị trí hero'),
      opener: await p.selText('Người open'),
      stack: await p.selText('Stack'),
      settings: (await p.text('.ri-settings'))?.trim(),
      icm: await p.text('.ri-icm'),
      short: await p.text('.ri-stack-note'),
      offgrid: await p.text('.ri-offgrid'),
      action: (await p.selText('Hành động')) ?? (await p.text('.ri-action')),
      blocked: await p.text('.ri-reason'),
    };
    const expOpener = d.preflop.openerFromBb === null ? null : L[n - 1 - d.preflop.openerFromBb];
    rec(`defaults[${name}] preflop: ${NODE[d.preflop.kind]} ${heroLbl}${expOpener ? ' vs ' + expOpener : ''} ${d.preflop.stackBb}bb, short note=${d.notes.short}`,
      st.node && st.hero === heroLbl && st.opener === expOpener && st.stack === `${d.preflop.stackBb}bb` && !!st.short === d.notes.short, JSON.stringify(st));
    let ms = -1, cap = '', pct = -1, err = [];
    if (!st.blocked) { await p.clear(); ms = await p.importNow(); cap = await p.caption(); pct = await p.pct(); err = await p.errText(); }
    rec(`defaults[${name}] preflop import`, !st.blocked && err.length === 0 && pct > 0, `${ms}ms ${pct}% "${cap}" ${err.join('|')} ${st.blocked ?? ''}`);
    await p.openForm(NASH);
    const nk = d.nash.kind === 'push' ? 'Open shove (được fold tới)' : 'Gặp shove (call / fold)';
    const ns = {
      kind: await page.getByRole('radio', { name: nk }).isChecked(),
      pos: await p.selText('Vị trí'), shover: await p.selText('Người shove'), caller: await p.selText('Người call'),
      stack: await p.selText('Stack'), deep: await p.text('.ri-stack-note'), settings: (await p.text('.ri-settings'))?.trim(),
      blocked: await p.text('.ri-reason'), stored: await p.text('.ri-stored'),
    };
    const fmt = (x) => `${x}bb`;
    const okSeats = d.nash.kind === 'push' ? ns.pos === L[d.nash.opener] : ns.shover === L[d.nash.opener] && ns.caller === L[d.nash.caller];
    rec(`defaults[${name}] nash: ${d.nash.kind} ${L[d.nash.opener]}${d.nash.kind === 'call' ? ' / ' + L[d.nash.caller] : ''} ${d.nash.stack}bb, deep note=${d.notes.deep}`,
      ns.kind && okSeats && ns.stack === fmt(d.nash.stack) && !!ns.deep === d.notes.deep && !/open /.test(ns.settings ?? ''), JSON.stringify(ns));
    if (!ns.blocked) {
      await p.clear(); ms = await p.importNow(); cap = await p.caption(); pct = await p.pct(); err = await p.errText();
      rec(`defaults[${name}] nash import`, err.length === 0 && pct > 0 && /^Đã nạp: Nash chart/.test(cap), `${ms}ms ${pct}% "${cap}" ${err.join('|')}`);
    } else info(`defaults[${name}] nash blocked: ${ns.blocked} | button disabled=${await p.btn('Nạp vào lưới').isDisabled()}`);
    await p.btn(NASH).click();
  }
  await page.context().close();
}

/** Every node / hero / opener / action at one stack, and every stack for a few nodes (preflop); Nash all seats. */
async function partExhaustive(browser, errors, name, stacks) {
  const page = await newPage(browser, errors);
  const p = on(page);
  await p.setSettings(name);
  await p.tab('Ranges');
  await p.openForm(PF);
  let count = 0, bad = [], slow = [], zero = [], live = [];
  for (const kind of ['rfi', 'vsRaise', 'vsJam']) {
    await page.getByRole('radio', { name: NODE[kind] }).check();
    for (const stack of stacks) {
      await page.getByLabel('Stack', { exact: true }).selectOption(String(stack));
      const heroes = await p.opts('Vị trí hero');
      for (const hero of heroes) {
        await page.getByLabel('Vị trí hero').selectOption({ label: hero });
        const openers = kind === 'rfi' ? [null] : await p.opts('Người open');
        for (const op of openers) {
          if (op) await page.getByLabel('Người open').selectOption({ label: op });
          const acts = (await page.locator('select[aria-label="Hành động"]').count()) ? await p.opts('Hành động') : [null];
          for (let ai = 0; ai < acts.length; ai++) {
            if (acts[ai]) await page.getByLabel('Hành động').selectOption({ index: ai });
            const heroNote = await p.text('.ri-hero-note');
            await p.clear();
            let ms;
            try { ms = await p.importNow(); } catch (e) { bad.push(`${kind} ${stack} ${hero} ${op} ${acts[ai]}: timeout`); continue; }
            count++;
            const cap = await p.caption(), err = await p.errText(), pct = await p.pct();
            const status = (await p.text('.ri-status'))?.trim();
            const note = await p.text('.ri-note');
            const id = `${kind} ${stack}bb ${hero}${op ? ' vs ' + op : ''} [${acts[ai] ?? 'Call'}]`;
            if (err.length || !cap) bad.push(`${id}: err=${err.join('|')} cap=${cap}`);
            if (heroNote) bad.push(`${id}: heroNote ${heroNote}`);
            if (!cap.includes(`— ${stack}bb —`) || !cap.includes(hero)) bad.push(`${id}: caption mismatch "${cap}"`);
            if (!/Dữ liệu tính sẵn/.test(cap)) live.push(`${id}: ${cap}`);
            if (ms > 1500) slow.push(`${id}: ${ms}ms`);
            if (pct === 0) zero.push(`${id}: 0% ${note ?? ''}`);
            if (!/^Đã nạp .+ \([\d.]+% combos\)$/.test(status)) bad.push(`${id}: status "${status}"`);
          }
        }
      }
    }
  }
  rec(`exhaustive[${name}] preflop ${count} imports, no error / caption mismatch`, bad.length === 0, bad.slice(0, 10).join(' || '));
  info(`exhaustive[${name}] non-grid sources: ${live.length}`, live.slice(0, 5).join(' || '));
  info(`exhaustive[${name}] >1.5s: ${slow.length}`, slow.slice(0, 5).join(' || '));
  info(`exhaustive[${name}] 0% imports: ${zero.length}`, zero.slice(0, 12).join(' || '));
  // Nash
  await p.openForm(NASH);
  bad = []; count = 0;
  await page.getByRole('radio', { name: 'Open shove (được fold tới)' }).check();
  const pushPos = await p.opts('Vị trí');
  const nashStacks = ['1', '1.5', '2', '5', '7.5', '10', '12.5', '15', '19.5', '20'];
  for (const pos of pushPos) {
    await page.getByLabel('Vị trí', { exact: true }).selectOption({ label: pos });
    let prev = 101, prevW = null;
    for (const s of nashStacks) {
      await page.getByLabel('Stack', { exact: true }).selectOption(s);
      await p.clear();
      await p.importNow(); count++;
      const pct = await p.pct(), cap = await p.caption(), err = await p.errText();
      if (err.length || !cap.endsWith(`— ${pos} shove khi được fold tới — ${s}bb — chipEV`)) bad.push(`push ${pos} ${s}: ${cap} ${err}`);
      // Not a B-81 defect: the shipped charts have islands "20+" (e.g. A4s 8-max UTG: ≤9.5, 20+), see b81-tester-probe-20bb.mts.
      if (pct > prev + 1e-9) info(`push ${pos}: grows with stack ${s} (${prev} -> ${pct}) — chart islands`);
      const w = await p.weights();
      if (w.some((x) => x !== 0 && x !== 100)) bad.push(`push ${pos} ${s}: non-binary weight`);
      prev = pct;
      if (s === '1' && pct < 50) bad.push(`push ${pos} 1bb only ${pct}%`);
      if (s === '20' && (await p.weight('AA')) !== 100) bad.push(`push ${pos} 20bb AA not 100`);
    }
  }
  await page.getByRole('radio', { name: 'Gặp shove (call / fold)' }).check();
  await page.getByLabel('Stack', { exact: true }).selectOption('10');
  for (const sh of await p.opts('Người shove')) {
    await page.getByLabel('Người shove').selectOption({ label: sh });
    for (const ca of await p.opts('Người call')) {
      await page.getByLabel('Người call').selectOption({ label: ca });
      await p.clear();
      await p.importNow(); count++;
      const pct = await p.pct(), cap = await p.caption(), err = await p.errText();
      const L = await p.opts('Người shove'), between = L.indexOf(ca) > L.indexOf(sh) + 1 || (ca === 'BB' && sh !== L[L.length - 1]); // P-5 suffix
      if (err.length || !cap.endsWith(`— ${ca} call vs ${sh} shove${between ? ' (người giữa đã fold)' : ''} — 10bb — chipEV`) || pct <= 0 || (await p.weight('AA')) !== 100) bad.push(`call ${ca} vs ${sh}: ${pct}% ${cap} ${err}`);
    }
  }
  rec(`exhaustive[${name}] nash ${count} imports (binary, AA in, exact captions)`, bad.length === 0, bad.slice(0, 10).join(' || '));
  await page.context().close();
}

module.exports = { on, newPage, rec, info, SC, BASE, PF, NASH, NODE };

if (require.main === module) (async () => {
  const browser = await chromium.launch();
  const errors = [];
  if (PART === 'all' || PART === 'defaults') await partDefaults(browser, errors);
  if (PART === 'all' || PART === 'exh') {
    await partExhaustive(browser, errors, 'default', [25]);
    await partExhaustive(browser, errors, 'hu', [15, 20, 25, 30, 40, 50, 60]);
    await partExhaustive(browser, errors, 'bbHero9', [15, 60]);
  }
  rec('no console / page errors', errors.length === 0, errors.slice(0, 8).join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
