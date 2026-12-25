// UX-3: drill links (#bai=) and Back; the bottom bar and the on-screen keyboard; widths without sideways scroll.
const { run, nav, at, ready, VIEWS, BASE } = require('./ux3-tester-lib.cjs');
const enc = (o) => '#bai=' + Buffer.from(JSON.stringify(o)).toString('base64url');
async function makeLink(p) {
  await p.goto(BASE); await ready(p); await nav(p, 'Luyện tập', 'Push/fold ≤ 20bb');
  await p.getByRole('button', { name: 'Bài drill của tôi', exact: true }).click();
  await p.getByRole('button', { name: 'Tạo tình huống' }).click(); await p.getByLabel('Tên bài').fill('Bài thử'); await p.getByRole('button', { name: 'Lưu', exact: true }).click();
  await p.getByRole('button', { name: /^Chia sẻ/ }).click(); const u = await p.getByLabel('Link chia sẻ').inputValue(); return u.slice(u.indexOf('#'));
}
const PF = 'Luyện tập/Push/fold ≤ 20bb';
run({
  async link({ open, rec }) {
    const hash = await makeLink(await open()); const shared = (p) => p.locator('.cd-shared');
    let p = await open(); await p.goto(BASE + hash); await shared(p).waitFor(); rec('fresh: the push/fold drill, hash gone', await at(p) === PF && !p.url().includes('#'), [await at(p), p.url().slice(0, 60)]);
    await p.goBack(); await p.waitForTimeout(300); rec('fresh, Back: leaves the app (the link took the place of the start page)', p.url() === 'about:blank', p.url()); await p.goForward(); await p.waitForTimeout(400); rec('Forward: the drill', await at(p) === PF, { shared: await shared(p).count() });
    await p.reload(); await ready(p); rec('a reload does not reopen it', await at(p) === PF && !(await shared(p).count()));
    p = await open(); await p.goto(BASE); await ready(p); await nav(p, 'Tra cứu', 'ICM'); await p.evaluate((h) => { location.hash = h; }, hash); await shared(p).waitFor(); rec('open tab on ICM: goes to the drill', await at(p) === PF);
    const seq = []; for (let i = 0; i < 3; i++) { await p.goBack(); await p.waitForTimeout(300); seq.push(await at(p)); } rec('open tab: one Back returns to ICM', seq[0] === 'Tra cứu/ICM', seq);
    p = await open(); await p.goto(BASE); await ready(p); await nav(p, 'Luyện tập', 'Push/fold ≤ 20bb'); await p.evaluate((h) => { location.hash = h; }, hash); await shared(p).waitFor();
    const st = await p.evaluate(() => history.state); await p.reload(); await ready(p); rec('link opened while on the drill, then a reload: the drill', await at(p) === PF, { stateAfterLink: st, at: await at(p) });
    p = await open(); await p.goto(BASE); await ready(p); await nav(p, 'Tra cứu', 'ICM'); await p.goto(BASE + hash); await shared(p).waitFor(); rec('pasted in the address bar of an open tab', await at(p) === PF);
    await p.goto(BASE + enc({ v: 1 })); await p.waitForTimeout(500); rec('a damaged link: a message in the drill', await at(p) === PF && await shared(p).count() === 1, await shared(p).innerText());
  },
  async hash({ open, rec }) {
    const p = await open(); await p.goto(BASE); await ready(p); await nav(p, 'Tra cứu', 'ICM'); await p.evaluate(() => { location.hash = '#x'; }); await p.waitForTimeout(200); await p.reload(); await ready(p);
    rec('an unknown hash typed in an open tab, then a reload: the view stays', await at(p) === 'Tra cứu/ICM', await at(p));
  },
  async keyboard({ open, rec }) {
    const p = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await p.goto(BASE); await ready(p); await nav(p, 'Tra cứu', 'Equity');
    const bar = p.locator('.main-nav'); await p.locator('#eq-p1').tap(); await p.setViewportSize({ width: 390, height: 480 }); rec('input focused: the bar stays', await bar.isVisible());
    await p.locator('.eq-hint').tap(); await p.setViewportSize({ width: 390, height: 844 }); rec('a tap beside the input: back', await bar.isVisible());
    await p.locator('#eq-p1').tap(); await p.setViewportSize({ width: 390, height: 480 }); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
    rec('keyboard closed with the input still focused (Android Back / hide key): the bar returns', await bar.isVisible());
    await p.locator('.grid [data-h="0"]').tap(); rec('a tap on the grid: the bar returns', await bar.isVisible());
    await p.locator('#eq-p1').tap(); await p.getByRole('button', { name: 'Tính equity' }).tap(); rec('Tính equity: the bar returns', await bar.isVisible());
    await nav(p, 'Tra cứu', 'Lời giải'); await ready(p); const s = p.locator('select').first(); if (await s.count()) { await s.focus(); rec('a select does not hide it', await bar.isVisible()); }
  },
  ...Object.fromEntries([320, 761, 820, 900, 901].map((w) => ['w' + w, async ({ open, rec }) => {
    const p = await open({ viewport: { width: w, height: 800 }, ...(w <= 900 ? { isMobile: true, hasTouch: true } : {}) }); await p.goto(BASE); await ready(p); const bad = [];
    for (const v of VIEWS) {
      await nav(p, ...v); await ready(p); await p.waitForTimeout(500);
      const d = await p.evaluate(() => { const r = (e) => e.getBoundingClientRect(), W = document.documentElement.clientWidth, n = r(document.querySelector('.main-nav')), t = r(document.querySelector('.hdr-tools'));
        const cut = [...document.querySelectorAll('.main-nav button, .section-nav button, header h1, .hdr-tools > *')].filter((b) => r(b).width && (r(b).right > W + 0.5 || r(b).left < -0.5 || b.matches('nav button') && b.scrollWidth > b.clientWidth + 1)).map((b) => b.textContent.slice(0, 20));
        return { over: Math.max(document.documentElement.scrollWidth, W) - innerWidth, iw: innerWidth, cut, bottom: getComputedStyle(document.querySelector('.main-nav')).position === 'fixed', clash: n.top < t.bottom && n.right > t.left + 0.5 && n.bottom > t.top }; });
      if (d.over > 0 || d.iw !== w || d.cut.length || d.clash || d.bottom !== (w <= 900)) bad.push([v.join('/'), d]);
    }
    rec('12 views: no sideways scroll, nothing cut, the bar in its place', !bad.length, bad);
    await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForTimeout(100);
  }])),
});
