const { chromium } = require('playwright');
const D='/home/user/gto-trainer/qa/reports/B-45b/ux/';
(async()=>{const b=await chromium.launch();
for(const [tag,w,h] of [['d',1280,800],['p',390,844]]){
 const p=await b.newPage({viewport:{width:w,height:h},hasTouch:tag==='p',isMobile:tag==='p'});
 const vs=n=>p.screenshot({path:`${D}${tag}-${n}.png`}), fs=n=>p.screenshot({path:`${D}${tag}-${n}.png`,fullPage:true});
 const dealt=()=>p.waitForFunction(()=>document.querySelector('.pfd-act:not([disabled])')&&!document.querySelector('.dr-feedback,.pfd-busy'),null,{timeout:60000});
 const foc=()=>p.evaluate(()=>{const a=document.activeElement,s=getComputedStyle(a),r=a.getBoundingClientRect();return `${a.tagName}.${a.className} "${(a.textContent||'').slice(0,30)}" outline=${s.outlineStyle} ${s.outlineWidth} y=${Math.round(r.top)}`});
 const pos=()=>p.evaluate(()=>Object.fromEntries(['.dr-replay-banner','.dr-spot','.hand','.dr-rng','.dr-timer','.dr-actions','.dr-feedback','.dr-report','.dr-session'].map(s=>{const e=document.querySelector(s);if(!e)return[s,null];const r=e.getBoundingClientRect();return[s,[Math.round(r.top),Math.round(r.bottom)]]})));
 await p.goto('http://localhost:4175');await p.getByRole('button',{name:'Preflop 15–60bb',exact:true}).click();await p.waitForSelector('text=Drill preflop 15–60bb');
 await p.locator('.dr-config summary').click();await fs('config-cap1');
 console.log(tag,'sizes',await p.evaluate(()=>[...document.querySelectorAll('.drill button,.drill select,.drill label,.drill summary')].map(e=>{const r=e.getBoundingClientRect();return `${e.tagName}:${e.textContent.slice(0,22)}:${Math.round(r.width)}x${Math.round(r.height)}`}).join(' | ')));
 await p.locator('.dr-config summary').click();
 await p.getByLabel('Độ khó').selectOption('4');
 await p.getByRole('button',{name:'Bắt đầu drill'}).click();await p.locator('.dr-timer').waitFor({timeout:60000});await vs('cap4-live');console.log(tag,'cap4',await pos(),await foc());
 console.log(await p.locator('.dr-spot').innerText());
 await p.waitForTimeout(12200);await vs('cap4-low');
 await p.locator('.dr-feedback').waitFor({timeout:9000});await vs('timeout');console.log(tag,'timeout',await pos(),await foc());console.log(await p.locator('.dr-feedback').innerText());
 for(let i=0;i<8;i++){await p.keyboard.press('Space');await dealt();await p.keyboard.press('a');await p.locator('.dr-feedback').waitFor();if(await p.locator('.dr-feedback thead th').count()===4){await p.locator('.dr-spot').screenshot({path:`${D}${tag}-rng-col.png`});if(i>3)break}}
 console.log(await p.locator('.dr-session').innerText());
 await p.getByRole('button',{name:'Báo cáo phiên'}).click();await p.locator('.dr-report h3').waitFor();await p.waitForTimeout(300);await vs('report');console.log(tag,'report',await pos(),await foc());await fs('report-full');
 console.log(await p.locator('.dr-report').innerText());
 await p.getByRole('button',{name:/^Drill lại/}).first().click();await p.locator('.dr-replay-banner').waitFor();await dealt();await p.waitForTimeout(300);await vs('replay');console.log(tag,'replay',await pos(),await foc());
 console.log(await p.evaluate(()=>{const s=getComputedStyle(document.documentElement);return ['--bg','--panel','--cell','--text','--muted','--accent','--bad','--good','--warn'].map(x=>x+s.getPropertyValue(x)).join(' ')}));
 await p.getByRole('button',{name:'Phiên mới'}).click();await p.waitForTimeout(300);await fs('newsession');
 await p.locator('.dr-history').getByRole('button',{name:'Báo cáo'}).first().click();await p.waitForTimeout(400);await vs('hist-report');console.log(tag,'hist',await pos(),await foc());
}
await b.close()})().catch(e=>{console.error(e);process.exit(1)});
