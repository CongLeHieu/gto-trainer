// UX-3: Back / Forward, reload on every view, damaged stored state, no localStorage, sign-in error hash.
const { run, nav, at, ready, VIEWS, BASE } = require('./ux3-tester-lib.cjs');
const name = (v) => v.join('/');
run({
  async walk({ open, rec }) {
    const p = await open(); await p.goto(BASE); await ready(p);
    for (const v of VIEWS.slice(1)) { await nav(p, ...v); await ready(p); }
    // The section button first opens the view used last, so a step may take two history entries: compare the distinct stops.
    const len = await p.evaluate(() => history.length);
    const back = [await at(p)];
    for (let i = 0; i < 30 && back[back.length - 1] !== 'Hôm nay'; i++) { await p.goBack(); await p.waitForTimeout(60); back.push(await at(p)); }
    rec('Back passes every view in reverse', VIEWS.map(name).reverse().every((v) => back.includes(v)) && back[back.length - 1] === 'Hôm nay', { len, back });
    rec('no Back press without an effect', back.every((x, i) => !i || x !== back[i - 1]));
    const fwd = [await at(p)];
    for (let i = 1; i < back.length; i++) { await p.goForward(); await p.waitForTimeout(60); fwd.push(await at(p)); }
    rec('Forward retraces it', fwd.join() === [...back].reverse().join(), fwd);
    await ready(p);
  },
  async reload({ open, rec }) {
    const p = await open(); await p.goto(BASE); await ready(p);
    const bad = [];
    for (const v of VIEWS) {
      await nav(p, ...v); await ready(p); await p.reload(); await ready(p); await p.waitForTimeout(150);
      if (await at(p) !== name(v) || await p.locator('main .error').count()) bad.push([name(v), await at(p)]);
    }
    rec('a reload stays on each of the 12 views', !bad.length, bad);
    await p.goBack(); await p.waitForTimeout(300); rec('Back after reloads', (await at(p)) !== 'Soi hand', await at(p));
  },
  async stored({ open, rec }) {
    const bad = [];
    for (const v of ['{', '[]', '"x"', 'null', '5', '{"drill":"icm","lookup":7}', '{"lookup":{"a":1},"play":null}', '{"__proto__":{"drill":"icm"}}', '{"drill":"__proto__","play":"constructor"}', 'x'.repeat(1e5)]) {
      const p = await open(); await p.goto(BASE); await p.evaluate((x) => localStorage.setItem('gto.places', x), v); await p.reload(); await ready(p);
      await nav(p, 'Luyện tập'); const a = await at(p); await nav(p, 'Tra cứu'); const b = await at(p); await nav(p, 'Chơi'); const c = await at(p);
      if (a !== 'Luyện tập/Push/fold ≤ 20bb' || b !== 'Tra cứu/Lời giải' || c !== 'Chơi/Đấu bot') bad.push([v.slice(0, 40), a, b, c]);
      await p.context().close();
    }
    rec('10 damaged gto.places: first views', !bad.length, bad);
  },
  async state({ open, rec }) {
    const bad = [];
    for (const v of [null, 5, 'x', [], { place: 'nope' }, { place: '__proto__' }, { place: 3 }, { place: { a: 1 } }, { place: null, other: 1 }]) {
      const p = await open(); await p.goto(BASE); await ready(p); await nav(p, 'Soi hand');
      await p.evaluate((x) => history.replaceState(x, ''), v); await p.reload(); await ready(p);
      const a = await at(p); await nav(p, 'Chơi'); await p.goBack(); await p.waitForTimeout(100);
      if (a !== 'Hôm nay' || await at(p) !== 'Hôm nay') bad.push([v, a, await at(p)]);
      await p.context().close();
    }
    rec('9 damaged history states: a start at Hôm nay, Back works', !bad.length, bad);
  },
  async nostorage({ open, rec }) {
    const p = await open({}, () => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
    await p.goto(BASE); await ready(p);
    for (const v of VIEWS) { await nav(p, ...v); await ready(p); if (await at(p) !== name(v)) rec('view ' + name(v), false, await at(p)); }
    await nav(p, 'Tra cứu'); rec('the last view is kept in memory', await at(p) === 'Tra cứu/ICM', await at(p));
    await p.goBack(); await p.waitForTimeout(100); rec('Back', await at(p) === 'Soi hand', await at(p));
    await p.reload(); await ready(p); rec('reload', await at(p) === 'Soi hand', await at(p));
  },
  async authError({ open, rec }) {
    const H = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid';
    const p = await open(); await p.goto(BASE + H); await ready(p); await p.waitForTimeout(500);
    const seen = async () => ({ at: await at(p), url: p.url(), st: await p.evaluate(() => history.state), msg: /đã hết hạn hoặc đã được dùng/.test(await p.locator('header').innerText()), header: await p.locator('.hdr-tools').innerText() });
    const s = await seen(); const local = /Local mode|Lưu trên máy này/.test(s.header); // a build without Supabase keeps the hash and has no sign-in
    rec(`fresh: the app starts, place set${local ? ' (Local mode: no message to show)' : ', message shown, hash gone'}`, s.st?.place === 'plan' && (local || (s.msg && !s.url.includes('#'))), s);
    await nav(p, 'Soi hand'); await p.goBack(); await p.waitForTimeout(100); rec('Back stays in the app', await at(p) === 'Hôm nay', await at(p));
    await p.reload(); await ready(p); rec('a reload does not repeat it', !(await seen()).msg);
    await nav(p, 'Tra cứu', 'ICM'); await p.evaluate((h) => { location.hash = h; }, H); await p.waitForTimeout(300);
    rec('typed in an open tab: the view stays', await at(p) === 'Tra cứu/ICM', await seen());
    await p.reload(); await ready(p); console.log('INFO  authError: reload of that entry', JSON.stringify(await seen()));
  },
});
