"use client";
import {useState,useEffect,useRef} from "react";
import type {Dashboard} from "@/lib/admin/dashboard";
import {adminFetch} from "./client";
import {withBase} from "@/lib/base-path";

export function Operations({data}:{data:Dashboard}){
 const [info,set]=useState<{mean:number|null;paused:boolean;qr:string|null}>();
 const [msg,say]=useState(""),[online,net]=useState(true),[qr,toggle]=useState(false);
 const video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null);
 const rows=data.stations.filter(s=>s.code!=="business");
 async function refresh(){try{set(await adminFetch("/api/admin/operations"));net(navigator.onLine)}catch{say("ตรวจสถานะไม่ได้")}}
 function stop(){stream.current?.getTracks().forEach(t=>t.stop());stream.current=null}
 useEffect(()=>{void refresh();const t=setInterval(refresh,15000);return()=>{clearInterval(t);stop()}},[]);
 async function command(body:object){try{await adminFetch("/api/admin/operations",{body});say("ส่งคำสั่งแล้ว");await refresh()}catch{say("ตรวจสอบสิทธิ์ผู้ควบคุมและการเชื่อมต่อ")}}
 async function device(cam:boolean){stop();try{const s=await navigator.mediaDevices.getUserMedia({video:cam,audio:!cam});stream.current=s;if(cam&&video.current)video.current.srcObject=s;say(cam?"ตรวจภาพกล้องเครื่องนี้":"พูดทดสอบไมค์ 3 วินาที");
 if(!cam){const ctx=new AudioContext(),a=ctx.createAnalyser();ctx.createMediaStreamSource(s).connect(a);const buf=new Uint8Array(a.fftSize);let peak=0;const timer=setInterval(()=>{a.getByteTimeDomainData(buf);peak=Math.max(peak,...buf.map(v=>Math.abs(v-128)))},70);setTimeout(()=>{clearInterval(timer);void ctx.close();if(stream.current===s){say(peak>4?"ตรวจพบเสียง":"เสียงเบาหรือไม่มีสัญญาณ");stop()}},3000)}}catch{say("เปิดอุปกรณ์ไม่ได้ ตรวจสิทธิ์เบราว์เซอร์")}}
 async function excel(){const {Workbook}=await import("exceljs");const book=new Workbook(),sheet=book.addWorksheet("Job Fair");sheet.addRow(["บูธ","ผู้เข้าร่วม","งานสำเร็จ","งานล้มเหลว","เวลาเฉลี่ย (วิ)","ค่าใช้จ่าย USD"]);rows.forEach(s=>sheet.addRow([s.name,s.visitors,s.succeeded,s.failed,s.avgSeconds,s.costUsd]));sheet.columns.forEach(c=>c.width=24);sheet.getRow(1).font={bold:true};const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));a.download="JobFair.xlsx";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
 return <section className="adm-section ops"><h2>ควบคุมหน้างาน</h2>
 <p>เครือข่ายเครื่องนี้ {online?"เชื่อมต่อ":"ออฟไลน์"} · เวลารอก่อนเริ่มงานเฉลี่ย 50 งานล่าสุด {info?.mean??"—"} วินาที · ตัวรับคลิป {info?.qr?"รายงานตัวแล้ว":"ไม่ตอบสนอง"}</p>
 {rows.map(s=><div key={s.code}>{s.name} · งบคงเหลือ {s.budgetLimitUsd===null?"ไม่จำกัด":Math.max(0,s.budgetLimitUsd-s.spentUsd).toFixed(3)+" USD"} <button onClick={()=>confirm("ยุติการใช้งานปัจจุบันและรีเซ็ตทุกจอของ "+s.name+"?")&&command({type:"reset",code:s.code})}>รีเซ็ตหน้าจอ</button></div>)}
 <nav><a href={withBase("/admin/stations")}>เปิด–ปิดบูธและตั้งงบ</a>
 <button onClick={()=>device(true)}>กล้อง</button><button onClick={()=>device(false)}>ไมค์</button><button onClick={stop}>หยุดตรวจ</button>
 <button disabled={!info?.qr} onClick={()=>toggle(!qr)}>ทดสอบ QR</button>
 <button disabled={!info} onClick={()=>command({type:"pause",on:!info?.paused})}>{info?.paused?"เปิดงานที่มีค่าใช้จ่าย":"พักงานที่ใช้งบ"}</button>
 <a href={withBase("/demo")} target="_blank">โหมดสาธิต</a>
 <button onClick={excel}>Excel</button><button onClick={()=>window.print()}>พิมพ์ / PDF</button></nav>
 <p role="status">{msg}</p><video ref={video} muted playsInline autoPlay style={{maxWidth:260,display:stream.current?.getVideoTracks().length?"block":"none"}}/>{qr&&info?.qr&&<img src={info.qr} alt="สแกนทดสอบตัวรับคลิป"/>}</section>
}
