const fs=require('fs'),{chromium}=require(process.env.LOCALAPPDATA+'/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core');
const data=(p,t='image/jpeg')=>'data:'+t+';base64,'+fs.readFileSync(p).toString('base64');
const font=data('../../node_modules/@expo-google-fonts/bai-jamjuree/700Bold/BaiJamjuree_700Bold.ttf','font/ttf');
const hero=data('../../public/jobfair-career-experience.webp','image/webp');
const levels=['CH I A N G   M A I','ภาพอาชีพในฝัน','ซ้อมสัมภาษณ์งาน','พิธีกรดิจิทัล'];
const clips=[
[4,'open'],[4,'home',4,4,0,'เลือกบูธที่อยากลอง แล้วแตะเริ่มใช้งาน'],
[2,'photo',3.5,2,1,'อยากเห็นตัวเองในอาชีพไหน?'],
[3,'photo',13.6,3,1,'เลือกอาชีพที่สนใจ เช่น แพทย์'],
[4,'photo',17.6,4.7,1,'มองกล้อง แล้วรอนับถอยหลัง'],
[1,'photo',26.9,1,1,'AI กำลังสร้างภาพจากรูปตัวอย่าง'],
[6,'pair'],
[2,'interview',2.4,2,2,'ลองตอบคำถามก่อนสัมภาษณ์จริง'],
[4,'interview',7.6,8.4,2,'เลือกตำแหน่ง ประสบการณ์ และจำนวนคำถาม'],
[4,'interview',18.45,3.4,2,'อ่านโจทย์ แล้วนึกถึงเหตุการณ์ที่เคยเจอ'],
[3,'interview',22.5,6.6,2,'พิมพ์คำตอบด้วยแป้นภาษาไทย'],
[5,'interview',74.2,5,2,'ดูจุดแข็งและคำแนะนำสำหรับการซ้อมครั้งต่อไป'],
[2,'human',3,2,3,'มีเรื่องอะไรที่อยากเล่า?'],
[3,'human',10.8,3,3,'เลือกพิธีกรที่จะพูดแทนคุณ'],
[2,'human',14.35,2.8,3,'เลือกหัวข้อ เช่น ประชาสัมพันธ์งาน'],
[2,'human',17.65,2.6,3,'ใช้บทตัวอย่าง ให้ AI ช่วย หรือเขียนเอง'],
[5,'human',20.95,4.8,3,'อ่านทวนและปรับบทก่อนสร้างวิดีโอ'],
[4,'close']
];
fs.writeFileSync('cuts.json',JSON.stringify(clips));
(async()=>{let b=await chromium.launch({channel:'chrome'}),p=await b.newPage({viewport:{width:1920,height:1080}});
for(let i=0;i<clips.length;i++){
let [d,s,a,l,n,t]=clips[i],color=['#57f1ff','#41edff','#b5afff','#5cf7cd'][n]||'#42eeff';
let body=`<style>
@font-face{font-family:JF;src:url(${font})}*{box-sizing:border-box}body{margin:0;color:#f6fbff;background:radial-gradient(ellipse at 8% 36%,#103974 0%,transparent 54%),radial-gradient(ellipse at 87% 74%,#182f68,transparent 50%),#050c23;font:700 34px JF;width:1920px;height:1080px;overflow:hidden;--a:${color}}
body:before{content:'';position:absolute;inset:0;background:radial-gradient(#8bdeff33 1.4px,transparent 2px) 0 0/32px 32px;mask-image:linear-gradient(130deg,black,transparent,black)}
b{color:var(--a)}header,footer{position:absolute;left:160px;right:160px;display:flex;align-items:center;justify-content:space-between}
header{top:14px;font-size:32px;letter-spacing:2px}header span{font-size:27px;letter-spacing:1px}footer{bottom:15px;font-size:43px}small{font:700 21px JF;letter-spacing:4px;color:#a2c2e2}
main{position:absolute;top:70px;left:156px;width:1608px;height:908px;border:2px solid #5999c0;box-shadow:0 0 45px #009ffd36}
main:before,main:after{content:'';position:absolute;width:54px;height:54px;border:6px solid var(--a)}main:before{left:-6px;top:-6px;border-right:0;border-bottom:0}main:after{right:-6px;bottom:-6px;border-left:0;border-top:0}
aside{position:absolute;top:460px;left:28px;color:var(--a);font-size:70px} aside div{font:700 16px JF;letter-spacing:4px}
section{position:absolute;left:0;width:100%;text-align:center}
.banner{height:674px;top:0;background:linear-gradient(transparent 58%,#050c23),url(${hero}) center 42%/cover}
h1{font:700 105px/1.22 JF;margin:15px 0}h2{font:700 52px/1.5 JF;margin:12px 0}article{position:absolute;top:126px;width:510px;height:800px;border:2px solid #6bcefa;border-radius:28px;background-size:cover;background-position:center;box-shadow:0 0 64px #05c8ed33}
article span{position:absolute;bottom:-80px;width:100%;text-align:center;font-size:38px}
</style>`;
if(s==='open'||s==='close')body+=`<section class="banner"></section><section style="top:580px"><div style="letter-spacing:7px;font-size:38px"><b>JOB FAIR 2570</b>　 /　 CHIANG MAI</div><h1>${s==='open'?'ลองเป็น<b>คุณในอนาคต</b>':'เริ่มที่<b>บูธที่คุณสนใจ</b>'}</h1><h2>${s==='open'?'ถ่ายภาพอาชีพ　 •　 ซ้อมสัมภาษณ์　 •　 เขียนบทพิธีกร':'ได้งานตรงคน　 <b>ได้คนตรงงาน</b>'}</h2><div style="font-size:32px;color:#bcdaef;margin-top:40px">สำนักงานจัดหางานจังหวัดเชียงใหม่</div></section>`;
else if(s==='pair')body+=`<header>JOB FAIR 2570 <b>01　 /　 ภาพอาชีพในฝัน</b></header><section style="top:350px;text-align:left;left:145px"><small>CAREER PORTRAIT</small><h1 style="font-size:88px">ถ้าได้เป็น<br><b>แพทย์</b></h1><div style="font-size:32px;color:#b8d9f2">ภาพจำลองอาชีพจาก AI</div></section><article style="left:656px;background-image:url(${data('../../public/avatars/presenter-a.jpg')})"><span>ภาพตัวอย่าง</span></article><article style="left:1256px;background-image:url(${data('portrait.png','image/png')})"><span><b>ผลงานที่ AI สร้าง</b></span></article><div style="position:absolute;left:1176px;top:465px;font-size:80px;color:var(--a)">→</div>`;
else body+=`<header><div>JOB FAIR <b>2570</b></div><span>${n?levels[n]:'สำนักงานจัดหางานจังหวัดเชียงใหม่'}</span></header><main></main><aside>${n?'<div>BOOTH</div>0'+n:'AI'}</aside><footer><div><b>›</b>　${t}</div><small>CHIANG MAI</small></footer>`;
await p.setContent(body);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:'bg'+i+'.png'});
}
await b.close()})()
