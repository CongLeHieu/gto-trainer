const { chromium } = require('playwright');
const URL='http://localhost:4177/', OUT=__dirname+'/';
(async()=>{const b=await chromium.launch();
for(const [w,h,t] of [[1280,800,false],[390,844,true]]){
 const c=await b.newContext({viewport:{width:w,height:h},hasTouch:t,isMobile:t});const p=await c.newPage();p.setDefaultTimeout(8000);
 const log=(...a)=>console.log(w,...a);
 p.on('console',m=>m.type()==='error'&&log('CONSOLE',m.text().slice(0,200)));p.on('pageerror',e=>log('ERR',e.message));
 const audit=()=>p.evaluate((touch)=>{const vis=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1&&e.checkVisibility()};
  const g=document.querySelector('.hand-grid,[role=grid]');
  return {sw:document.documentElement.scrollWidth,H:document.documentElement.scrollHeight,title:[...document.querySelectorAll('h3')].filter(vis).map(e=>e.innerText).slice(0,3),gridTop:g&&Math.round(g.getBoundingClientRect().top+scrollY),selects:[...document.querySelectorAll('select')].filter(vis).map(s=>(s.getAttribute('aria-label')||'')+'='+s.selectedOptions[0]?.text+'/'+s.options.length),notes:[...document.querySelectorAll('.pf-notice,.st-rare,.pf-narrow,.pf-summary,.pf-model-note,.pf-hero-note')].filter(vis).map(e=>e.className+': '+e.innerText),
  small:[...new Set([...document.querySelectorAll('button,select,summary,input')].filter(vis).map(e=>{const l=e.closest('label');const r=(l||e).getBoundingClientRect();return [(e.innerText||e.getAttribute('aria-label')||l?.innerText||e.type).slice(0,30).replace(/\n/g,' '),Math.round(r.width),Math.round(r.height)]}).filter(x=>x[2]<(touch?40:24)).map(x=>x.join(' ')))].slice(0,12)}},t);
 await p.goto(URL);await p.waitForSelector('.main-nav');
 await p.locator('.main-nav button',{hasText:'Tra cứu'}).click();await p.waitForTimeout(800);
 const tab=p.locator('button,[role=tab],label',{hasText:/Preflop 15/}).first();await tab.click();await p.waitForTimeout(2500);
 log('RFI',JSON.stringify(await audit()));await p.screenshot({path:OUT+`study-rfi-${w}.png`});await p.screenshot({path:OUT+`study-rfi-${w}-full.png`,fullPage:true});
 const s=p.locator('details.pf-node-group > summary').first();log('summary marker',await s.innerText());await s.click();
 await p.screenshot({path:OUT+`study-open-group-${w}.png`,fullPage:true});
 // keyboard focus after choosing
 await p.getByRole('radio',{name:'Gặp open và call'}).focus();await p.keyboard.press('Space');await p.waitForTimeout(1500);
 log('FOCUS after Space',await p.evaluate(()=>document.activeElement.tagName+' '+document.activeElement.className));
 for(const k of ['Gặp open và call','Gặp open và 3-bet','Gặp open và 3-bet shove','Open, gặp squeeze','Open, gặp squeeze shove','Call open, gặp squeeze','Call open, gặp squeeze shove','Squeeze, người open shove','Squeeze, người call shove','Gặp open raise']){
  const r=p.getByRole('radio',{name:k,exact:true});await r.click();await p.waitForTimeout(1300);
  log(k,JSON.stringify(await audit()));const f=k.replace(/[^\w]+/g,'_')+'-'+w;await p.screenshot({path:OUT+`node-${f}.png`,fullPage:true});
  if(k==='Gặp open và 3-bet'||k==='Open, gặp squeeze'){const b15=p.locator('[aria-label="Stack nhanh"] button').first();await b15.click();await p.waitForTimeout(1200);log(k,'15bb',JSON.stringify((await audit()).notes));await p.screenshot({path:OUT+`node-${f}-15.png`});await p.locator('[aria-label="Stack nhanh"] button',{hasText:'40'}).click();await p.waitForTimeout(1200);}
 }
 await p.locator('.main-nav button',{hasText:'Luyện tập'}).click();await p.waitForTimeout(500);await p.locator('.section-nav button').nth(1).click();await p.waitForTimeout(1200);
 await p.screenshot({path:OUT+`drill-${w}.png`,fullPage:true});
 const cfg=p.locator('details.dr-config > summary');if(await p.locator('details.dr-config').getAttribute('open')===null)await cfg.click();await p.waitForTimeout(400);
 const lv=p.getByLabel(/Độ khó/).first();log('levels',JSON.stringify(await lv.locator('option').allTextContents().catch(()=>0)));
 await p.screenshot({path:OUT+`drill-config-${w}.png`,fullPage:true});log('CFG',JSON.stringify(await audit()));
 await c.close();}
await b.close()})().catch(e=>{console.log('FAIL',e.message.slice(0,600));process.exit(1)});
