/** Client-safe activity definitions. Must not import server modules. */

export const LOCAL_PRESENTER = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_LOCAL_PRESENTER === "1";

export const CONSENT_POLICY_VERSION = "2026-11-16-1";

/** Anyone who sees the portrait should know the image is not a real photograph. */
export const AI_IMAGE_NOTICE = "ภาพนี้สร้างด้วย AI ไม่ใช่ภาพถ่ายจริง";

export type ActivityCode = "photo" | "business" | "interview" | "human";

export interface ActivityDefinition {
  code: ActivityCode;
  dbActivity: "PHOTO" | "BUSINESS" | "INTERVIEW" | "HUMAN";
  stationNumber: number;
  stationName: string;
  headline: readonly string[];
  intro: string;
  startLabel: string;
  consentScopes: readonly string[];
  consentItems: (retentionHours: number) => readonly string[];
}

export const ACTIVITIES: Record<ActivityCode, ActivityDefinition> = {
  photo: {
    code: "photo",
    dbActivity: "PHOTO",
    stationNumber: 1,
    stationName: "ภาพอาชีพแห่งอนาคต",
    headline: ["ถ่ายรูปหนึ่งใบ", "ดูตัวเองในอาชีพ", "ที่อยากเป็น"],
    intro: "เลือกอาชีพ ถ่ายรูป แล้วรับภาพกลับบ้านทางมือถือ",
    startLabel: "เริ่มถ่ายรูป",
    consentScopes: ["camera", "image_processing_external", "microphone", "voice_processing_external"],
    consentItems: (hours) => [
      "กล้องจะถ่ายภาพคุณ เพื่อสร้างภาพในชุดอาชีพที่คุณเลือก",
      "ภาพของคุณจะถูกส่งไปยังผู้ให้บริการ AI ภายนอกเพื่อสร้างผลงาน",
      "ถ้าคุณเลือกพูดบอกอาชีพเอง ไมโครโฟนจะอัดเสียงสั้นๆ ส่งไปแปลงเป็นข้อความ แล้วลบทันที",
      `ระบบของเราลบภาพต้นฉบับเมื่อจบการใช้งาน และลบผลงานภายใน ${hours} ชั่วโมง`,
      "ถ้าคุณยังไม่บรรลุนิติภาวะ ให้ขออนุญาตผู้ปกครองก่อนใช้งาน",
    ],
  },
  business: {
    code: "business",
    dbActivity: "BUSINESS",
    stationNumber: 2,
    stationName: "สร้างธุรกิจกับ AI",
    headline: ["คิดธุรกิจของคุณ", "ตั้งชื่อ ทำโลโก้", "กับ AI"],
    intro: "บอกว่าอยากขายอะไร แล้วรับชุดแบรนด์เริ่มต้นทางมือถือ",
    startLabel: "เริ่มคิดธุรกิจ",
    consentScopes: ["text_processing_external"],
    consentItems: (hours) => [
      "ข้อมูลที่คุณกรอกจะถูกส่งไปยังผู้ให้บริการ AI ภายนอกเพื่อสร้างผลงาน",
      "ไม่ต้องกรอกชื่อจริง เบอร์โทร หรือข้อมูลส่วนตัว",
      "โลโก้เป็นเพียงต้นแบบ ยังไม่ได้ตรวจสอบเครื่องหมายการค้า",
      `ผลงานจะถูกลบภายใน ${hours} ชั่วโมง`,
    ],
  },
  interview: {
    code: "interview",
    dbActivity: "INTERVIEW",
    stationNumber: 3,
    stationName: "ซ้อมสัมภาษณ์งาน",
    headline: ["ซ้อมสัมภาษณ์งาน", "ก่อนเจอของจริง"],
    intro: "ตอบด้วยเสียงหรือพิมพ์ก็ได้ แล้วรับคำแนะนำเป็นรายงาน",
    startLabel: "เริ่มซ้อมสัมภาษณ์",
    consentScopes: ["microphone", "voice_processing_external"],
    consentItems: (hours) => [
      "ไมโครโฟนจะบันทึกคำตอบของคุณ ถ้าไม่สะดวกพูดให้พิมพ์แทนได้",
      "เสียงและคำตอบจะถูกส่งไปยังผู้ให้บริการ AI ภายนอกเพื่อถอดเสียงและวิเคราะห์",
      "คะแนนใช้เพื่อการฝึกฝนเท่านั้น ไม่ใช้ตัดสินการรับเข้าทำงาน",
      `ระบบของเราลบไฟล์เสียงเมื่อถอดเสียงเสร็จ และลบคำตอบกับรายงานภายใน ${hours} ชั่วโมง`,
    ],
  },
  human: {
    code: "human",
    dbActivity: "HUMAN",
    stationNumber: 4,
    stationName: "พิธีกรดิจิทัล",
    headline: ["สร้างวิดีโอ", LOCAL_PRESENTER ? "ให้พิธีกรการ์ตูน" : "ให้พิธีกรเสมือนจริง", "พูดบทของคุณ"],
    intro: "เลือกพิธีกร เขียนบท แล้วรับวิดีโอทางมือถือเมื่อเสร็จ",
    startLabel: "เริ่มสร้างวิดีโอ",
    consentScopes: LOCAL_PRESENTER ? ["text_processing_local"] : ["text_processing_external"],
    consentItems: (hours) => LOCAL_PRESENTER ? [
      "เครื่องที่บูธจะสร้างเสียงสังเคราะห์และวิดีโอการ์ตูนจากบทพูดของคุณ โดยไม่ส่งบทไปยังผู้ให้บริการ AI ภายนอก",
      "งดใส่ชื่อจริง เบอร์โทร ที่อยู่ หรือข้อความที่แอบอ้างบุคคลและหน่วยงาน",
      "ใช้ Wi-Fi เดียวกับบูธเพื่อรับผลงาน ผู้ที่มีลิงก์จะเปิดและลบผลงานได้ โปรดเก็บ QR ไว้กับตัว",
      `ระบบลบวิดีโอภายใน ${hours} ชั่วโมง`,
    ] : [
      "บทพูดที่คุณพิมพ์จะถูกส่งไปยังผู้ให้บริการ AI ภายนอกเพื่อตรวจและสร้างวิดีโอ ไม่ใช้ภาพหรือเสียงของคุณ",
      "ผู้ให้บริการวิดีโออาจเก็บผลงานไว้ชั่วคราว จึงไม่ควรใส่ชื่อจริง เบอร์โทร หรือข้อมูลส่วนตัวในบท",
      "พิธีกรเป็นบุคคลสมมติ ห้ามใช้บทที่แอบอ้างเป็นบุคคลจริงหรือหน่วยงานจริง",
      `ระบบของเราลบวิดีโอภายใน ${hours} ชั่วโมง`,
    ],
  },
};

export function isActivityCode(value: string): value is ActivityCode {
  return Object.hasOwn(ACTIVITIES, value);
}

/** The ticket stub. The order is the real session flow. */
export const TICKET_STEPS = [
  "เริ่มต้น",
  "ยินยอม",
  "ทำกิจกรรม",
  "สร้างผลงาน",
  "ดูผลงาน",
  "รับทางมือถือ",
] as const;
