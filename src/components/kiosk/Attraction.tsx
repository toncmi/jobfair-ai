"use client";
import {useEffect,useRef,useState} from "react";
import {withBase} from "@/lib/base-path";

export function Attraction(){
 const [idle,setIdle]=useState(false),[scene,setScene]=useState(0),[sound,setSound]=useState(true);
 const audio=useRef<HTMLAudioElement>(null);
 useEffect(()=>{
  setSound(localStorage.getItem("welcome-sound")!=="off");
  let timer:ReturnType<typeof setTimeout>;
  function reset(){clearTimeout(timer);timer=setTimeout(()=>{setScene(0);setIdle(true)},30000)}
  reset();
  const events=["pointerdown","keydown","pointermove","wheel"];
  events.forEach(e=>window.addEventListener(e,reset));
  return ()=>{clearTimeout(timer);events.forEach(e=>window.removeEventListener(e,reset))};
 },[]);
 useEffect(()=>{if(idle){const t=setInterval(()=>setScene(s=>(s+1)%4),6000);return()=>clearInterval(t)}},[idle]);
 function speak(){const a=audio.current;if(a){a.currentTime=0;void a.play().catch(()=>{})}}
 return <><audio ref={audio} src={withBase("/welcome.mp3")} preload="auto"/>
 <button className="welcome-sound" onClick={()=>{localStorage.setItem("welcome-sound",sound?"off":"on");if(sound)audio.current?.pause();else speak();setSound(!sound)}}>{sound?"ปิดเสียงต้อนรับ":"เปิดเสียงต้อนรับ"}</button>
 {idle&&<button autoFocus className="attract" onClick={()=>{setIdle(false);if(sound)speak()}}>
 <span key={scene} className="attract-art">
 {scene===0?<img src={withBase("/jobfair-career-experience.webp")} alt=""/>:scene===1?<><img src={withBase("/avatars/presenter-a.jpg")} alt=""/><img src={withBase("/sample-doctor.png")} alt=""/></>:<video autoPlay loop muted playsInline src={withBase(scene===2?"/jobfair-booths-demo.mp4#t=5":"/jobfair-local-presenter.mp4")}/>}
 </span><strong>JOB FAIR 2027　/　CHIANG MAI</strong>
 <b>{["คุณเคยเห็นตัวเองในอนาคตหรือยัง?","ลองเป็นคุณในอาชีพที่ฝัน","ฝึกตอบคำถามก่อนสัมภาษณ์จริง","ให้พิธีกรการ์ตูนเล่าเรื่องของคุณ"][scene]}</b>
 <span>แตะเพื่อเริ่มต้นประสบการณ์ของคุณ　↗</span></button>}</>
}
