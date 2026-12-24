const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:390,height:844}});p.setDefaultTimeout(5000);
const B=s=>p.getByRole('button',{name:s,exact:true});
await p.goto('http://localhost:4175/');await p.waitForTimeout(900);
console.log('level',await p.getByLabel('Độ khó').evaluate(e=>e.selectedOptions[0].text));
console.log('main summary',await p.locator('.dr-config summary').first().innerText());
await B('Bài drill của tôi').click();await B('Lưu cấu hình hiện tại').click();console.log('builder',await p.locator('.cd .dr-config summary').innerText());
await p.locator('.cd .dr-config select').first().waitFor();
const i=p.getByLabel('Vị trí');
// contrast
console.log(await p.evaluate(()=>['.cd .muted','.cd legend','.cd-form button.primary','.cd-form button.link'].map(s=>{const e=document.querySelector(s);if(!e)return s;const c=getComputedStyle(e);return s+' '+c.color+' '+c.backgroundColor+' op '+c.opacity+' '+c.fontSize})));
await B('Huỷ').click();await B('Tạo tình huống').click();
const s=p.locator('.cd-seat input[type=number]').first();await s.click();await p.keyboard.press('Control+A');await p.keyboard.press('Delete');await p.keyboard.type('12');console.log('typed 12 after clearing ->',await s.inputValue());
await s.fill('1');console.log('1bb',await p.locator('.cd-form .error').allInnerTexts());
await s.fill('30');await p.getByLabel(/^Trước bạn/).selectOption('0');console.log('deep',await p.locator('.cd-form .error').allInnerTexts());
await p.getByLabel(/^Chỉ chia/).fill('zz9');console.log('hands',await p.locator('.cd-form .error').allInnerTexts());
await p.getByLabel(/^Chỉ chia/).fill('');
await p.getByLabel('Số người').selectOption('2');console.log('HU',await p.locator('.cd-form').innerText());
await p.getByLabel(/^Tên bài/).fill('x');await p.keyboard.press('Enter');await p.waitForTimeout(200);console.log('enter submits?',await p.locator('.cd-form').count()==0);
await p.getByLabel(/^Tên bài/).fill('y');await B('Bài drill của tôi').click();await B('Bài drill của tôi').click();await p.waitForTimeout(200);console.log('form kept',await p.getByLabel(/^Tên bài/).inputValue());
await B('Lưu và chơi').click();await p.waitForTimeout(1500);console.log('focus',await p.evaluate(()=>document.activeElement.textContent.slice(0,30)));
await B('Bài drill của tôi').click();await p.waitForTimeout(200);console.log('reopen status',await p.locator('.cd [role=status]').allInnerTexts());
await B('Xoá bài y').click();await B('Xoá hẳn').click();await p.waitForTimeout(200);console.log('after delete',await p.locator('.cd').innerText(),'| banner',await p.locator('.dr-custom').count());
await b.close()})().catch(e=>{console.log(e.message);process.exit(1)})
