const{chromium}=require('playwright');
(async()=>{const b=await chromium.connectOverCDP('http://127.0.0.1:9402');const p=b.contexts()[0].pages().filter(x=>x.url().startsWith('http')).pop();p.setDefaultTimeout(15000);
const want={test:(s)=>process.argv[2].split('|').some((x)=>s.includes(x))},act=process.argv[3];
for(let k=0;k<70;k++){await p.waitForSelector('.dr-spot[aria-busy=false] .dr-actions button:not([disabled])');
 const c=(await p.locator('.dr-spot .hand').innerText()).replace(/\s+/g,'');
 const t=c.replace(/10/g,'T').match(/([2-9TJQKA])(.)([2-9TJQKA])(.)/);
 const o='23456789TJQKA';let h='';if(t){const[x,y]=[t[1],t[3]].sort((a,b)=>o.indexOf(b)-o.indexOf(a));h=x+y+(x===y?'':t[2]===t[4]?'s':'o');}
 if(want.test(h)){console.log('hand',k,h);const btn=p.locator('.dr-spot .pfd-act',{hasText:act}).first();if(await btn.count()){console.log(await p.locator('.dr-prompt').innerText(),await p.locator('.dr-price').innerText());await btn.click();await p.waitForSelector('.dr-feedback');console.log(await p.locator('.dr-feedback').innerText());await p.screenshot({path:'/tmp/rc2/prem.png'});process.exit(0)}}
 await p.locator('.dr-spot .pfd-act').first().click();await p.waitForSelector('.dr-feedback');await p.locator('.dr-spot').getByRole('button',{name:/Tiếp/}).click();}
console.log('none');process.exit(0)})()
