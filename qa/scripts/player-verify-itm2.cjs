const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();for(const [type,mode] of [["freezeout","random"]]){const p=await b.newPage({viewport:{width:1280,height:800}});p.on('pageerror',e=>console.log('PE',e));await p.goto('http://localhost:4177');await p.waitForTimeout(700);
await p.locator('.settings-btn').click();await p.waitForTimeout(400);const d=p.locator('dialog,[role=dialog]').first();const S=t=>d.locator('select').filter({has:p.locator(`option[value="${t}"]`)}).first();
await S('freezeout').selectOption(type);await S('45').selectOption('45');await S('itm').selectOption('itm');await p.waitForTimeout(200);
console.log('\n##',type,mode,(await d.innerText()).match(/(.*giải · 1st.*)/)?.[0],'| warn:',await d.locator('.warn').allInnerTexts(),'| left',await d.evaluate(x=>[...x.querySelectorAll('input')].find(e=>/Số người còn lại/.test(e.closest('label')?.innerText||''))?.value));
if(type=='freezeout'&&mode=='random')await d.locator('.warn').first().scrollIntoViewIfNeeded(),await p.screenshot({path:'/tmp/itmset.png'});
await d.getByRole('button',{name:/^(Lưu|Áp dụng|Xong)/}).first().click();await p.waitForTimeout(400);
const sel=p.locator('main select');await sel.filter({has:p.locator('option[value=random]')}).selectOption(mode);
await sel.filter({has:p.locator('option[value=custom]')}).first().selectOption('custom');await p.waitForTimeout(200);
await p.locator('main details').evaluateAll(x=>x.forEach(e=>e.open=true));
if(mode=='random')await sel.filter({has:p.locator('option[value=finalTable]')}).first().selectOption('itm');
await p.getByRole('button',{name:/Bắt đầu drill/}).click();
const seen={};for(let i=0;i<14;i++){await p.waitForFunction(()=>document.querySelector('.dr-actions button:not([disabled])'),null,{timeout:60000});const t=await p.evaluate(()=>[document.querySelector('.dr-summary')?.innerText,document.querySelector('.dr-prompt')?.innerText,document.querySelectorAll('.dr-seat').length].join(' || '));if(i<14)console.log(t.replace(/\n/g,' ').slice(0,330));await p.keyboard.press('F');await p.waitForTimeout(150);await p.keyboard.press('Space');await p.waitForTimeout(400)}
await p.close()}await b.close()})().catch(e=>{console.error(e);process.exit(1)})
