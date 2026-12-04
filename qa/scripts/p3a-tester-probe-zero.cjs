// P3-1a tester probe: detail rows that show "−0.00bb" (red) for a value that rounds to zero. Usage: node ... [baseUrl]
const L = require('./p3a-tester-lib.cjs');
(async () => {
  const { browser, page } = await L.open();
  await L.gotoPreflop(page);
  await L.idle(page);
  for (const [kind, hero] of [['Mở bài (RFI)', 'BTN'], ['Gặp open raise', 'BB']]) {
    await page.getByRole('radio', { name: kind }).check();
    await page.getByLabel('Vị trí hero').selectOption({ label: hero });
    await L.idle(page);
    const hits = [];
    for (let i = 0; i < 169; i++) {
      await page.locator('.pf-grid .pf-cell').nth(i).hover();
      const rows = await page.locator('.pf-detail tbody tr').evaluateAll((trs) => trs.map((tr) => [tr.cells[0].textContent.trim(), tr.cells[1].textContent, tr.cells[2].textContent, tr.cells[2].className]));
      for (const r of rows) if (r[2] === '−0.00bb') hits.push(`${await page.locator('.pf-detail th').first().textContent()} ${r[0]} ${r[1]} ${r[2]} class=${r[3]}`);
    }
    L.info(`${await L.title(page)}: rows showing −0.00bb`, `${hits.length}: ${hits.slice(0, 6).join(' | ')}`);
  }
  await L.finish(browser);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
