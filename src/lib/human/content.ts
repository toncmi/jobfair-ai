/** Client-safe choices and shapes for the Digital Human activity. No server imports. */
import { z } from "zod";

export const TOPICS = [
  { id: "self-intro", label: "แนะนำตัวเอง", hint: "แนะนำตัวและความสนใจในอาชีพ" },
  { id: "shop", label: "แนะนำร้านหรือสินค้า", hint: "ชวนลูกค้ามาที่ร้าน" },
  { id: "event", label: "ประชาสัมพันธ์งาน", hint: "ชวนคนมาร่วมกิจกรรม" },
  { id: "dream-job", label: "อาชีพในฝันของฉัน", hint: "เล่าว่าอยากทำงานอะไรและทำไม" },
  { id: "community", label: "ข่าวดีในชุมชน", hint: "เล่าเรื่องดีๆ ในชุมชน" },
] as const;

/** About 15 seconds of Thai speech, which keeps a clip under about $0.80. */
export const MAX_SCRIPT_LENGTH = 160;
export const VIDEO_ASPECT = "9:16" as const;

const topicIds = TOPICS.map((item) => item.id) as [string, ...string[]];

export const scriptRequestSchema = z.object({
  avatarId: z.uuid(),
  topic: z.enum(topicIds),
  idea: z.string().trim().max(120).optional(),
});

export const videoRequestSchema = z.object({
  avatarId: z.uuid(),
  topic: z.enum(topicIds),
  script: z.string().trim().min(1).max(MAX_SCRIPT_LENGTH),
});

/** Long answers are kept and shortened, rather than paying to generate another. */
export const writtenScriptSchema = z.object({ script: z.string().min(1).max(2000) }).strict();

/** Shortens at a Thai word boundary, so the visitor never sees half a word. */
export function trimScript(script: string, limit = MAX_SCRIPT_LENGTH) {
  const text = script.trim();
  if (text.length <= limit) return text;
  let result = "";
  for (const { segment } of new Intl.Segmenter("th", { granularity: "word" }).segment(text)) {
    if (result.length + segment.length > limit) break;
    result += segment;
  }
  return result.trimEnd();
}

export const scriptCheckSchema = z
  .object({
    allowed: z.boolean(),
    reason: z.enum(["ok", "impersonation", "harmful", "personal_data", "political", "advertising_claim"]),
  })
  .strict();

export const REJECTION_MESSAGES: Record<string, string> = {
  impersonation: "บทนี้อ้างเป็นบุคคลจริงหรือหน่วยงานจริง แก้ให้พิธีกรพูดในนามตัวเอง",
  harmful: "บทนี้มีเนื้อหาไม่เหมาะสม แก้แล้วลองใหม่",
  personal_data: "บทนี้มีข้อมูลส่วนตัว เช่น ชื่อจริง เบอร์โทร หรือที่อยู่ ลบออกแล้วลองใหม่",
  political: "บทนี้มีเนื้อหาทางการเมือง แก้แล้วลองใหม่",
  advertising_claim: "บทนี้อ้างผลลัพธ์เกินจริง เช่น รับประกันรายได้หรือรักษาโรค แก้แล้วลองใหม่",
};

export const LINK_MESSAGE = "บทนี้มีลิงก์หรือชื่อเว็บไซต์ ลบออกแล้วลองใหม่";

/**
 * Rules checked before the model, so a script that talks the model round still
 * cannot put a phone number, an ID number or a web address into a public video.
 * Thai digits are included.
 */
export function ruleCheckScript(script: string): string | null {
  const digits = script.replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50));
  // Nine or more digits, allowing spaces and dashes between them: phone and ID numbers.
  if (/\d(?:[\s.-]*\d){8,}/.test(digits)) return "personal_data";
  if (/(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|co|th|io|me|ly|shop)\b|@[a-z0-9_.]{3,})/i.test(script)) {
    return "link";
  }
  return null;
}

export const AI_VIDEO_NOTICE = "วิดีโอนี้สร้างด้วย AI พิธีกรเป็นบุคคลสมมติ ไม่ใช่บุคคลจริง";
