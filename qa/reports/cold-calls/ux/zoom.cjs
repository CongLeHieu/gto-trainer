const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();
for(const [w,h,t] of [[1280,800,false],[390,844,true]]){const c=await b.newContext({viewport:{width:w,height:h},hasTouch:t,isMobile:t});const p=await c.newPage();p.setDefaultTimeout(8000);const log=(...a)=>console.log(w,...a);
await p.goto('http://localhost:4177/');await p.waitForSelector('.main-nav');
await p.locator('.main-nav button',{hasText:'Tra cứu'}).click();await p.waitForTimeout(500);await p.locator('button',{hasText:/Preflop 15/}).first().click();await p.waitForTimeout(1200);
await p.locator('#pfs-why > summary').click();
await p.locator('details.pf-node-group > summary').first().click();await p.getByRole('radio',{name:'Open, gặp squeeze',exact:true}).click();
await p.locator('[aria-label="Stack nhanh"] button',{hasText:'60'}).click();await p.waitForTimeout(1300);
log('why closed: gridTop',await p.evaluate(()=>Math.round(document.querySelector('[role=grid]').getBoundingClientRect().top+scrollY)),'names',await p.locator('.pf-summary').innerText(),'notes',await p.locator('.pf-notice').allInnerTexts());
// change seats: does an opener change silently move others
const s=async()=>p.evaluate(()=>[...document.querySelectorAll('select')].map(e=>e.getAttribute('aria-label')+'='+e.selectedOptions[0].text).join(', '));
await p.getByRole('radio',{name:'Gặp open và call',exact:true}).click();await p.waitForTimeout(500);log(await s());
await p.getByLabel('Vị trí hero',{exact:true}).selectOption({label:'BB'});await p.waitForTimeout(500);log('hero BB',await s());
await p.getByLabel('Người open',{exact:true}).selectOption({label:'UTG'});await p.waitForTimeout(500);log('open UTG',await s());
await p.getByLabel('Vị trí hero',{exact:true}).selectOption({label:'LJ'});await p.waitForTimeout(500);log('hero LJ',await s());
await p.getByLabel('Vị trí hero',{exact:true}).selectOption({label:'BB'});await p.waitForTimeout(500);log('hero BB again',await s());
await p.locator('.pf-nodes').scrollIntoViewIfNeeded();await p.locator('.pf-nodes').evaluate(e=>window.scrollTo(0,e.getBoundingClientRect().top+scrollY-10));await p.screenshot({path:`${__dirname}/zoom-${w}.png`});
await c.close()}await b.close()})().catch(e=>{console.log('FAIL',e.message.slice(0,500));process.exit(1)});
