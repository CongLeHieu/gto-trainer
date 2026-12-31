const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
await p.goto('https://gto-trainer-hazel.vercel.app/'); await p.waitForSelector('.main-nav');
await p.locator('.main-nav button', { hasText: 'Luyện tập' }).click(); await p.locator('.section-nav button').nth(1).click();
for (let i=0;i<6;i++){ await p.getByRole('button', { name: /Bắt đầu drill|Chia lại/ }).first().click(); await p.waitForTimeout(2500); if (await p.locator('main button', {hasText:/^Call/}).count()) break; }
const r = await p.evaluate(() => { const L=(c)=>{const m=c.match(/[\d.]+/g).map(Number).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*m[0]+.7152*m[1]+.0722*m[2]};const cr=(a,b)=>{const x=L(a),y=L(b);return ((Math.max(x,y)+.05)/(Math.min(x,y)+.05)).toFixed(2)};
 return [...document.querySelectorAll('main button')].filter(b=>/^(Fold|Call|Raise|3-bet|All-in|Shove)/.test(b.innerText)).map(b=>{const s=getComputedStyle(b);return b.innerText+' fg '+s.color+' bg '+s.backgroundColor+' fs '+s.fontSize+'/'+s.fontWeight+' CR '+cr(s.color,s.backgroundColor)}); });
console.log(r.join('\n'));
// grid label contrast
await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click(); await p.locator('.section-nav button').nth(0).click(); await p.waitForTimeout(3000);
console.log(await p.evaluate(()=>{const c=document.querySelector('.cell');if(!c)return 'nocell';const s=getComputedStyle(c);const sp=c.querySelector('span,b')||c;const ss=getComputedStyle(sp);return c.outerHTML.slice(0,300)+' | cell fs '+s.fontSize+' label bg '+ss.backgroundColor+' fg '+ss.color;}));
await b.close(); })();
