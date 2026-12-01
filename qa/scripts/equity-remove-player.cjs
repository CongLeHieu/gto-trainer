const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage();await p.goto('http://localhost:4173/');
await p.locator('nav button',{hasText:'Equity'}).click();
const inp=()=>p.locator('.panel .row input.grow');
for(let i=0;i<4;i++) await p.getByRole('button',{name:'+ Người chơi'}).click();
for(let i=0;i<6;i++) await inp().nth(i).fill('P'+(i+1)+'val');
console.log('6 vals', await inp().evaluateAll(es=>es.map(e=>e.value)), 'x count', await p.locator('button.link.danger').count());
await p.locator('button.link.danger').nth(1).click(); // remove P2
console.log('after removing P2:', await inp().evaluateAll(es=>es.map(e=>e.value)));
for(let k=0;k<5;k++){const n=await p.locator('button.link.danger').count(); console.log('x count',n,'inputs',await inp().count()); if(!n)break; await p.locator('button.link.danger').last().click();}
console.log(await inp().evaluateAll(es=>es.map(e=>e.value)));
await b.close();})();
