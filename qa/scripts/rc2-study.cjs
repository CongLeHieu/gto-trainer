// Preflop Study in table.cjs's browser: node qa/scripts/rc2-study.cjs <stack> <kind label> "Vị trí hero=BB;Người open=UTG;Người call=UTG+1" <hand>; prints the notes, summary and the hand's detail.
const { chromium } = require('playwright');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // a typed name is text, not a pattern
(async () => { const [st, kind, sel, hand] = process.argv.slice(2);
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT ?? 9333}`); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop(); p.setDefaultTimeout(6000);
  await p.setViewportSize({ width: 1280, height: 800 }); const m = p.locator('main');
  const say = (w) => (e) => console.log(w, e.message.slice(0, 90));
  await m.getByText(st, { exact: true }).first().click(); await p.waitForTimeout(400);
  await m.locator('details').evaluateAll((d) => d.forEach((x) => { x.open = true; }));
  await m.getByText(kind, { exact: true }).first().click().catch(say('kind')); await p.waitForTimeout(800);
  for (const x of (sel || '').split(';').filter(Boolean)) { const [n, v] = x.split('='); await p.evaluate(([n, v]) => { const g = [...document.querySelectorAll('main select, main [role=radiogroup], main fieldset, main .seg, main [role=group], main label')].filter((e) => (e.getAttribute('aria-label') || e.innerText || '').trim().startsWith(n)).pop(); if (!g) { console.log('no', n); return; } const s = g.matches('select') ? g : g.querySelector('select'); if (s) { s.value = [...s.options].find((o) => o.text.trim() === v).value; s.dispatchEvent(new Event('change', { bubbles: true })); return; } [...g.querySelectorAll('button,label,input')].find((e) => (e.innerText || e.value).trim() === v)?.click(); }, [n, v]); await p.waitForTimeout(800); }
  await m.getByRole('gridcell', { name: new RegExp(`^${esc(hand)}`) }).first().click({ timeout: 3000 }).catch(() => m.locator(`[data-hand="${hand}"], button[aria-label^="${hand}"], button[title^="${hand}"]`).first().click({ timeout: 3000 })).catch(say('hand'));
  await p.waitForTimeout(500);
  const t = (await m.innerText()).replace(/\n{2,}/g, '\n').split('\n').filter((l) => !/^[2-9TJQKA]{2}[so]?$/.test(l)); const i = t.findIndex((l) => l.includes('— ' + st + 'bb')); console.log(t.slice(i, t.findIndex((l) => l.startsWith('Dữ liệu tính sẵn ·'))).join('\n')); process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
