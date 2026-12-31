// Pastes a file into Soi hand in the browser of table.cjs (TABLE_PORT) and prints the page: node qa/scripts/rc2-paste.cjs <file>
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT ?? 9333}`); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
  await p.locator('textarea').first().fill(require('fs').readFileSync(process.argv[2], 'utf8')); await p.getByRole('button', { name: 'Phân tích', exact: true }).click(); await p.waitForTimeout(9000);
  console.log((await p.locator('main').innerText()).replace(/\n{2,}/g, '\n')); process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });
