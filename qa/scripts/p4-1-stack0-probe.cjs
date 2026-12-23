const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:4173/?lab=postflop');
  for (const st of ['0', '0.5']) {
    await p.getByRole('textbox', { name: 'Stack hiệu dụng' }).fill(st);
    await p.getByRole('button', { name: 'Giải', exact: true }).click();
    await p.waitForTimeout(3000);
    console.log('stack', st, '|', await p.locator('p', { hasText: 'exploitability' }).innerText());
    console.log(' root:', (await p.locator('.pfl-act').allInnerTexts()).join(' / '));
    await p.locator('button.pfl-act').first().click();
    console.log(' h3:', await p.locator('h3').innerText(), '|', (await p.locator('.pfl-act').evaluateAll(es => es.map(e => e.tagName + ':' + e.textContent))).join(' / '));
  }
  await b.close();
})();
