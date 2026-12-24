const {chromium}=require(process.env.LOCALAPPDATA+'/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core');

const fs=require('fs'),path=require('path'),booth=process.argv[2],dir='claudedocs/film/', file=dir+booth;
(async()=>{
if (fs.existsSync(file+"-generate.job") || fs.existsSync(file+"-finish.job")) throw Error("This booth has already submitted a paid request");
const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture='+path.resolve(dir+'camera.y4m')]});
const context=await browser.newContext({viewport:{width:1600,height:900},recordVideo:{dir,size:{width:1600,height:900}}});
let start=Date.now(),p=await context.newPage(),v=p.video(),marks={};
const wait=n=>p.waitForTimeout(n),btn=name=>p.getByRole('button',{name,exact:typeof name==='string'}),click=name=>btn(name).click(),mark=async(name,ms=0)=>{await wait(ms);marks[name]=(Date.now()-start)/1000;console.log(name,marks[name]);fs.writeFileSync(file+'.json',JSON.stringify(marks))};
p.setDefaultTimeout(35000);
p.on('response',async r=>{let url=new URL(r.url()).pathname;if(!url.startsWith('/api/'))return;
if(r.status()>=400) console.log('error',url.split('/')[2],r.status(),(await r.json().catch(()=>({}))).error?.code);
if(/\/(generate|finish|start)$/.test(url)&&r.ok()){
let data=await r.json().catch(()=>({}));if(data.jobId)fs.writeFileSync(file+'-'+url.split('/').pop()+'.job',data.jobId);
}
if(url.startsWith('/api/jobs/')){const j=await r.json().catch(()=>({}));if(j.status==='FAILED') console.log(j.errorCode);}
});
await p.addInitScript(()=>{
document.addEventListener('click',e=>{if(!e.target.closest('button,a'))return;let d=document.createElement('div'); d.style.cssText='position:fixed;z-index:2147483647;width:64px;height:64px;pointer-events:none;border-radius:50%;border:4px solid #7fffff;background:#1ee8ff55;box-shadow:0 0 18px cyan;left:'+(e.clientX-32)+'px;top:'+(e.clientY-32)+'px';document.body.append(d);d.animate([{transform:'scale(.2)'},{transform:'scale(1.5)',opacity:0}],{duration:520}).finished.then(()=>d.remove())},true);
});
if(booth==='interview')await p.addInitScript(()=>navigator.mediaDevices.getUserMedia=async()=>{throw Error('typed mode')});
try{
await p.goto('http://127.0.0.1:3900/'+(booth==='home'?'':'kiosk/'+booth));
await p.addStyleTag({content:'nextjs-portal,.ticket__qr img,.consent-who__qr img,.qr-layout img[src^="data:image/svg"]{visibility:hidden!important}.ticket__qr,.qr-layout figure{background:radial-gradient(circle,#167791,#0b193b)}'});
await p.evaluate(()=>document.fonts.ready);
if(booth==='home'){await mark('home',850);await wait(3000);for(const a of ['photo','interview','human']){await p.locator('a[href$="/kiosk/'+a+'"]').first().hover();await wait(1350)}await wait(1500)}
else{
let title={photo:'เริ่มถ่ายรูป',interview:'เริ่มซ้อมสัมภาษณ์',human:'เริ่มสร้างวิดีโอ'}[booth];
await btn(title).waitFor();await mark('welcome',650);await wait(3600);await click(title);await btn('ยินยอมและเริ่ม').waitFor();await wait(800);await click('ยินยอมและเริ่ม');
if(booth==='human'){
await p.locator('.presenter').first().waitFor();await mark('presenter',450);await wait(3000);await p.locator('.presenter').nth(1).click();await mark('topic',350);await wait(2900);await p.locator('.human-choice').nth(2).click();await mark('method',350);await wait(2600);await click(/ใช้บทตัวอย่าง/);await mark('review',400);console.log(await p.locator('.teleprompter__script').innerText());await wait(5200);await click('สร้างวิดีโอ');await mark('send');await btn('จบการใช้งาน').waitFor({timeout:90000});await mark('claim',500);await wait(2300);await click('จบการใช้งาน');
}
if(booth==='photo'){
let card=p.locator('.career-card:has(img[src*=doctor])');await card.waitFor();await mark('careers',400);await wait(3600);await card.click();await p.waitForFunction(()=>document.querySelector('video')?.videoWidth>0);await mark('camera',400);await wait(1800);await click('ถ่ายรูป');await btn('ใช้รูปนี้').waitFor();await mark('check',400);await p.screenshot({path:file+'-cam.png'});await wait(2100);await click('ใช้รูปนี้');await mark('send');await btn('รับทางมือถือ').waitFor({timeout:180000});await mark('result',800);await p.screenshot({path:file+'-result.png'});await wait(6100);await click('รับทางมือถือ');await p.locator('.qr-layout').waitFor();await mark('qr',500);await wait(1500);await click('จบการใช้งาน')
}
if(booth==='interview'){
await p.route('**/api/interview/speech',r=>r.fulfill({status:503,json:{}}));
for(let name of ['position','level','mode']){let key=p.locator('.keypad__key').first();await key.waitFor();await mark(name,450);await wait(2400);await key.click()}
await btn('เริ่มแบบพิมพ์คำตอบ').waitFor();await mark('prepare',350);await wait(1100);await click('เริ่มแบบพิมพ์คำตอบ');
const qs=JSON.parse(fs.readFileSync('claudedocs/staging/booths.local.json')).questions['sales/new-graduate'];
const answers=['ถามว่าจะเอาไปใช้งานอะไร มีงบเท่าไร แล้วลองเทียบสองแบบที่ตรงใจ','อ่านคู่มือจากผู้ผลิต ลองใช้จริง แล้วถามรุ่นพี่ก่อนแนะนำลูกค้า','รับฟังและจดคำถาม ขอเวลาตรวจสอบกับหัวหน้า แล้วกลับมาตอบลูกค้า','ตอนสอนเพื่อนทำบัญชี ลองวาดตารางรายรับรายจ่ายให้ดู เพื่อนเลยทำเองได้','ขอให้รุ่นพี่ช่วยดูว่าถามตรงใจลูกค้าไหม แล้วลองปรับคำพูดในการขายครั้งต่อไป'];
for(let i=0;i<3;i++){
await btn('พิมพ์คำตอบ').waitFor({timeout:35000});await mark('q'+i,400);await wait(3150);await click('พิมพ์คำตอบ');
const q=await p.locator('.typing__title').innerText();const answer=q.startsWith("เล่าถึง")?"ลูกค้าอยากได้รองเท้าเดินทาง เลยให้ลองสองคู่ ลูกค้าเลือกคู่ที่เบาและเดินสบาย":answers[qs.indexOf(q.trim())];if(!answer)throw Error(q);
await mark('typing'+i,350);
for(let a of answer){
if('โ็๊ญ์ูซ'.includes(a))await click('ยกแป้น');
await click(a===' '?'เว้นวรรค':a)
}
await wait(650);await click('ใช้ข้อความนี้');await mark('review'+i,350);await wait(2750);await click(/ใช้คำตอบนี้/);
}
await mark('send');await p.locator('.score-total').waitFor({timeout:130000});await mark('result',500);console.log(await p.locator('.score-total').innerText());await wait(8000);await click('รับทางมือถือ');await p.locator('.qr-layout').waitFor();await mark('qr',500);await wait(800);await click('จบการใช้งาน')
}
}
await mark('end',900)
}catch(e){console.log(e.message.slice(0,220));await mark('fail');console.log((await p.locator('body').innerText()).slice(-370));await p.screenshot({path:file+'-fail.png'});process.exitCode=1}
finally{await context.close();await v.saveAs(file+'.webm');await v.delete();await browser.close()}
})();


