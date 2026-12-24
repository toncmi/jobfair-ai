/** Client-safe names and choices for the admin pages. No server imports. */

export const JOB_LABELS: Record<string, string> = {
  photo_portrait: "ภาพอาชีพ",
  business_plan: "แผนธุรกิจ",
  business_assets: "โลโก้และสื่อ",
  interview_questions: "คำถามสัมภาษณ์",
  interview_transcribe: "ถอดเสียง",
  interview_report: "รายงานสัมภาษณ์",
  human_script: "บทพูด",
  human_video: "วิดีโอพิธีกร",
};

/** The job that is each station's main result, used for its average time. */
export const MAIN_JOB: Record<string, string> = {
  PHOTO: "photo_portrait",
  BUSINESS: "business_plan",
  INTERVIEW: "interview_report",
  HUMAN: "human_video",
};

export const STATUS_LABELS: Record<string, string> = {
  PENDING: "รอคิว",
  RUNNING: "กำลังทำ",
  SUCCEEDED: "สำเร็จ",
  FAILED: "ล้มเหลว",
  CANCELLED: "ยกเลิก",
};

export const ROLE_LABELS = {
  OWNER: "เจ้าของระบบ",
  OPERATOR: "ผู้ดูแลกิจกรรม",
  VIEWER: "ดูอย่างเดียว",
} as const;

export const ROLE_HELP = {
  OWNER: "ทำได้ทุกอย่าง รวมถึงจัดการบัญชีผู้ดูแล",
  OPERATOR: "ตั้งค่าสถานีและแก้เนื้อหาได้",
  VIEWER: "ดูภาพรวมและบันทึกได้ แก้ไขไม่ได้",
} as const;

export const MODEL_FIELDS = [
  { key: "text", label: "เขียนข้อความ", fallback: "anthropic/claude-haiku-5.5" },
  { key: "image", label: "สร้างภาพ", fallback: "google/gemini-3.1-flash-image" },
  { key: "transcribe", label: "ถอดเสียง", fallback: "elevenlabs/scribe-v2" },
  { key: "evaluate", label: "ให้คะแนนสัมภาษณ์", fallback: "anthropic/claude-sonnet-5.5" },
  { key: "video", label: "สร้างวิดีโอ", fallback: "heygen/avatar-iv" },
  { key: "speech", label: "เสียงผู้สัมภาษณ์", fallback: "elevenlabs/eleven-v3" },
] as const;

/** Which models each station actually uses, so its form shows only those. */
export const MODELS_BY_ACTIVITY: Record<string, readonly string[]> = {
  // A career the visitor says out loud is transcribed, then checked and written up as text.
  PHOTO: ["image", "transcribe", "text"],
  BUSINESS: ["text", "image"],
  INTERVIEW: ["text", "transcribe", "evaluate", "speech"],
  HUMAN: ["text", "video"],
};

const ACTION_LABELS: Record<string, string> = {
  "admin.login": "เข้าสู่ระบบ",
  "kiosk.login": "เปิดสถานีจากหน้าเว็บ",
  "admin.logout": "ออกจากระบบ",
  "admin.locked": "บัญชีถูกล็อกชั่วคราว",
  "admin.password_set_by_script": "ตั้งรหัสผ่านจากคำสั่งบนเซิร์ฟเวอร์",
  "station.update": "แก้การตั้งค่าสถานี",
  "content.create": "เพิ่มเนื้อหา",
  "content.update": "แก้เนื้อหา",
  "content.delete": "ลบเนื้อหา",
  "user.create": "เพิ่มบัญชีผู้ดูแล",
  "privacy.update": "แก้ข้อมูลผู้ควบคุมข้อมูลส่วนบุคคล",
  "visitor.erase": "ผู้เข้าร่วมลบผลงานของตัวเอง",
  "user.update": "แก้บัญชีผู้ดูแล",
  "user.reset_password": "ตั้งรหัสผ่านใหม่",
};

export function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action;
}

export const CONTENT_LABELS: Record<string, string> = {
  careers: "อาชีพ",
  "business-categories": "หมวดธุรกิจ",
  "interview-questions": "คำถามสัมภาษณ์",
  avatars: "พิธีกร",
};
