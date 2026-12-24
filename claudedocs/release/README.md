# ชุดซอร์สสำหรับ deploy

jobfair-ai-source.tar.gz เป็นซอร์สของรุ่นที่ทดสอบในเครื่อง พร้อมภาพและคลิป ไม่มี .env, storage, node_modules หรือไฟล์ build ของ Windows ตรวจรายการและ SHA256 ใน manifest.json

ต้อง npm ci และ build บนเครื่องปลายทางที่ใช้จริง เพราะ production เป็น Linux ARM64 คง .env และ storage ของเครื่องนั้นไว้ ไม่ใช้ db:seed กับฐาน production ที่มีข้อมูล

ตั้ง NEXT_PUBLIC_BASE_PATH=/jobfair-ai ระหว่าง build และ runtime ตั้ง KIOSK_DEV_AUTH_BYPASS=false ใช้แผนตรวจและย้อนกลับใน claudedocs/jobfair-production-runbook.md ก่อนสลับ release

archive นี้ยังไม่ได้อัปโหลด การเชื่อมต่อ SSH ที่ตรวจล่าสุดถูกปฏิเสธด้วย publickey
