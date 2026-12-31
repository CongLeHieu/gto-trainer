// CLR-1 verify (realism R-3): play preflop drill hands at random in the browser and collect every verdict where the
// chosen action has the highest EV in the shown table, or ties the named best within 0.01bb.
const { chromium } = require('playwright');
const N = Number(process.argv[2] ?? 150);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('http://localhost:4177/');
  await p.getByRole('button', { name: 'Luyện tập', exact: true }).first().click();
  await p.getByRole('button', { name: 'Preflop 15–60bb' }).click();
  const lvl = p.getByLabel('Độ khó').first();
  if (await lvl.count()) await lvl.selectOption({ label: 'Cấp 4 — Chuyên gia' }).catch(() => {});
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
  const out = { topPicked: [], nonTopPicked: 0, bad: [], hands: 0 };
  for (let i = 0; i < N; i++) {
    const acts = p.locator('.dr-actions button.pfd-act');
    await acts.first().waitFor();
    const n = await acts.count();
    await acts.nth(Math.floor(Math.random() * n)).click();
    await p.locator('.dr-actions button.primary').waitFor();
    const r = await p.evaluate(() => {
      const btns = [...document.querySelectorAll('.dr-actions button.pfd-act')].map((e) => ({ t: e.innerText.replace(/\s+/g, ' '), chosen: e.classList.contains('dr-chosen'), best: !!e.querySelector('.dr-best') }));
      const rows = [...document.querySelectorAll('table tr')].map((tr) => [...tr.cells].map((c) => c.innerText)).filter((c) => c.length === 3 && /bb$/.test(c[2]));
      const verdict = [...document.querySelectorAll('p, div')].map((e) => e.innerText).find((t) => /^(Chuẩn|Ổn|Hơi lệch|Sai nặng|Sai)/.test(t) && /tốt nhất/.test(t) && t.length < 600) ?? '';
      const title = document.querySelector('h3, h2')?.innerText ?? '';
      return { btns, rows, verdict, title };
    });
    out.hands++;
    const evs = r.rows.map((c) => Number(c[2].replace('bb', '').replace('+', '').replace('−', '-')));
    const ci = r.btns.findIndex((x) => x.chosen);
    const max = Math.max(...evs);
    const rec = { verdict: r.verdict.split('\n')[0], btns: r.btns.map((x) => x.t).join(' | '), rows: r.rows.map((c) => c.join(' ')).join(' / ') };
    if (evs.length === r.btns.length && evs[ci] === max && r.btns.filter((_, j) => evs[j] === max).length >= 1) {
      out.topPicked.push(rec);
      if (/EV mất|tốt nhất là/.test(rec.verdict) || /0\.00bb/.test(rec.verdict) || !r.btns[ci].best) out.bad.push(rec);
    } else out.nonTopPicked++;
    if (/0\.00bb/.test(rec.verdict) && !/EV mất 0\.00bb/.test(rec.verdict)) out.bad.push({ zero: true, ...rec });
    await p.locator('.dr-actions button.primary').click();
  }
  console.log(JSON.stringify({ hands: out.hands, topPicked: out.topPicked.length, nonTop: out.nonTopPicked, bad: out.bad, errs, sampleTop: out.topPicked.filter((x) => /\(/.test(x.verdict)).slice(0, 8), first: out.topPicked[0], title: await p.locator("main").innerText().then((t) => t.match(/Cấu hình theo[^\n]*/)?.[0]) }, null, 1));
  await b.close();
})();
