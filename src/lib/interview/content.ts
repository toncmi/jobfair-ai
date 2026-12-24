/** Client-safe choices and shapes for the Interview Simulator. No server imports. */
import { z } from "zod";

export const POSITIONS = [
  { id: "sales", label: "พนักงานขาย" },
  { id: "customer-service", label: "พนักงานบริการลูกค้า" },
  { id: "admin", label: "เจ้าหน้าที่ธุรการ" },
  { id: "technician", label: "ช่างเทคนิค" },
  { id: "warehouse", label: "พนักงานคลังสินค้า" },
  { id: "restaurant", label: "พนักงานร้านอาหาร" },
  { id: "online-marketing", label: "นักการตลาดออนไลน์" },
  { id: "accounting", label: "เจ้าหน้าที่บัญชี" },
  { id: "programmer", label: "โปรแกรมเมอร์" },
] as const;

export const LEVELS = [
  { id: "new-graduate", label: "จบใหม่ หรือยังไม่มีประสบการณ์" },
  { id: "some-experience", label: "มีประสบการณ์ 1 ถึง 3 ปี" },
  { id: "experienced", label: "มีประสบการณ์มากกว่า 3 ปี" },
] as const;

export const MODES = [
  { id: "short", label: "โหมดสั้น 3 คำถาม", questions: 3 },
  { id: "full", label: "โหมดเต็ม 5 คำถาม", questions: 5 },
  { id: "challenge", label: "โหมดท้าทาย 8 คำถาม", questions: 8 },
] as const;

export const ANSWER_SECONDS = 90;
export const MAX_ANSWER_LENGTH = 1500;

const positionIds = POSITIONS.map((item) => item.id) as [string, ...string[]];
const levelIds = LEVELS.map((item) => item.id) as [string, ...string[]];

export const interviewSetupSchema = z.object({
  position: z.enum(positionIds),
  level: z.enum(levelIds),
  mode: z.enum(["short", "full","challenge"]),
  style:z.enum(["friendly","hr","manager"]).optional(), language:z.enum(["th","en"]).optional(),
});
export type InterviewSetup = z.infer<typeof interviewSetupSchema>;

export const questionsSchema = z
  .object({ questions: z.array(z.string().min(1).max(300)).min(3).max(8) })
  .strict();

/** PRD weights. The total is calculated by us, never taken from the model. */
export const RUBRIC = [
  { id: "relevance", label: "ความเกี่ยวข้องกับคำถาม", weight: 30 },
  { id: "clarity", label: "ความชัดเจนในการสื่อสาร", weight: 25 },
  { id: "examples", label: "การยกตัวอย่างและเหตุผล", weight: 25 },
  { id: "completeness", label: "ความครบถ้วนของคำตอบ", weight: 20 },
] as const;

const score = z.number().int().min(0).max(100);

export const evaluationSchema = z
  .object({
    scores: z
      .object({ relevance: score, clarity: score, examples: score, completeness: score })
      .strict(),
    strengths: z.array(z.string().min(1).max(300)).min(1).max(4),
    improvements: z.array(z.string().min(1).max(300)).min(1).max(4),
    guidance: z
      .array(
        z.object({ question: z.string().min(1).max(300), tip: z.string().min(1).max(400) }).strict(),
      )
      .min(1)
      .max(8),
  })
  .strict();
export type Evaluation = z.infer<typeof evaluationSchema>;

export function totalScore(scores: Evaluation["scores"]) {
  const sum = RUBRIC.reduce((total, item) => total + scores[item.id] * item.weight, 0);
  return Math.round(sum / 100);
}

/** Real models have returned longer lists than the schema allows, so extras are dropped. */
export function trimEvaluationOutput(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const output = value as Record<string, unknown>;
  const trim = (key: string, limit: number) =>
    Array.isArray(output[key]) ? (output[key] as unknown[]).slice(0, limit) : output[key];
  return {
    ...output,
    strengths: trim("strengths", 4),
    improvements: trim("improvements", 4),
    guidance: trim("guidance", 8),
  };
}

export const PRACTICE_NOTICE =
  "คะแนนนี้เป็นผลประเมินเพื่อการฝึกฝน ไม่ใช่คะแนนมาตรฐาน และไม่ใช้ตัดสินการรับเข้าทำงาน";
export const CONTENT_ONLY_NOTICE =
  "AI ประเมินจากเนื้อหาคำตอบเท่านั้น ไม่ประเมินรูปลักษณ์ เพศ อายุ หรือสำเนียง และอาจผิดพลาดได้";
