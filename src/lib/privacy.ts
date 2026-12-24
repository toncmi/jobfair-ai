/**
 * The privacy notice: what each station collects, who receives it, and the visitor's rights.
 * Client-safe. Draft wording until the organizer's legal reviewer approves it.
 */

export const PRIVACY_NOTICE_DATE = "16 พฤศจิกายน 2569";

/** Company that runs each model, from the prefix of an OpenRouter model id. */
const PROVIDER_NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  google: "Google",
  openai: "OpenAI",
  elevenlabs: "ElevenLabs",
  heygen: "HeyGen",
  "x-ai": "xAI",
  mistralai: "Mistral AI",
  "meta-llama": "Meta",
};

export function providerName(modelId: string) {
  const prefix = modelId.split("/")[0] ?? modelId;
  return PROVIDER_NAMES[prefix] ?? prefix;
}

export interface StationPrivacy {
  code: "photo" | "business" | "interview" | "human";
  name: string;
  collects: string;
  purpose: string;
  /** Filled in from the station's current model settings. */
  providers: string[];
  retentionHours: number;
}

export const STATION_DATA: Record<StationPrivacy["code"], { collects: string; purpose: string }> = {
  photo: {
    collects: "ภาพใบหน้าที่ถ่ายที่ตู้ และเสียงสั้นๆ ถ้าเลือกพูดบอกอาชีพเอง",
    purpose: "สร้างภาพคุณในชุดอาชีพที่เลือก",
  },
  business: {
    collects: "ข้อความที่กรอก เช่น ชื่อร้านและสินค้า",
    purpose: "สร้างชื่อแบรนด์ โลโก้ และภาพโฆษณาต้นแบบ",
  },
  interview: {
    collects: "เสียงหรือข้อความคำตอบ",
    purpose: "ถอดเสียง ให้คะแนน และเขียนคำแนะนำสำหรับฝึกซ้อม",
  },
  human: {
    collects: "บทพูดที่พิมพ์ ไม่ใช้ภาพหรือเสียงของคุณ",
    purpose: "สร้างวิดีโอพิธีกรสมมติพูดบทของคุณ",
  },
};

/** The four stops a visitor's data makes, in order. */
export function dataRoute(maxRetentionHours: number) {
  return [
    { title: "ที่ตู้", text: "ตู้ถ่ายภาพหรืออัดเสียงเฉพาะตอนที่คุณกดเริ่ม และไม่เก็บไฟล์ไว้ในตัวเครื่อง" },
    { title: "เซิร์ฟเวอร์ของผู้จัดงาน", text: "รับข้อมูลผ่านการเชื่อมต่อแบบเข้ารหัส และเก็บผลงานไว้ให้คุณดาวน์โหลด" },
    {
      title: "ผู้ให้บริการ AI ในต่างประเทศ",
      text: "ส่งผ่าน OpenRouter (สหรัฐอเมริกา) ไปยังบริษัทที่สร้างผลงาน ตามรายชื่อของแต่ละสถานีด้านล่าง",
    },
    {
      title: "ลบ",
      text: `ภาพต้นฉบับลบเมื่อจบการใช้งาน ไฟล์เสียงลบเมื่อถอดเสียงเสร็จ ผลงานลบภายใน ${maxRetentionHours} ชั่วโมง หรือทันทีที่คุณกดลบ`,
    },
  ];
}

export const PRIVACY_RIGHTS = [
  "ถอนความยินยอมได้ทุกเมื่อ โดยกดหยุดที่ตู้ หรือกดลบผลงานในหน้าดาวน์โหลด",
  "ขอดู ขอสำเนา หรือขอให้ลบข้อมูล โดยติดต่อผู้จัดงานตามช่องทางด้านบน",
  "ร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล (สคส.) ได้ ถ้าเห็นว่าเราใช้ข้อมูลไม่ถูกต้อง",
];

export const PRIVACY_FACTS = [
  {
    title: "ฐานในการใช้ข้อมูล",
    text: "ความยินยอมของคุณที่ให้ไว้ที่ตู้ ถ้าไม่ยินยอม ตู้จะไม่ถ่ายภาพ ไม่อัดเสียง และไม่ส่งข้อมูลใดๆ",
  },
  {
    title: "สิ่งที่เราไม่ทำ",
    text: "ไม่ขอชื่อจริง เบอร์โทร หรืออีเมล ไม่ใช้ข้อมูลเพื่อการตลาด ไม่ขายข้อมูล และไม่ใช้คะแนนสัมภาษณ์ตัดสินการรับเข้าทำงาน",
  },
  {
    title: "ผู้ให้บริการ AI",
    text: "ผู้ให้บริการอาจเก็บข้อมูลไว้ชั่วคราวตามนโยบายของตนเพื่อความปลอดภัยของระบบ ระยะเวลานั้นอยู่นอกการควบคุมของผู้จัดงาน",
  },
  {
    title: "ผู้เยาว์",
    text: "ถ้าคุณอายุต่ำกว่า 20 ปี ควรใช้งานโดยมีผู้ปกครองรับทราบ ถ้าอายุต่ำกว่า 10 ปี ผู้ปกครองต้องเป็นผู้ให้ความยินยอม",
  },
];

/** Shown when staff have not entered the organizer yet. */
export const CONTROLLER_MISSING = "ผู้จัดงานยังไม่ได้ระบุ สอบถามเจ้าหน้าที่ที่บูธ";
