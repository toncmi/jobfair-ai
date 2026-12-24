import {handle,json,parseBody} from "@/lib/api";
import {audit,requireAdmin} from "@/lib/admin/auth";
import {redis} from "@/lib/redis";
import {db} from "@/lib/db";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import QRCode from "qrcode";
export const GET=handle(async request=>{
 await requireAdmin(request);
 const base=await redis().get("presenter:receiver");
 const recent=await db.aiJob.findMany({where:{startedAt:{not:null}},orderBy:{createdAt:"desc"},take:50,select:{createdAt:true,startedAt:true}});
 const mean=recent.length?Math.round(recent.reduce((s,r)=>s+r.startedAt!.getTime()-r.createdAt.getTime(),0)/recent.length/1000):null;
 return json({paused:await redis().get("ops:pause-paid")==="1",mean,qr:base?await QRCode.toDataURL(base+"/health",{width:220}):null});
});
export const POST=handle(async request=>{
 const user=await requireAdmin(request,"OPERATOR");
 const action=await parseBody(request,z.discriminatedUnion("type",[z.object({type:z.literal("reset"),code:z.enum(["photo","interview","human"])}),z.object({type:z.literal("pause"),on:z.boolean()})]));
 if(action.type==="reset")await redis().set("ops:reset:"+action.code,randomUUID(),"EX",60);
 else await redis().set("ops:pause-paid",action.on?"1":"0");
 await audit(user.id,"operations."+action.type,"kiosk",action.type==="reset"?action.code:null,action);
 return json({ok:true});
});
