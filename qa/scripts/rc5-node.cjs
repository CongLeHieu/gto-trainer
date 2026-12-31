// Round 5: on the open Study page of table.cjs pick a situation and print what it says. TABLE_PORT=9377 node qa/scripts/rc5-node.cjs "<situation>" "<label>=<option>;..." [hand,hand] [ICM|chipEV] [shot]
const { chromium } = require('playwright');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // a typed name is text, not a pattern
(async () => {
  const [kind, picks, hands, model, shot] = process.argv.slice(2), b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`), p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
  p.setDefaultTimeout(8000); if (process.env.PHONE) await p.setViewportSize({ width: 390, height: 844 }); else await p.setViewportSize({ width: 1280, height: 900 });
  const done = async () => { await p.waitForTimeout(500); await p.waitForFunction(() => !/Đang (giải|tải|chờ)/.test(document.querySelector('.pf-statusrow')?.innerText ?? '') && !/Đang giải/.test(document.querySelector('main').innerText), null, { timeout: 90000 }); await p.waitForTimeout(300); };
  if (kind) { const l = p.locator('.pf-nodes label', { hasText: new RegExp(`^\\s*${esc(kind)}\\s*$`) }).first(); if (!(await l.isVisible())) for (const s of await p.locator('.pf-nodes summary').all()) if (!(await l.isVisible())) await s.click(); await l.click(); }
  if (model) await p.locator('label', { hasText: model }).locator('input[name=pfs-model]').first().check();
  for (const x of (picks || '').split(';').filter(Boolean)) { const [l, o] = x.split('='); await p.getByLabel(l, { exact: true }).last().selectOption({ label: o }); }
  await done(); const t = async (s) => (await p.locator(s).allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' || ');
  console.log(`== ${await t('.pf-title')}\n  missing: ${await t('.pf-missing')}\n  notes: ${await t('.pf-narrow, .st-rare:not(.pf-missing), .pf-model-off')}\n  ${await t('.pf-summary')}`);
  for (const h of (hands || '').split(',').filter(Boolean)) { await p.locator('.hand-grid button, .hand-grid [role=gridcell], .hand-grid [role=button], .grid button', { hasText: new RegExp(`^${esc(h)}$`) }).first().click({ timeout: 3000 }).catch((e) => console.log('no cell', h, e.message.split('\n')[0])); await p.waitForTimeout(250); console.log(`  [${h}] ${(await p.locator('.pf-detail, .hand-detail, .st-detail').first().innerText().catch(() => '?')).replace(/\s+/g, ' ').slice(0, 330)}`); }
  if (shot) await p.screenshot({ path: shot, fullPage: true }); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
