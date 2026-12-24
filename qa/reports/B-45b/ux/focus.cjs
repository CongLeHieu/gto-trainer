const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:390,height:844}});
const foc=()=>p.evaluate(()=>{const a=document.activeElement,s=getComputedStyle(a);return `${a.tagName}.${a.className} "${(a.textContent||'').slice(0,30)}" ${s.outlineStyle} ${s.outlineWidth} scrollY=${scrollY}`});
await p.goto('http://localhost:4175');await p.getByRole('button',{name:'Preflop 15–60bb',exact:true}).click();
await p.getByRole('button',{name:'Bắt đầu drill'}).click();
for(let i=0;i<5;i++){await p.waitForSelector('.pfd-act:not([disabled])');await p.waitForFunction(()=>!document.querySelector('.dr-feedback,.pfd-busy'));await p.keyboard.press('a');await p.waitForSelector('.dr-feedback');if(i<4)await p.keyboard.press('Space');}
const r=p.getByRole('button',{name:'Báo cáo phiên'});await r.focus();await p.keyboard.press('Enter');await p.waitForSelector('.dr-report h3');console.log('open',await foc());
for(let i=0;i<4;i++){await p.keyboard.press('Tab');console.log('tab',await foc());}
await p.getByRole('button',{name:'Đóng báo cáo'}).focus();await p.keyboard.press('Enter');await p.waitForTimeout(200);console.log('closed',await foc());
await p.getByRole('button',{name:'Xem trong Study'}).focus();await p.keyboard.press('Enter');await p.waitForTimeout(4000);console.log('study',await foc());await p.screenshot({path:'/home/user/gto-trainer/qa/reports/B-45b/ux/p-study.png'});
await p.goBack({timeout:3000}).catch(()=>{});console.log('back',p.url());
await b.close()})()
