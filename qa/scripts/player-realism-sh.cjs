const { chromium } = require('playwright');
(async()=>{const O='/home/user/gto-trainer/qa/reports/realism-1/player/';const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:800}});
await p.goto('http://localhost:4174/');await p.getByRole('button',{name:'Đấu bot',exact:true}).click();await p.getByLabel('Bàn đấu').selectOption('sb25');await p.getByRole('button',{name:'Chia bài'}).click();
const act=p.locator('.pb-do .pfd-act:enabled'),next=p.locator('.pb-do button.primary:enabled');let a=0,t=0,off=0,n=0;
for(let h=0;h<60&&!(a&&t);h++){for(;;){await act.first().or(next).waitFor({timeout:60000});if(await next.isVisible())break;
const L=await act.allInnerTexts();const m=await p.locator('main').innerText();n++;const bx=await act.last().boundingBox();if(bx.y+bx.height>800)off++;
if(!a&&/Bạn Bet[^\n]*Bot Raise/.test(m)&&L.length==2){a=1;await p.screenshot({path:O+'bot-no-reraise.png',fullPage:true});console.log('noreraise',h+1,m.split('\n').filter(Boolean).slice(8,40).join('|'))}
const i=L.findIndex(l=>/^Bet/.test(l));const c=L.findIndex(l=>/^(Call|Check)/.test(l));const r=L.findIndex(l=>/^Raise/.test(l));await act.nth(i>=0?i:c>=0?c:r).click();await p.waitForTimeout(150)}
const o=await p.locator('.pb-outcome').textContent();const g=o.match(/Bạn: (.*?)\. Bot: (.*?)\./);if(!t&&g&&g[1]===g[2]&&/^Bạn thắng|^Bot thắng/.test(o)){t=1;await p.screenshot({path:O+'bot-tie-names.png',fullPage:true});console.log('tie',o)}
await next.first().click();await p.waitForTimeout(150)}console.log('buttons below 800px:',off,'/',n);await b.close()})().catch(e=>{console.log(e.message.slice(0,400));process.exit(1)});
