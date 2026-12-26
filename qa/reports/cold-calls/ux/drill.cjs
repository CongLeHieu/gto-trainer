const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();
for(const [w,h,t] of [[1280,800,false],[390,844,true]]){
 const c=await b.newContext({viewport:{width:w,height:h},hasTouch:t,isMobile:t});const p=await c.newPage();p.setDefaultTimeout(9000);const log=(...a)=>console.log(w,...a);
 p.on('pageerror',e=>log('ERR',e.message));
 await p.goto('http://localhost:4177/');await p.waitForSelector('.main-nav');
 await p.locator('.main-nav button',{hasText:'Tra cứu'}).click();await p.waitForTimeout(500);await p.locator('button',{hasText:/Preflop 15/}).first().click();await p.waitForTimeout(1500);
 // keyboard: arrows from the last visible radio; contrast
 await p.getByRole('radio',{name:'Gặp 5-bet shove'}).click();await p.waitForTimeout(1000);
 await p.keyboard.press('ArrowRight');await p.waitForTimeout(600);log('arrow after 5-bet shove ->',await p.evaluate(()=>document.activeElement.tagName+'|'+document.querySelector('input[name=pfs-node]:checked')?.parentElement.innerText));
 log('contrast',JSON.stringify(await p.evaluate(()=>{const L=s=>{const a=s.match(/[\d.]+/g).slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*a[0]+.7152*a[1]+.0722*a[2]};const e=document.querySelector('.pf-node-group .muted');const fg=getComputedStyle(e).color;const r=getComputedStyle(document.documentElement);const pan=r.getPropertyValue('--panel').trim();const d=document.createElement('i');d.style.color=pan;document.body.append(d);const bg=getComputedStyle(d).color;const a=L(fg),z=L(bg);return {fg,bg,ratio:((Math.max(a,z)+.05)/(Math.min(a,z)+.05)).toFixed(2)}})));
 await p.locator('.main-nav button',{hasText:'Luyện tập'}).click();await p.waitForTimeout(400);await p.locator('.section-nav button').nth(1).click();await p.waitForTimeout(700);
 await p.getByLabel('Độ khó').first().selectOption({label:'Tự chọn (theo cấu hình)'});
 const d=p.locator('details.dr-config');if(await d.getAttribute('open')===null)await d.locator('summary').first().click();
 const cold=['Gặp open và call','Gặp open và 3-bet shove','Open, gặp squeeze','Call open, gặp squeeze','Squeeze, người open shove','Squeeze, người call shove','Open, gặp squeeze shove','Call open, gặp squeeze shove'];
 const boxes=p.locator('.pf-node-group input[type=checkbox]');
 for(const k of cold)await p.getByRole('checkbox',{name:k,exact:true}).setChecked(true);
 for(let i=0;i<await boxes.count();i++){const n=(await boxes.nth(i).locator('..').innerText()).trim();if(!cold.includes(n))await boxes.nth(i).setChecked(false)}
 await p.getByRole('button',{name:'Bắt đầu drill'}).click();
 const seen=new Set();
 for(let i=0;i<9;i++){await p.waitForSelector('.dr-actions button.pfd-act:not([disabled])',{timeout:25000});
  const x=await p.evaluate(()=>({sum:document.querySelector('.dr-summary').innerText,prompt:document.querySelector('.dr-prompt').innerText,price:document.querySelector('.dr-price').innerText,notes:[...document.querySelectorAll('.dr-spot > p.muted.small')].map(e=>e.innerText).slice(1),seats:[...document.querySelectorAll('.dr-seat')].map(e=>e.innerText.replace(/\n/g,' ')),act:[...document.querySelectorAll('.pfd-act')].map(e=>e.innerText+' '+Math.round(e.getBoundingClientRect().height)),sw:document.documentElement.scrollWidth,actBottom:Math.round(document.querySelector('.dr-actions').getBoundingClientRect().bottom)}));
  log(i,JSON.stringify(x));if(i<4)await p.screenshot({path:`${__dirname}/hand${i}-${w}.png`});
  await p.locator('.pfd-act').last().click();await p.waitForTimeout(400);log('  FB',(await p.locator('.dr-feedback').innerText()).replace(/\n/g,' | '));
  if(i<4)await p.screenshot({path:`${__dirname}/fb${i}-${w}.png`});
  await p.locator('.dr-actions button.primary').click();await p.waitForTimeout(300);}
 await c.close();}
await b.close()})().catch(e=>{console.log('FAIL',e.message.slice(0,700));process.exit(1)});
