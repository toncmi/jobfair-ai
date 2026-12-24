import "dotenv/config";
import {db} from "../src/lib/db";
if(new URL(process.env.DATABASE_URL!).hostname!=="127.0.0.1")throw Error("Local database only");
const rows=[
["game-dev","นักพัฒนาเกม","ออกแบบระบบเกมและทดสอบการเล่น","การเขียนโปรแกรม","ai-programmer","game developer in a game studio"],
["animator","นักสร้างแอนิเมชัน","สร้างการเคลื่อนไหวให้ตัวละคร","การวาดภาพ","designer","animator at a drawing tablet"],
["ux","นักออกแบบ UX/UI","ออกแบบหน้าจอให้ใช้งานง่าย","การวิจัยผู้ใช้","designer","UX designer in a studio"],
["webdev","นักพัฒนาเว็บไซต์","สร้างเว็บและตรวจสอบการทำงาน","การเขียนโค้ด","ai-programmer","web developer at a workstation"],
["network","วิศวกรเครือข่าย","ดูแลเครือข่ายและการเชื่อมต่อ","การวิเคราะห์ระบบ","cybersecurity-specialist","network engineer in a server room"],
["chef","เชฟ","วางเมนูและควบคุมคุณภาพอาหาร","การปรุงอาหาร","business-person","chef in a restaurant kitchen"],
["guide","มัคคุเทศก์","นำเที่ยวและเล่าเรื่องวัฒนธรรม","ภาษาต่างประเทศ","business-person","tour guide in old Chiang Mai"],
["hotel","พนักงานโรงแรม","ต้อนรับและดูแลผู้เข้าพัก","การบริการ","business-person","receptionist at a hotel lobby"],
["cabin","พนักงานต้อนรับบนเครื่องบิน","ดูแลความสะดวกและความปลอดภัย","ภาษาอังกฤษ","pilot","cabin crew in an aircraft cabin"],
["event","นักจัดกิจกรรม","วางแผนและประสานงานอีเวนต์","การจัดการเวลา","business-person","event coordinator backstage"],
["weaver","นักออกแบบผ้าพื้นเมือง","พัฒนาลายผ้าจากภูมิปัญญาท้องถิ่น","การออกแบบลายผ้า","designer","textile designer with a traditional loom"],
["barista","บาริสต้า","ชงกาแฟให้ได้รสชาติตามต้องการ","การสกัดกาแฟ","business-person","barista by an espresso machine"],
["coffee","ผู้ประกอบการกาแฟ","พัฒนาคุณภาพเมล็ดและช่องทางขาย","การตลาด","agritech-specialist","coffee entrepreneur on a mountain farm"],
["craft","นักออกแบบหัตถกรรม","ออกแบบของใช้จากวัสดุท้องถิ่น","งานฝีมือ","designer","craft artisan in a bamboo workshop"],
["ceramic","ช่างเซรามิก","ขึ้นรูปและเคลือบเครื่องปั้นดินเผา","การขึ้นรูปดิน","designer","ceramic artist at a pottery wheel"],
["iot","นักพัฒนา IoT","เชื่อมอุปกรณ์และระบบตรวจวัด","อิเล็กทรอนิกส์","engineer","IoT engineer at a smart device bench"],
["robotics","วิศวกรหุ่นยนต์","ออกแบบและทดสอบกลไกอัตโนมัติ","ระบบควบคุม","robot-operator","robotics engineer with robotic arms"],
["ev","ช่างรถยนต์ไฟฟ้า","วิเคราะห์ระบบขับเคลื่อนรถไฟฟ้า","การวิเคราะห์วงจร","engineer","EV mechanic in a modern garage"],
["nurse","พยาบาล","ดูแลผู้ป่วยและประสานงานทีมรักษา","การพยาบาล","doctor","nurse in a hospital ward"],
["teacher","ครู","ออกแบบกิจกรรมการเรียนรู้","การสอน","business-person","teacher in a classroom"],
["fire","นักดับเพลิง","ป้องกันอัคคีภัยและช่วยเหลือผู้ประสบเหตุ","การทำงานเป็นทีม","engineer","firefighter at a fire station"],
["electrician","ช่างไฟฟ้า","ติดตั้งและตรวจสอบระบบไฟฟ้า","การอ่านแบบไฟฟ้า","engineer","electrician at a switchboard"],
["mechanic","ช่างยนต์","ตรวจสภาพและซ่อมบำรุงรถยนต์","การวิเคราะห์เครื่องยนต์","engineer","mechanic at an auto workshop"],
["police","ตำรวจ","ดูแลความปลอดภัยในชุมชน","การสื่อสาร","business-person","community police officer without insignia"],
["accountant","นักบัญชี","ตรวจสอบรายการและจัดทำรายงานการเงิน","ความละเอียดรอบคอบ","data-analyst","accountant at an office desk"]
] as const;
await db.careerCategory.createMany({skipDuplicates:true,data:rows.map(([slug,nameTh,description,skill,image,promptHint],i)=>({slug,nameTh,description,tagline:description,skills:[skill,"การแก้ปัญหา","การสื่อสาร"],imagePath:"/careers/"+image+".jpg",promptHint:"a "+promptHint,sortOrder:100+i,emerging:i>=15&&i<18}))});
console.log(await db.careerCategory.count({where:{enabled:true}}));
await db.$disconnect();
