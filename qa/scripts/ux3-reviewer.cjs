// Reviewer repros for UX-3 (no server: files of a build are served by request interception). node qa/scripts/ux3-reviewer.cjs <distDir> ; the restore and header checks need a build with VITE_SUPABASE_URL=https://fakeproj.supabase.co VITE_SUPABASE_ANON_KEY=x
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const DIR = path.resolve(process.argv[2] || 'dist'), O = 'http://app.test/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch();
  const open = async ({ w = 1280, h = 900, slow, session, url = O, touch } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch });
    await ctx.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/auth/v1/user')) return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify({ id: '11111111-1111-1111-1111-111111111111', email: 'a@b.c', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' }) });
      if (u.host !== 'app.test') return r.abort();
      const f = path.join(DIR, u.pathname === '/' ? 'index.html' : u.pathname);
      if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
      if (slow && slow.test(u.pathname)) await sleep(2500);
      return r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' });
    });
    if (session) await ctx.addInitScript(() => {
      const b = (o) => btoa(JSON.stringify(o)).replace(/=+$/, ''), exp = Math.floor(Date.now() / 1000) + 36000;
      const user = { id: '11111111-1111-1111-1111-111111111111', email: 'someone.long@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' };
      localStorage.setItem('sb-fakeproj-auth-token', JSON.stringify({ access_token: `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: user.id, exp })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: exp, user }));
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('  pageerror', e.message));
    await page.goto(url);
    await page.locator('.main-nav').waitFor();
    return page;
  };
  const at = (p) => p.evaluate(() => ({ nav: document.querySelector('.main-nav [aria-current]')?.textContent, sub: document.querySelector('.section-nav [aria-current]')?.textContent, hash: location.hash, state: JSON.stringify(history.state), len: history.length }));
  const sec = (p, t) => p.locator('.main-nav button', { hasText: t }).click();
  const only = process.argv[3];
  const run = async (name, f) => { if (only && !only.includes(name[0])) return; console.log(`\n== ${name}`); try { await f(); } catch (e) { console.log('  threw', e.message.split('\n')[0]); } };

  await run('A drill link in an open tab, then Back', async () => {
    const p = await open(); await sec(p, 'Tra cứu'); await sleep(300);
    await p.evaluate(() => { location.hash = '#bai=xyz'; }); await sleep(1200); console.log('  opened', await at(p));
    for (let i = 1; i <= 3; i++) { await p.goBack(); await sleep(700); console.log(`  back ${i}`, await at(p)); }
  });
  await run('B hash change without a place, go on, then Back', async () => {
    const p = await open(); await sec(p, 'Luyện tập'); await sleep(500);
    await p.evaluate(() => { location.hash = '#bai=xyz'; }); await sleep(800); console.log('  opened', await at(p));
    await sec(p, 'Soi hand'); await sleep(300); await p.goBack(); await sleep(500); console.log('  back', await at(p));
    await p.reload(); await sleep(800); console.log('  reload', await at(p));
  });
  await run('C Equity grid keys', async () => {
    const p = await open(); await sec(p, 'Tra cứu'); await p.locator('.section-nav button', { hasText: 'Equity' }).click();
    const inp = p.locator('#eq-p1'); await inp.fill('');
    const c = (l) => p.locator(`[role=grid] [aria-label^="${l}:"]`);
    await c('AA').focus(); await p.keyboard.down('Shift');
    for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowRight');
    await p.keyboard.up('Shift'); console.log('  shift + 4 arrows (want AA, AKs, AQs, AJs, ATs):', await inp.inputValue());
    await inp.fill('KK'); await c('AA').focus(); await p.keyboard.press('Space'); console.log('  space on AA:', await inp.inputValue());
    await c('KK').click(); console.log('  then a click on KK (want AA):', await inp.inputValue());
    await inp.fill(''); for (let i = 0; i < 2; i++) await c('QQ').evaluate((e) => e.click()); console.log('  two assistive clicks on QQ (want empty):', await inp.inputValue());
  });
  await run('D plan step, chunk loading, player moves on', async () => {
    const p = await open({ slow: /DrillTab/ }); await p.locator('.tp-steps button').first().waitFor({ timeout: 20000 });
    await p.locator('.tp-steps button').first().click(); await sec(p, 'Tra cứu'); console.log('  moved', await at(p)); await sleep(5500); console.log('  later', await at(p));
  });
  await run('E signed in, account chunk slow', async () => {
    const p = await open({ session: true, slow: /supabaseClient/ }); await sleep(1500);
    console.log('  while restoring: starter', await p.locator('.tp-start').count(), 'plan', await p.locator('.tp-steps button').count(), 'header', (await p.locator('.hdr-tools').innerText()).replace(/\s+/g, ' '));
    const b = p.locator('.tp-steps button').first(); if (await b.count()) { await b.click(); await sleep(400); console.log('  started', await at(p), 'bar', await p.locator('.tp-bar').count()); }
    await sleep(4500); console.log('  restored', await at(p), 'bar', await p.locator('.tp-bar').count(), (await p.locator('.hdr-tools').innerText()).replace(/\s+/g, ' '));
  });
  await run('F bot buttons on a phone', async () => {
    for (const [w, h] of [[390, 844], [390, 664], [360, 640]]) {
      const p = await open({ w, h, touch: true }); await sec(p, 'Chơi'); await p.getByRole('button', { name: 'Chia bài' }).click();
      await p.locator('.pb-do .pfd-act').first().waitFor({ timeout: 40000 });
      await p.evaluate(() => scrollTo(0, 0));
      console.log(`  ${w}x${h}`, JSON.stringify(await p.evaluate(() => { const n = document.querySelector('.main-nav').getBoundingClientRect(), d = document.querySelector('.pb-do').getBoundingClientRect();
        return { navTop: n.top, doTop: d.top, doBottom: d.bottom, acts: [...document.querySelectorAll('.pb-do .pfd-act')].map((b) => { const r = b.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [b.textContent, Math.round(r.top), Math.round(r.bottom), 'hit: ' + (b.contains(x) ? 'itself' : x?.closest('.main-nav') ? 'NAV' : x?.className)]; }) }; })));
    }
  });
  await run('G header overflow', async () => {
    for (const session of [false, true]) for (const w of [320, 360, 390, 600, 761, 800, 860, 900, 960, 1024, 1100]) {
      const p = await open({ w, session }); await sleep(900);
      console.log(`  ${session ? 'signed in ' : 'signed out'} ${w}`, JSON.stringify(await p.evaluate(() => { const nav = document.querySelector('.main-nav').getBoundingClientRect(); return { scrollW: document.documentElement.scrollWidth, tools: [...document.querySelectorAll('.hdr-tools > *')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }), navRight: Math.round(nav.right) }; })));
      await p.context().close();
    }
  });
  await run('H back after a sign-in link', async () => {
    const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 3600;
    const p = await open({ url: `${O}#access_token=${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: 'x', exp })}.eA&refresh_token=r&expires_in=3600&expires_at=${exp}&token_type=bearer&type=magiclink` });
    const show = async (t) => { const a = await at(p); console.log(`  ${t}`, a.nav, '|', a.state, '|', a.hash.slice(0, 20), '| entries', a.len); };
    await sleep(1500); await show('signed in'); await sec(p, 'Soi hand'); await sleep(300); await show('hands');
    for (let i = 1; i <= 2; i++) { await p.goBack(); await sleep(500); await show(`back ${i}`); }
  });
  await browser.close();
})();
