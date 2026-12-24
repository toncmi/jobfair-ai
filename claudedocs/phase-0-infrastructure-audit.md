# Phase 0: Infrastructure Audit

วันที่ตรวจ: 2026-11-07 | วิธีตรวจ: SSH แบบอ่านอย่างเดียว ไม่มีการเปลี่ยนแปลงบนเครื่อง

## การตัดสินใจ

ใช้เครื่อง `instance-2-a1-free` (213.35.104.203) ตามที่เจ้าของโปรเจกต์เลือก แทน `instance-20260528-1941-docker` ที่ PRD ระบุ เครื่องตาม PRD ไม่ได้ถูกตรวจ

## สภาพเครื่อง

| รายการ | ค่า |
|---|---|
| OS | Ubuntu 24.04.4 LTS, aarch64 |
| CPU | 2 OCPU (Neoverse-N1) |
| RAM | 11 GiB, ใช้ได้ประมาณ 9.9 GiB ตอนตรวจ |
| Swap | 4 GiB, แทบไม่ถูกใช้ |
| Disk | 96 GB, เหลือ 76 GB |
| Uptime | 111 วัน, มีสถานะ reboot-required (kernel และ libc) |
| ประวัติ RAM (sar) | ค่าเฉลี่ยรายวัน 5 ไฟล์ล่าสุด: ใช้ 9-12%, commit 24-26% เป็นค่าเฉลี่ย ไม่ใช่ค่าสูงสุด |
| Outbound | เรียก OpenRouter ได้ (HTTP 200) |

## บริการเดิมที่ห้ามกระทบ

- เว็บ: nginx บน 80/443 (site: aso, camtprep-tunnel, ghthai, sso-tunnel), php8.3-fpm
- แอป: allchat, aso, cons, linegroup, sso, cmo-softball
- เมล: postfix, dovecot, opendkim
- ข้อมูล: PostgreSQL 16, MariaDB, Redis (localhost ทั้งหมด)
- Tunnel: cloudflared 3 ตัว

พอร์ตที่ถูกใช้ภายใน: 3000, 3100, 3201, 3306, 3400, 3500, 3700, 3800, 5432, 6379, 8081, 8082
ช่วง 3900-3999 ว่าง

## Firewall และ Docker

- ไม่มี ufw ใช้ iptables โดย INPUT เปิด 22, 25, 80, 110, 143, 443, 465, 587, 993, 995 และ REJECT ที่เหลือ
- FORWARD ปิดด้วย REJECT และ `net.ipv4.ip_forward=0`
- ไม่มี Docker ติดตั้งอยู่ apt มี `docker.io` 29.1.3 ส่วน `docker-ce` ไม่มี repository

## ความเสี่ยง

1. การติดตั้ง Docker จะเปิด ip_forward และเพิ่มกฎใน FORWARD/NAT บนเครื่องที่มีเว็บและเมลทำงานอยู่ ต้องสำรองกฎ iptables ก่อน และทดสอบบริการเดิมหลังติดตั้ง
2. พอร์ตที่ Docker publish อาจข้ามกฎ INPUT ต้องผูกกับ 127.0.0.1 เท่านั้น
3. Caddy ตาม PRD ใช้ 80/443 ไม่ได้เพราะ nginx ใช้อยู่
4. แอปเดิมและระบบนี้ใช้ CPU 2 OCPU ร่วมกัน ต้องจำกัดทรัพยากรของ container
5. Reboot ที่ค้างอยู่กระทบทุกบริการ ต้องนัดเวลากับเจ้าของระบบ
6. มีรหัสผ่านฐานข้อมูลแบบ plaintext ใน crontab ของ backup job ควรย้ายไปไฟล์ `.pgpass` และเปลี่ยนรหัส
7. Digital Human: เสียงไทยและการขยับปากยังไม่ได้ทดสอบ
8. PDPA: การส่งภาพและเสียงออกไปยังผู้ให้บริการ AI และกรณีผู้เยาว์ยังไม่ได้ตรวจ

## โครงสร้างที่เสนอ

```
Kiosk (Edge) --HTTPS--> Cloudflare Tunnel --> 127.0.0.1:3900 --> web
                                                                 |
                              Docker network ภายใน: web, worker, postgres, redis
                                                                 |
                              Volume ส่วนตัว: ฐานข้อมูล, Redis, ไฟล์ผลงาน
```

- ใช้ Cloudflare Tunnel ตามรูปแบบเดิมของเครื่อง ไม่ต้องเปิดพอร์ตหรือแก้ nginx แทน Caddy ใน PRD (รออนุมัติ)
- PostgreSQL และ Redis อยู่ใน Docker network ไม่ใช้ร่วมกับบริการเดิม และไม่ publish พอร์ต
- จำกัด RAM เริ่มต้น: web 1.5 GB, worker 1 GB, postgres 1 GB, redis 0.5 GB ต้องวัดจริงอีกครั้ง

## ค่าใช้จ่าย AI โดยประมาณ

ราคาจากรายการสาธารณะของ OpenRouter วันที่ 2026-11-07 ยังไม่ได้เรียกใช้จริง สมมติ 100 ครั้งต่อกิจกรรมต่อวัน ไม่รวมการลองใหม่

| กิจกรรม | ต่อครั้ง | ต่อวัน |
|---|---|---|
| Photo Booth | ~$0.07 | ~$7 |
| Business Creator | ~$0.15 | ~$15 |
| Interview | ~$0.05 | ~$5 |
| Digital Human (15 วินาที 720p) | ~$1.04 | ~$104 |
| รวม | | ~$131 |

จำนวน token ต่อภาพและตัวเลข Interview เป็นค่าประมาณ ต้องยืนยันด้วยการทดสอบจริง

## ยังไม่ได้ตรวจ

- Security List และ Cost Analysis ใน OCI Console
- โหลดสูงสุดจริง และผลกระทบต่อแอปเดิมเมื่อรันพร้อมกัน
- การคืนค่า backup เดิม และการมีสำเนานอกเครื่อง
- การเรียกโมเดล AI จริง

## รออนุมัติก่อนเปลี่ยนแปลงเครื่อง

1. ติดตั้ง `docker.io` และ Compose
2. ใช้ Cloudflare Tunnel แทน Caddy
3. โดเมนสำหรับ kiosk
4. OpenRouter API key และงบทดสอบ
