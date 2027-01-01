// UX audit of the screens of round realism-10: node qa/scripts/r10-ux.cjs <url> <out dir> <width> <part>
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [url, out, W, part] = process.argv.slice(2), w = +W, h = w === 390 ? 844 : w === 768 ? 1024 : 800;
const audit = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const o = { over: document.documentElement.scrollWidth - innerWidth, height: document.documentElement.scrollHeight, scrollers: [], small: {}, contrast: {}, tiny: {} };
  const rgb = (c) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return c.startsWith('color(') ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const mix = (a, b, t) => [0, 1, 2].map((i) => a[i] * t + b[i] * (1 - t));
  for (const e of document.querySelectorAll('main *, .main-nav *')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e), cls = `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`;
    if (['auto', 'scroll'].includes(s.overflowX) && e.scrollWidth > e.clientWidth + 1) o.scrollers.push(`${cls} ${e.scrollWidth}>${e.clientWidth}`);
    if (e.matches('button, select, input, summary, a[href]') && !e.matches('.cell, .term') && r.height < 40) { const k = `${cls} ${Math.round(r.height)}px`; (o.small[k] ??= []).push((e.innerText || e.ariaLabel || '').slice(0, 30)); }
    const text = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
    if (!text || e.disabled || e.closest(':disabled')) continue;
    let bg = [0x17, 0x11, 0x0e], op = 1; const chain = []; for (let x = e; x; x = x.parentElement) chain.push(x);
    for (const x of chain.reverse()) { const b = rgb(getComputedStyle(x).backgroundColor); bg = mix(b, bg, b[3]); op *= +getComputedStyle(x).opacity; }
    const c = rgb(s.color), fg = mix(c, bg, c[3] * op), a = lum(fg), b = lum(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (k < 4.5) (o.contrast[`${cls} ${k.toFixed(2)}`] ??= []).push(text.slice(0, 30));
    if (parseFloat(s.fontSize) < 11) (o.tiny[`${cls} ${s.fontSize}`] ??= []).push(text.slice(0, 12));
  }
  for (const g of ['small', 'contrast', 'tiny']) o[g] = Object.entries(o[g]).map(([k, v]) => `${k} x${v.length} "${v[0]}"`).slice(0, 14);
  return o;
};
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: w < 1000 })).newPage();
  p.setDefaultTimeout(60000);
  p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  const shot = async (n, full = true) => { await p.waitForTimeout(250); await p.screenshot({ path: `${out}/${n}-${w}.png`, fullPage: full }); console.log(`## ${n}-${w}`, JSON.stringify(await p.evaluate(audit), null, 1)); };
  const open = async (s, v) => { await p.locator('.main-nav button', { hasText: s }).click(); if (v) await p.getByRole('button', { name: v, exact: true }).first().click(); await p.waitForTimeout(400); };
  const foc = () => p.evaluate(() => { const e = document.activeElement; return `${e.tagName}.${e.className} "${(e.innerText || '').slice(0, 50)}" scrollY=${Math.round(scrollY)}`; });
  await p.goto(url);
  const parts = {
    async flop() {
      await open('Tra cứu', 'Sau flop'); await p.locator('.pft-table').waitFor(); await shot('flop');
      await p.locator('.pft-table button.link').nth(4).click(); await shot('flop-type', false); console.log('after type', await foc());
      await p.locator('.pft-model select').selectOption({ index: 1 }); await shot('flop-icm');
      await p.locator('.pft-flops button').nth(3).click(); console.log('busy focus', await foc()); await p.waitForTimeout(1500); await shot('flop-busy', false);
      const d = await p.locator('.pft-busy').evaluate((e) => e.getBoundingClientRect().top - innerHeight); console.log('busy status below fold by px', d);
      await p.getByRole('button', { name: 'Dừng' }).click(); await p.waitForTimeout(300); console.log('after stop', await foc(), await p.locator('.pft-busy').innerText());
      await p.locator('.pft-model select').selectOption('chips');
      await p.getByLabel('Flop khác').fill('Kd 8'); await p.getByRole('button', { name: 'Xem flop này' }).click(); console.log('bad flop', await p.locator('.pft-own [role=alert]').innerText());
      const y = await p.evaluate(() => scrollY); await p.locator('.pft-flops button').nth(6).click(); await p.locator('.pfl-grid').waitFor();
      console.log('hand opened, was y', y, await foc()); await shot('flop-hand');
      await p.locator('.pfl-grid .cell').nth(14).click(); await p.waitForTimeout(2500); await shot('flop-combo');
      await p.locator('button.pfl-act').first().click(); await p.waitForTimeout(400); console.log('next', await foc()); await p.locator('button.pfl-act').nth(0).click(); await p.waitForTimeout(600); console.log('next2', await foc()); await shot('flop-turn');
      if (await p.locator('button.pfl-river').count()) { await p.locator('button.pfl-river').nth(20).click(); await p.waitForTimeout(300); await shot('flop-turn-busy', false); await p.locator('.pfl-grid').waitFor(); await shot('flop-turn-hand', false); }
      await p.goBack(); await p.waitForTimeout(600); console.log('back 1:', await p.locator('h2').first().innerText(), await foc());
      await p.goForward(); await p.waitForTimeout(500); console.log('forward:', await p.locator('h2').first().innerText());
    },
    async bot() {
      await open('Chơi', 'Đấu bot'); await shot('bot-setup'); await p.getByRole('button', { name: 'Chia bài' }).click();
      const next = p.locator('.pb-do button.primary:enabled'), option = p.locator('.pb-do .pfd-act');
      for (let hand = 0, n = 0; hand < 3; hand++) {
        for (;;) { await option.first().or(next).first().waitFor(); if (await next.count()) break; if (n++ < 2) await shot(`bot-play${n}`, false);
          const l = await option.allInnerTexts(), c = l.findIndex((x) => /^(Check|Call)/.test(x)), r = l.findIndex((x) => /^Raise/.test(x)); await option.nth(c >= 0 ? c : r >= 0 ? r : 0).click(); await p.waitForTimeout(80); }
        if (hand < 2) await next.click();
      }
      await shot('bot-end'); console.log('end focus', await foc());
      const again = p.getByRole('button', { name: /[Cc]hơi lại/ }); console.log('again', await again.allInnerTexts());
      if (await again.count()) { await again.first().click(); await option.first().waitFor(); await shot('bot-replay', false); console.log('replay', await foc()); }
      await open('Hôm nay'); await shot('plan-botplay');
    },
    async hands() {
      const fx = (f) => fs.readFileSync(path.join(__dirname, '../../tests/fixtures/hh', f), 'utf8').trim();
      await open('Soi hand'); await shot('hh-empty'); await p.locator('textarea').fill(fs.readdirSync(path.join(__dirname, '../../tests/fixtures/hh')).filter((f) => f.endsWith('.txt')).map(fx).join('\n\n\n'));
      await p.getByLabel('Chấm theo').waitFor(); await shot('hh-loaded'); await p.getByLabel('Chấm theo').selectOption('icm'); await p.getByLabel(/^Còn lại/).fill('5000'); await shot('hh-wrong', false);
      await p.getByLabel(/^Còn lại/).fill('160'); await p.getByRole('button', { name: /^Phân tích/ }).first().click(); await p.waitForTimeout(700); await shot('hh-run', false);
      await p.getByRole('button', { name: /Dừng/ }).waitFor({ state: 'detached', timeout: 240000 }); await shot('hh-done');
      await p.getByRole('button', { name: 'Đưa vào Kế hoạch luyện' }).click(); await p.getByText(/Đã đưa \d+/).waitFor(); console.log('saved focus', await foc()); await shot('hh-saved', false);
      await p.getByRole('button', { name: 'Kế hoạch luyện' }).last().click(); await p.waitForTimeout(600); await shot('hh-plan'); await p.goBack(); await p.waitForTimeout(500); console.log('back', (await p.locator('main').innerText()).slice(0, 80));
    },
    async over() {
      await open('Hôm nay'); await shot('plan-first'); await open('Luyện tập', 'Gặp shove và call'); await shot('over-setup'); await p.getByRole('button', { name: 'Bắt đầu luyện' }).click();
      await p.waitForTimeout(150); await shot('over-load', false); await p.locator('.dr-actions button:not([disabled])').first().waitFor(); await shot('over-ask'); await p.locator('.dr-actions button:not([disabled])').first().click(); await p.locator('.tr-result').waitFor(); await shot('over-done'); console.log('done', await foc());
    },
    async mini() {
      await open('Chơi', 'Giải tay đôi'); await shot('mini-setup'); await p.getByRole('button', { name: 'Bắt đầu giải' }).click(); await p.locator('.pb-do .pfd-act').first().waitFor(); await shot('mini-play');
      const next = p.locator('.pb-do button.primary:enabled'), f = p.locator('.pb-do .pfd-act'); for (let i = 0; i < 9 && !(await next.count()); i++) { await f.first().or(next).first().waitFor(); if (await next.count()) break; const l = await f.allInnerTexts(); await f.nth(Math.max(0, l.findIndex((x) => /^(Check|Call)/.test(x)))).click(); await p.waitForTimeout(100); } await shot('mini-end');
    },
    async run() {
      await open('Chơi', 'Chơi cả giải'); await shot('run-setup'); console.log(await p.locator('.tr-run-config select').first().locator('option').evaluateAll((x) => x.map((o) => o.value + ':' + o.text)));
      await p.locator('.tr-run-config select').first().selectOption({ label: 'Bubble' }).catch(async () => p.locator('.tr-run-config select').first().selectOption({ index: 2 }));
      await p.getByRole('button', { name: 'Bắt đầu giải' }).click(); let post = 0, asks = 0;
      for (let i = 0; i < 60 && post < 1; i++) {
        await p.waitForFunction(() => document.querySelector('.tr-finish') || [...document.querySelectorAll('button')].some((x) => x.textContent.startsWith('Ván tiếp') && !x.disabled) || document.querySelector('.dr-actions button:not([disabled])'), null, { timeout: 120000 });
        if (await p.locator('.tr-finish').count()) { await shot('run-finish'); break; }
        const n = p.getByRole('button', { name: /^Ván tiếp/ }); if (await n.count()) { if (i < 6) await shot('run-hand'); await n.click(); await p.waitForTimeout(80); continue; }
        if (asks++ === 0) await shot('run-ask');
        const o = p.locator('.dr-actions button'), l = await o.allInnerTexts(); if (await p.locator('.rt-table').count() && /Flop|Turn|River/.test(await p.locator('.dr-prompt').first().innerText())) { post++; await shot('run-flop'); }
        const c = l.findIndex((x) => /^(Check|Call)/.test(x)); await o.nth(Math.max(0, c)).click(); await p.waitForTimeout(80);
      }
    },
  };
  for (const k of part.split(',')) { try { await parts[k](); } catch (e) { console.log('FAILED', k, e.message.slice(0, 300)); await p.screenshot({ path: `${out}/fail-${k}-${w}.png` }); } }
  await b.close();
})();
