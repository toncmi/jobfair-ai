/** Client-safe choices and shapes for the Business Creator. No server imports. */
import { z } from "zod";

export const AUDIENCES = [
  { id: "students", label: "นักเรียนและนักศึกษา" },
  { id: "office", label: "คนทำงานออฟฟิศ" },
  { id: "families", label: "ครอบครัว" },
  { id: "seniors", label: "ผู้สูงอายุ" },
  { id: "tourists", label: "นักท่องเที่ยว" },
  { id: "online", label: "ลูกค้าออนไลน์" },
] as const;

export const BRAND_STYLES = [
  { id: "friendly", label: "อบอุ่น เป็นกันเอง" },
  { id: "modern", label: "ทันสมัย เรียบง่าย" },
  { id: "premium", label: "หรูหรา พรีเมียม" },
  { id: "playful", label: "สดใส สนุกสนาน" },
  { id: "natural", label: "ธรรมชาติ ออร์แกนิก" },
  { id: "thai", label: "ไทยร่วมสมัย" },
] as const;

const audienceIds = AUDIENCES.map((item) => item.id) as [string, ...string[]];
const styleIds = BRAND_STYLES.map((item) => item.id) as [string, ...string[]];

/** Shop name is free text from a visitor, so it is bounded here and on screen. */
export const MAX_SHOP_NAME_LENGTH = 40;
export const MAX_SLOGAN_LENGTH = 80;

export const businessBriefSchema = z.object({
  categoryId: z.uuid(),
  shopName: z.string().trim().max(MAX_SHOP_NAME_LENGTH).optional(),
  audience: z.enum(audienceIds),
  style: z.enum(styleIds),
});
export type BusinessBrief = z.infer<typeof businessBriefSchema>;

/** The model's output. Every field is required, as strict schema mode demands. */
export const businessPlanSchema = z
  .object({
    brandName: z.string().min(1).max(MAX_SHOP_NAME_LENGTH),
    slogan: z.string().min(1).max(MAX_SLOGAN_LENGTH),
    // The prompt asks for 400 so a slightly long answer is not a paid retry.
    concept: z.string().min(1).max(450),
    salesChannels: z
      .array(
        z.object({ name: z.string().min(1).max(60), reason: z.string().min(1).max(200) }).strict(),
      )
      .min(2)
      .max(4),
    marketingSteps: z.array(z.string().min(1).max(200)).min(3).max(5),
    logoPrompt: z.string().min(1).max(600),
    adPrompt: z.string().min(1).max(600),
  })
  .strict();
export type BusinessPlan = z.infer<typeof businessPlanSchema>;

export const MAX_SALES_CHANNELS = 4;
export const MAX_MARKETING_STEPS = 5;

/**
 * Real responses have returned six steps despite the schema's limit of five,
 * because strict mode does not enforce array length everywhere. Dropping the
 * extras keeps a good plan instead of paying to generate another one.
 */
export function trimPlanOutput(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const plan = value as { salesChannels?: unknown; marketingSteps?: unknown };
  return {
    ...plan,
    salesChannels: Array.isArray(plan.salesChannels)
      ? plan.salesChannels.slice(0, MAX_SALES_CHANNELS)
      : plan.salesChannels,
    marketingSteps: Array.isArray(plan.marketingSteps)
      ? plan.marketingSteps.slice(0, MAX_MARKETING_STEPS)
      : plan.marketingSteps,
  };
}

/** What the visitor may change on the review screen before images are paid for. */
export const brandReviewSchema = z.object({
  brandName: z.string().trim().min(1).max(MAX_SHOP_NAME_LENGTH),
  slogan: z.string().trim().min(1).max(MAX_SLOGAN_LENGTH),
});
export type BrandReview = z.infer<typeof brandReviewSchema>;

export const LOGO_DISCLAIMER = "โลโก้นี้เป็นเพียงต้นแบบ ยังไม่ได้ตรวจสอบเครื่องหมายการค้า";
export const INCOME_DISCLAIMER = "ข้อมูลนี้เป็นแนวคิดเบื้องต้น ไม่รับประกันรายได้หรือความสำเร็จของธุรกิจ";
