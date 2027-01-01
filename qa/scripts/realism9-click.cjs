const { chromium } = require('playwright');
(async()=>{const b=await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`),p=b.contexts()[0].pages().filter(x=>x.url().startsWith('http')).pop();
await p.locator('.rt-table .dr-actions button:visible').filter({hasText:process.argv[2]}).first().click();await p.waitForTimeout(+process.argv[3]);
console.log('status:',await p.locator('[role=status]').allInnerTexts(), (await p.evaluate(()=>localStorage.getItem('gto.tourneyRunHand'))).slice(0,900));process.exit(0)})()
