// Second look: the only card of a review is answered, then the stage changes. node qa/scripts/r15b-last.cjs <gather.json>
const L = require('./r15-lib.cjs'), fs = require('fs');
(async () => {
  const st = { ...JSON.parse(fs.readFileSync(process.argv[2])).storage }; st[L.KEY] = JSON.stringify(JSON.parse(st[L.KEY]).filter((r) => r.hand === 'AQo' && r.grade === 'blunder').map((x) => ({ ...x, created_at: new Date(Date.parse(x.created_at) - 2 * 864e5).toISOString() }))); for (const k of Object.keys(st)) if (k.startsWith('gto.dailyPlan')) delete st[k];
  const g = await L.open(390, st), s = await g.plan(); await s.getByRole('button').first().click(); await g.ask(); await g.page.keyboard.press('f'); await g.page.locator('.tr-result').waitFor(); await g.page.waitForTimeout(1200);
  const bar = async () => (await g.bar()).match(/^.*?\d+\/\d+/)?.[0] ?? 'no bar'; console.log('answered, bar', await bar());
  await g.page.locator('.tr-run-config select').selectOption('mid'); await g.page.waitForTimeout(500); console.log('stage changed: note', await g.page.locator('p[role=status]').allInnerTexts(), 'bar', await bar());
  const p = await g.plan(); console.log('plan', (await p.innerText()).replace(/\s+/g, ' '), g.errors); await g.b.close();
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
