// Plays whole runs in the real UI and cross-checks pot, price, chips, places. node player-verify-run.cjs <name> <start> <avg> <speed> <field> <w> [maxHands]
const {chromium}=require('playwright');const [,,name,start,avg,speed,field,w,max]=process.argv;
(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:+w,height:+w<500?844:800}});const p=await c.newPage();
const errs=[];p.on('console',m=>m.type()=='error'&&errs.push(m.text()));p.on('pageerror',e=>errs.push('PE '+e));
await p.goto('http://localhost:4177');await p.waitForTimeout(800);
// field size and freezeout through the stored settings, as the settings drawer writes them
await p.getByRole('button',{name:'Chơi cả giải',exact:true}).click();await p.waitForTimeout(600);
const st=async()=>JSON.parse(await p.evaluate(()=>localStorage['gto.tourneyRun']||'null'));
const sel=p.locator('.tr-run-config select');await sel.nth(0).selectOption(start);await sel.nth(1).selectOption(avg);await sel.nth(2).selectOption(speed);
if(+field){await p.locator('.settings-btn').click();await p.waitForTimeout(500);const nums=p.getByLabel(/Số người|Field|Quy mô/i);console.log('field labels',await nums.count(),(await p.locator('dialog,[role=dialog]').innerText()).slice(0,300).replace(/\n/g,' | '));
 await p.keyboard.press('Escape');}
console.log(await p.locator('.tr-run-config + p').innerText());
await p.locator('.dr-start').click();const seen={};let hands=0,slow=[],reload=0;const f=s=>parseFloat(s.replace(',','.'));
while(hands<+(max||400)){const t0=Date.now();await p.waitForFunction(()=>document.querySelector('.tr-finish')||document.querySelector('.warn[role=alert]')||(document.querySelector('.dr-spot')&&document.querySelector('.dr-spot').getAttribute('aria-busy')=='false'&&!document.querySelector('p[role=status].muted.small')?.innerText?.startsWith('Đang')),null,{timeout:120000});slow.push(Date.now()-t0);
 if(await p.locator('.tr-finish').count())break;
 const d=await p.evaluate(()=>({head:document.querySelector('.tr-run-head')?.innerText,prompt:document.querySelector('.dr-prompt')?.innerText,seats:[...document.querySelectorAll('.dr-seat')].map(e=>e.innerText.replace(/\n/g,' ')),btn:[...document.querySelectorAll('.dr-actions button')].map(e=>e.innerText+(e.disabled?'*':'')),free:[...document.querySelectorAll('.dr-spot > p.muted')].map(e=>e.innerText).join('|'),hero:[...document.querySelectorAll('.dr-seat')].findIndex(e=>e.classList.contains('dr-hero')),res:document.querySelector('.tr-result')?.innerText}));
 hands++;
 if(!d.res){ // independent pot from the seats on screen
  const s=d.seats.map(x=>({st:f(x.match(/([\d.,]+)bb/)[1]),post:f((x.match(/đặt ([\d.,]+)/)||[0,'0'])[1]),in:/shove|call|all-in từ/.test(x)}));const n=s.length,h=s[d.hero];
  const anteBB=1;const antePaid=Math.max(0,Math.min(s[n-1].st-Math.min(1,s[n-1].st),anteBB));const live=(q,i)=>q.st-(i==n-1?antePaid:0);const hl=live(h,d.hero);
  const sh=Math.max(1,...s.map((q,i)=>/shove/.test(d.seats[i])?live(q,i):0));
  const pot=antePaid+s.reduce((a,q,i)=>{let bl=i==n-1?Math.min(1,q.st):i==n-2?Math.min(.5,q.st):0;const bet=/shove|call/.test(d.seats[i])?Math.min(sh,live(q,i)):bl;return a+Math.min(bet,hl)},0);
  const m=d.prompt.match(/Pot ([\d.,]+)bb/);if(m&&Math.abs(f(m[1])-pot)>.16)console.log('POT?',m[1],pot.toFixed(2),d.prompt,d.seats);
  const kind=d.prompt.replace(/[\d.,]+/g,'#').replace(/\b(UTG(\+#)?|LJ|HJ|CO|BTN|SB|BB)\b/g,'P')+d.btn.map(x=>x.replace(/[\d.,]+/g,'#')).join('/')+d.free.slice(0,60);
  if(!seen[kind]){seen[kind]=1;console.log('\n['+hands+']',d.head,'\n  ',d.seats.join(' ; '),'\n  ',d.prompt,'\n  ',d.btn.join(' / '),'|',d.free)}
  if(hands==5&&!reload){reload=1;const cards=()=>p.locator('.dr-spot > .hand').innerHTML();const a=await cards()+d.prompt;await p.reload();await p.getByRole('button',{name:'Chơi cả giải',exact:true}).click();await p.waitForFunction(()=>document.querySelector('.dr-spot'),null,{timeout:60000});await p.waitForTimeout(300);console.log('RELOAD same hand:',a===await cards()+await p.locator('.dr-prompt').innerText());continue}
  const over=d.btn.some(x=>/lại/.test(x));const call=/call/i.test(d.btn[0]);
  const deep=h.st>12;const k=over&&hands%2?'A':(call?(hands%5==0):(deep?hands%4==0:hands%3==0))||/Check/.test(d.btn[0])?(call||/Check/.test(d.btn[0])?'C':'S'):'F';
  if(name=='hyper'&&hands==2)await p.screenshot({path:'/tmp/phone.png',fullPage:true});
  await p.keyboard.press(k);await p.waitForTimeout(60);
  const s2=await st();const tot=s2.seats.reduce((a,x)=>a+(x?x.chips:0),0)+s2.fieldChips;if(!s2.finish&&Math.abs(tot-s2.total)>1e-6)console.log('CHIPS',tot,s2.total);
  const r=await p.locator('.tr-result').innerText();const rk=(r.match(/side pot|chia|all-in lại|bị loại|all-in từ/g)||[]).sort().join();
  const fb=await p.locator('.dr-spot .dr-feedback').innerText().catch(()=>'');
  if((rk&&!seen['r'+rk])||(fb&&!seen['fb'+kind+k])){seen['r'+rk]=1;seen['fb'+kind+k]=1;console.log('   =>',k,r,'\n     ',fb.replace(/\n/g,' '))}
 } else if(!seen['auto'+d.prompt]){seen['auto'+d.prompt]=1;console.log('\n[auto]',d.prompt,'|',d.seats.join(' ; '),'|',d.res)}
 if(await p.locator('.tr-finish').count())break;
 await p.keyboard.press('Space');await p.waitForTimeout(40);
}
const s=await st();console.log('\nEND',hands,(await p.locator('.tr-finish').innerText().catch(()=>'')).replace(/\n/g,' '),'\nfinish',s?.finish,'payout',s?.finish&&s.settings.payouts[s.finish.place-1]*s.pool,'log',s?.log.slice(-3),'trail',s?.trail,'bb',s?.bb);
slow.sort((a,b)=>a-b);console.log('wait ms median',slow[slow.length>>1],'max',slow[slow.length-1],'errs',errs,'scrollW',await p.evaluate(()=>document.documentElement.scrollWidth));
await p.screenshot({path:`/tmp/end-${name}.png`});await b.close()})().catch(e=>{console.error(e);process.exit(1)})
