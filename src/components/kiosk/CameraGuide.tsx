"use client";
import {useEffect,useState,type RefObject} from "react";
import {withBase} from "@/lib/base-path";
export function CameraGuide({video}:{video:RefObject<HTMLVideoElement|null>}){
 const [hint,show]=useState("จัดใบหน้าให้อยู่ในกรอบ");
 useEffect(()=>{
 let stop=false,timer:ReturnType<typeof setInterval>|undefined,close=()=>{};
 const canvas=document.createElement("canvas");canvas.width=32;canvas.height=24;
 const ctx=canvas.getContext("2d",{willReadFrequently:true});
 void (async()=>{
 const {FaceDetector,FilesetResolver}=await import("@mediapipe/tasks-vision");
 const detector=await FaceDetector.createFromOptions(await FilesetResolver.forVisionTasks(withBase("/vision")),{baseOptions:{modelAssetPath:withBase("/vision/face.tflite")},runningMode:"VIDEO",minDetectionConfidence:.55});
 close=()=>detector.close();if(stop)return close();
 timer=setInterval(()=>{
 const v=video.current;if(!v||v.readyState<2||!ctx)return;
 ctx.drawImage(v,0,0,32,24);const pixels=ctx.getImageData(0,0,32,24).data;
 let sum=0;for(let i=0;i<pixels.length;i+=4)sum+=pixels[i+1]!;
 const faces=detector.detectForVideo(v,performance.now()).detections;
 const box=faces[0]?.boundingBox;
 show(faces.length>1?"ถ่ายทีละคน":sum/768<48?"เพิ่มแสงด้านหน้า":sum/768>230?"ลดแสงจ้า":!box?"มองกล้องตรง ๆ":Math.abs((box.originX+box.width/2)/v.videoWidth-.5)>.1||Math.abs((box.originY+box.height/2)/v.videoHeight-.45)>.16?"ขยับเข้ากลางกรอบ":box.height/v.videoHeight<.27?"ขยับเข้ามาใกล้":box.height/v.videoHeight>.72?"ถอยออกเล็กน้อย":"พร้อมถ่าย");
 },350);
 })().catch(()=>show("มองกล้องและจัดใบหน้ากลางกรอบ"));
 return()=>{stop=true;clearInterval(timer);close()};
 },[video]);
 return <div style={{position:"absolute",inset:0,pointerEvents:"none",display:"grid",placeItems:"center"}}><div style={{width:"72%",height:"70%",borderRadius:"50%",border:"3px dashed "+(hint==="พร้อมถ่าย"?"#51ffac":"#66eeff")}}/><span style={{position:"absolute",bottom:"3%",background:"#061633df",padding:"6px 18px",borderRadius:20,color:"white"}}>{hint}</span></div>
}
