const {Resvg}=require('@resvg/resvg-js'),{spawn,execFileSync}=require('child_process'),{once}=require('events');
const wav=__dirname+'/Thai-Demo.wav',font=require.resolve('@expo-google-fonts/bai-jamjuree/700Bold/BaiJamjuree_700Bold.ttf');
const pcm=execFileSync('ffmpeg',['-loglevel','error','-i',wav,'-ar','16000','-ac','1','-f','s16le','-']);
const out=spawn('ffmpeg',['-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s','720x1280','-r','25','-i','-','-i',wav,'-vf','format=yuv420p','-c:v','libx264','-preset','veryfast','-crf','16','-c:a','aac','-movflags','+faststart','public/jobfair-local-presenter.mp4'],{stdio:['pipe','inherit','inherit']});
function power(f){let s=0;for(let i=f*1280;i<(f+1)*1280&&i+1<pcm.length&&i>=0;i+=2)s+=pcm.readInt16LE(i)**2;return Math.min(1,Math.sqrt(s/640)/3900)}
const label=(t,y,size,color='white')=>`<text x="360" y="${y}" font-size="${size}" fill="${color}" font-family="Bai Jamjuree" font-weight="700" text-anchor="middle">${t}</text>`;
(async()=>{for(let f=0;f<Math.ceil(pcm.length/1280);f++){
let t=f/25,amp=power(f),m=amp*44,blink=Math.min(...[1.6,4.1,6.7,8.4].map(b=>Math.abs(t-b))),eye=Math.min(20,2+blink*170);
let k=t<1.94?0:t<3.85?1:t<6.02?2:3;
let [a,b]=[['อยากรู้ว่าอาชีพไหน','เหมาะกับคุณ?'],['ลองถ่ายภาพ','ในบทบาทที่ฝัน'],['ฝึกตอบคำถาม','สัมภาษณ์งาน'],['แล้วมาสร้างวิดีโอ','แนะนำตัวกันครับ']][k];
let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280">
<defs><radialGradient id="sky"><stop stop-color="#136aaa"/><stop offset="1" stop-color="#061532"/></radialGradient><linearGradient id="coat" x2="0" y2="1"><stop stop-color="#3460aa"/><stop offset="1" stop-color="#11265b"/></linearGradient></defs>
<rect width="720" height="1280" fill="url(#sky)"/>
<g fill="none" stroke="#51edff" stroke-width="2"><circle cx="360" cy="542" r="308" opacity=".3"/><circle cx="360" cy="542" r="322" stroke-dasharray="140 24 4 24" stroke-dashoffset="${-t*46}"/><circle cx="360" cy="542" r="340" opacity=".4" stroke-dasharray="2 14" stroke-dashoffset="${t*8}"/></g>
${label('Job Fair 2027',106,66,'#64f4ff')}${label('สำนักงานจัดหางานจังหวัดเชียงใหม่',160,30)}
<path fill="url(#coat)" d="M80 878Q90 720 273 702H447Q630 720 640 878Z"/>
<path fill="#eaf9ff" d="M263 714L360 871L457 714L409 680H311Z"/>
<path fill="#16ccdf" d="M330 766L360 728L390 766L373 784L400 876H320L347 784Z"/>
<path fill="#d98864" d="M302 608H418V702L360 749L302 702Z"/>
<g transform="translate(0 ${6*Math.sin(t*4)+amp*3}) rotate(${2*Math.sin(t*2)} 360 510)">
<ellipse cx="360" cy="432" rx="189" ry="174" fill="#0b1025"/>
<g fill="#ed976f"><ellipse cx="189" cy="527" rx="37" ry="48"/><ellipse cx="531" cy="527" rx="37" ry="48"/></g>
<path fill="#ffc090" d="M197 459Q192 313 360 310Q523 310 523 459V541Q520 648 410 681Q360 700 310 681Q200 648 197 541Z"/>
<path fill="#101934" d="M195 519Q118 321 275 279Q333 216 445 250L498 234L482 270Q596 307 522 509L504 419Q457 407 425 347Q350 414 211 419Z"/>
<path fill="#26365d" d="M212 378Q247 265 411 276Q292 296 212 378"/>
<g stroke="#392239" stroke-width="12" stroke-linecap="round" fill="none"><path d="M252 460Q280 444 310 457M410 457Q440 444 468 460"/></g>
${[283,437].map(x=>`<ellipse cx="${x}" cy="501" rx="15" ry="${eye}" fill="#1b1930"/><circle cx="${x+4}" cy="493" r="${eye>12?4:0}" fill="white"/><ellipse cx="${x}" cy="507" rx="66" ry="51" stroke="#273456" stroke-width="8" fill="none"/>`).join('')}
<path d="M349 503Q360 496 371 503" stroke="#273456" stroke-width="7" fill="none"/>
<path d="M350 551Q360 559 371 551" fill="none" stroke="#d57956" stroke-width="6" stroke-linecap="round"/>
<path d="M309 583Q360 602 411 583Q360 ${630+m*2} 309 583" fill="#621f31" stroke="#621f31" stroke-width="4" stroke-linejoin="round"/>
<path d="M318 588Q360 602 402 588Q360 621 318 588" fill="white"/>
</g>
<rect x="30" y="866" width="660" height="350" rx="38" fill="#081a39" stroke="#297ca0" stroke-width="2"/>
${Array.from({length:31},(_,j)=>{let h=5+power(f-Math.abs(j-15))*42;return `<rect x="${177+j*12}" y="${922-h/2}" width="6" height="${h}" rx="3" fill="#45eafa"/>`}).join('')}
${label(a,1020,54)}${label(b,1104,61,'#5eeeff')}${label('พิธีกรการ์ตูน  •  เสียงสังเคราะห์',1180,25,'#b3cadf')}
</svg>`;
const pixels=new Resvg(svg,{font:{fontFiles:[font],loadSystemFonts:false}}).render().pixels;
if(!out.stdin.write(pixels))await once(out.stdin,'drain')
}out.stdin.end()})()
