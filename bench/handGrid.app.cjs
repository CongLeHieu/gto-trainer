// UX-2 perf review: cost per hovered / focused / painted cell of the 13x13 hand grids, interleaved A/B of two builds.
// Not part of `npm run bench`. Needs a server of both builds; usage:
//   node bench/handGrid.app.cjs <nameA>=<urlA> <nameB>=<urlB> [rounds=4] [cpuThrottle=1]; env VIEWS=Nash,Ranges limits the views
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const sites = args.filter((a) => a.includes('=')).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
const [rounds, throttle] = args.filter((a) => !a.includes('=')).map(Number).concat([4, 1].slice(args.filter((a) => !a.includes('=')).length));
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)];

/** In page: per cell, event -> React commit + forced style/layout; plus DOM mutations per step. */
const sweep = async (mode) => {
  const grid = document.querySelector('.grid');
  const cells = [...grid.querySelectorAll('.cell')];
  if (cells.length !== 169) throw new Error(`cells: ${cells.length}`);
  let muts = 0; const touched = new Set();
  const mo = new MutationObserver((l) => { muts += l.length; for (const m of l) { const c = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('.cell'); if (c) touched.add(c); } });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const ev = (t, el, o = {}) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 0, ...o }));
  const script = [], total = []; let cellSum = 0, prev = null;
  for (const el of cells) {
    touched.clear();
    const a = performance.now();
    if (mode === 'focus') el.focus();
    else if (mode === 'arrow') {
      // A new row starts with a plain focus; every other step is a real ArrowRight through the grid's handler.
      if (cells.indexOf(el) % 13 === 0) el.focus();
      else prev.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowRight' }));
      if (document.activeElement !== el) throw new Error('arrow: focus at ' + cells.indexOf(document.activeElement));
    }
    else {
      if (prev) ev('mouseout', prev, { relatedTarget: el });
      ev('mouseover', el, { relatedTarget: prev });
      if (mode === 'paint' && !prev) ev('mousedown', el);
    }
    await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
    const b = performance.now();
    document.body.getBoundingClientRect(); // style + layout
    getComputedStyle(el).outlineWidth;
    const c = performance.now();
    script.push(b - a); total.push(c - a); cellSum += touched.size; prev = el;
  }
  if (mode === 'paint') ev('mouseup', prev);
  if (mode === 'focus' || mode === 'arrow') prev.blur(); else ev('mouseout', prev, { relatedTarget: document.body });
  mo.disconnect();
  if (mode === 'paint' && ![...grid.querySelectorAll('.fill')].every((f) => f.style.width === '100%')) throw new Error('paint missed cells');
  const s = (x) => [...x].sort((p, q) => p - q);
  return { script: s(script)[84], total: s(total)[84], p95: s(total)[160], max: s(total)[168], muts: muts / 169, cells: cellSum / 169 };
};

const open = {
  Nash: async (p) => { await p.getByRole('button', { name: 'Push/Fold', exact: true }).click(); await p.getByRole('button', { name: 'Nash chart', exact: true }).click(); await p.waitForSelector('.nc-grid .nc-cell'); },
  Study: async (p) => { await p.getByRole('button', { name: 'Study', exact: true }).click(); await p.getByRole('button', { name: /^Push\/fold ≤/ }).click(); await p.waitForSelector('.grid .st-cell', { timeout: 60000 }); },
  Preflop: async (p) => { await p.getByRole('button', { name: 'Study', exact: true }).click(); await p.getByRole('button', { name: /^Preflop 15/ }).click(); await p.waitForSelector('.pf-grid .pf-cell', { timeout: 60000 }); },
  Ranges: async (p) => { await p.getByRole('button', { name: 'Ranges', exact: true }).click(); await p.waitForSelector('.grid .cell'); },
};
const modes = { Nash: ['hover', 'focus', 'arrow'], Study: ['hover', 'focus', 'arrow'], Preflop: ['hover', 'focus', 'arrow'], Ranges: ['hover', 'paint', 'arrow'] };

(async () => {
  const browser = await chromium.launch();
  const out = {}; const errors = [];
  const pages = {};
  for (const [n, url] of sites) {
    const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
    await p.goto(url); pages[n] = p;
    pages[n].cdp = await p.context().newCDPSession(p);
  }
  for (const view of (process.env.VIEWS ?? Object.keys(modes).join()).split(',')) {
    for (const [n] of sites) { await open[view](pages[n]); await pages[n].waitForTimeout(400); }
    for (let i = 0; i <= rounds; i++) for (const mode of modes[view]) {
      for (const [n] of i % 2 ? [...sites].reverse() : sites) {
        const p = pages[n];
        if (mode === 'arrow' && !(await p.locator('.grid[role=grid]').count())) continue;
        if (mode === 'paint') { await p.getByRole('button', { name: 'Xoá lưới', exact: true }).click(); }
        await p.bringToFront();
        await p.cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
        const r = await p.evaluate(sweep, mode);
        await p.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        if (i) ((out[`${view}.${mode}`] ??= {})[n] ??= []).push(r); // round 0 = warm-up
      }
    }
  }
  await browser.close();
  console.log(`throttle x${throttle}, ${rounds} rounds, ms per cell (median of rounds)`);
  for (const [k, v] of Object.entries(out)) for (const [n, rs] of Object.entries(v)) {
    const g = (f) => med(rs.map((r) => r[f])).toFixed(2);
    console.log(`${k.padEnd(15)} ${n.padEnd(6)} script ${g('script')}  +layout ${g('total')}  p95 ${g('p95')}  max ${g('max')}  mutations ${g('muts')}  cells touched ${g('cells')}`);
  }
  console.log('page errors:', errors.length ? errors : 0);
})();
