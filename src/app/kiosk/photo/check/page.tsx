"use client";

import { useEffect, useRef, useState } from "react";
import { openCamera } from "@/components/kiosk/camera";
import { withBase } from "@/lib/base-path";

export default function CameraCheck() {
  const video = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("ภาพสดเฉพาะเครื่องนี้ • ไม่บันทึกภาพหรือเสียง");
  useEffect(() => {
    if (!active) return;
    let closed = false;
    let stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach(t => t.stop());
    setStatus("กำลังเปิดกล้อง");
    openCamera().then(async s => {
      stream = s;
      const el = video.current;
      if (closed || !el) return stop();
      el.srcObject = s;
      await el.play();
      if (!closed) setStatus(s.getVideoTracks()[0]!.label + " • " + el.videoWidth + " × " + el.videoHeight);
    }).catch(() => {
      if (!closed) {
        setActive(false);
        setStatus("เปิดกล้องไม่ได้ โปรดตรวจสิทธิ์กล้องและปิดโปรแกรมที่ใช้กล้องอยู่");
      }
    });
    return () => { closed = true; stop(); };
  }, [active]);
  return <main style={{minHeight:"100dvh",background:"#090e30",color:"white",textAlign:"center",padding:"4vh 3vw"}}>
    <p style={{color:"#60eafa"}}>JOB FAIR 2027　/　PHOTO BOOTH</p>
    <h1>ตรวจภาพจากกล้อง</h1>
    <video ref={video} playsInline muted style={{display:"block",margin:"2vh auto",width:"min(90vw,74vh)",aspectRatio:"4/3",background:"#040721",border:"1px solid #22d3ee",borderRadius:20}} />
    <p role="status">{status}</p>
    <button className="press" onClick={()=>{setStatus("ปิดกล้องแล้ว");setActive(!active)}}>{active?"ปิดกล้อง":"เปิดกล้อง"}</button>
    <a style={{display:"block",marginTop:16,color:"#60eafa"}} href={withBase("/kiosk/photo?camera=logitech")}>เข้า Photo Booth ด้วย Logitech →</a>
  </main>;
}
