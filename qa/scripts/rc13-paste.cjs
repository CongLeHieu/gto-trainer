// pastes a hand-history file on Soi hand in its own page: node qa/scripts/rc4-paste.cjs <file> [shot.png] [phone]
const { chromium } = require('playwright'); const fs = require('fs');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: process.argv[4] ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:4173/'); await p.getByRole('button', { name: 'Soi hand', exact: true }).first().click(); await p.locator('textarea').first().fill(fs.readFileSync(process.argv[2], 'utf8'));
await p.waitForTimeout(500); const btn = p.getByRole('button', { name: /Phân tích|Soi|Chấm/ }); for (const t of await btn.allInnerTexts()) console.log('btn', t); await btn.last().click();
let prev = ''; for (let i = 0; i < 80; i++) { await p.waitForTimeout(1500); const t = await p.locator('main').innerText(); if (t === prev && !/Đang (giải|chấm|phân tích)/.test(t)) break; prev = t; }
console.log(prev.replace(/\n{2,}/g, '\n')); if (process.argv[3]) await p.screenshot({ path: process.argv[3], fullPage: true }); await b.close(); })().catch((e) => { console.error(e.message); process.exit(1); });
