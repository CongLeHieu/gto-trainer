// lists the visible form fields with their labels: TABLE_PORT=.. node qa/scripts/rc4-fields.cjs
const { chromium } = require('playwright');
(async () => { const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`); const p = b.contexts()[0].pages().filter((x) => x.url().startsWith('http')).pop();
console.log((await p.locator('input:visible,select:visible,textarea:visible').evaluateAll((els) => els.map((e) => `[${e.type}] ${e.getAttribute('aria-label') || [...(e.labels || [])].map((l) => l.innerText.replace(/\s+/g, ' ').slice(0, 60)).join('/')} = ${e.type === 'radio' || e.type === 'checkbox' ? e.checked : e.value}${e.disabled ? ' DISABLED ' + (e.title || '') : ''}`))).join('\n')); process.exit(0); })();
