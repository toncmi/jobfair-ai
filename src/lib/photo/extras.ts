import sharp from "sharp";
import {promisify} from "node:util";
import {execFile} from "node:child_process";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {db} from "../db";
import {artifactExpiry,type LoadedJob} from "../job-support";
import {saveStoredFile,deleteStoredFile} from "../storage";
import {randomUUID} from "node:crypto";

export async function photoExtras(job:LoadedJob,portrait:Buffer,card:Buffer){
 async function save(label:string,data:Buffer,video=false){
  if(await db.artifact.findFirst({where:{jobId:job.id,label,deletedAt:null}}))return;
  const storagePath=job.sessionId+"/"+randomUUID()+(video?".mp4":".jpg");
  await saveStoredFile(storagePath,data);
  try{await db.artifact.create({data:{sessionId:job.sessionId,jobId:job.id,label,storagePath,kind:video?"VIDEO":"IMAGE",mimeType:video?"video/mp4":"image/jpeg",sizeBytes:data.length,expiresAt:artifactExpiry(job)}})}
  catch(e){await deleteStoredFile(storagePath);throw e}
 }
 return renderPhotoExtras(portrait,card,save);
}
export async function renderPhotoExtras(portrait:Buffer,card:Buffer,save:(label:string,data:Buffer,video?:boolean)=>Promise<void>){
 const dir=await mkdtemp(join(tmpdir(),"jobfair-story-"));
 try{
 const backdrop=await sharp(portrait).resize(1080,1920).blur(42).modulate({brightness:.42}).png().toBuffer();
 const story=await sharp(backdrop).composite([{input:card,gravity:"center"}]).jpeg({quality:93}).toBuffer();
 await save("story",story);
 await sharp(story).toFile(join(dir,"frame.png"));
 await promisify(execFile)("ffmpeg",["-v","error","-i","frame.png","-i",resolve("public/photo-theme.mp3"),"-vf","scale=2160:3840,zoompan=z='1+0.022*sin(on*PI/224)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=225:s=1080x1920:fps=25,drawbox=y=1640:w=iw:h=3:color=cyan@0.6:t=fill,fade=in:d=0.35,fade=out:st=8.5:d=0.5,format=yuv420p","-t","9","-c:v","libx264","-preset","veryfast","-threads","3","-c:a","aac","-movflags","+faststart","clip.mp4"],{cwd:dir,windowsHide:true,timeout:90000});
 await save("motion",await readFile(join(dir,"clip.mp4")),true);
 }finally{await rm(dir,{recursive:true,force:true})}
}
