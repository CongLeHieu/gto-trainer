// P4-2 tester: equivalent turn then equivalent river on a trips flop, and what each preset puts in the form.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage(), errors = [];
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(new URL('?lab=postflop', process.argv[2] || 'http://localhost:4173/').href);
  const form = () => p.locator('.pfl-lab input, .pfl-lab textarea').evaluateAll((x) => x.map((e) => (e.type === 'checkbox' ? e.checked : e.value.slice(0, 14))).join(' ; '));
  for (const n of ['Mẫu flop', 'Mẫu turn', 'Mẫu river', 'Mẫu flop']) { await p.getByRole('button', { name: n }).click(); console.log(n, '->', await form()); }
  await p.getByRole('textbox', { name: /^Board/ }).fill('7s 7h 7d');
  await p.getByRole('textbox', { name: /^Range OOP/ }).fill('88, KTs, A5s'); await p.getByRole('textbox', { name: /^Range IP/ }).fill('AA, KQs, T9s');
  await p.getByRole('button', { name: 'Giải', exact: true }).click();
  await p.locator('button.pfl-act', { hasText: 'Check' }).waitFor({ timeout: 60000 });
  const act = () => p.locator('button.pfl-act', { hasText: 'Check' }).click();
  const deal = () => p.locator('.pfl-rivers button').evaluateAll((x) => x.map((e) => e.getAttribute('aria-label')));
  await act(); await act();
  const t = await deal(); console.log('turns', t.length, 'same', t.filter((x) => x.includes('giống')).length, t.slice(-4));
  await p.getByRole('button', { name: /^Turn 2♠/ }).click(); await p.locator('h3', { hasText: 'Lượt OOP' }).waitFor();
  const cards = () => p.locator('.pfl-board .card').allInnerTexts().then((x) => x.join(' ').replace(/\s+/g, ' '));
  console.log('board', await cards()); await act(); await act();
  const r = await deal(); console.log('rivers', r.length, 'same', r.filter((x) => x.includes('giống')).length, r.slice(0, 4));
  await p.locator('.pfl-rivers button.pfl-same').first().click(); await p.locator('h3', { hasText: 'Lượt OOP' }).waitFor();
  console.log('board', await cards(), '|', (await p.locator('.pfl-path').innerText()).replace(/\s+/g, ' '));
  await p.locator('.pfl-grid .cell:not(.pfl-out)').first().click(); console.log(await p.locator('.pfl-detail').innerText());
  await p.getByRole('button', { name: 'Đổi lá river' }).click(); console.log(await p.locator('h3').innerText());
  console.log('ERRORS', errors); await b.close();
})();
