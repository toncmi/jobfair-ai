import { assertGenerationsLeft, assertWithinBudget, startJob } from "../ai-jobs";
import { ApiError } from "../api";
import { db } from "../db";
import type { AuthenticatedKiosk } from "../kiosk-auth";
import { advanceStage, requireLiveSession } from "../sessions";
import { businessPlanSchema, type BrandReview, type BusinessBrief } from "./content";

export const JOB_PLAN = "business_plan";
export const JOB_ASSETS = "business_assets";

export async function startBusinessPlan(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  brief: BusinessBrief,
) {
  if (kiosk.activity !== "BUSINESS") throw new ApiError(404, "NOT_FOUND", "ไม่พบกิจกรรมนี้");
  const session = await requireLiveSession(sessionId, kiosk);
  await assertWithinBudget(kiosk, JOB_PLAN);
  await assertGenerationsLeft(sessionId, kiosk, JOB_PLAN);

  const category = await db.businessCategory.findFirst({
    where: { id: brief.categoryId, enabled: true },
  });
  if (!category) throw new ApiError(400, "INVALID_INPUT", "ไม่พบประเภทธุรกิจนี้");

  await advanceStage(session.id, "ACTIVITY", "PROCESSING");
  return startJob(session.id, JOB_PLAN, { brief, categoryName: category.nameTh });
}

/** Images cost money, so they start only after the visitor approved the wording. */
export async function startBusinessAssets(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  review: BrandReview,
) {
  if (kiosk.activity !== "BUSINESS") throw new ApiError(404, "NOT_FOUND", "ไม่พบกิจกรรมนี้");
  const session = await requireLiveSession(sessionId, kiosk);
  await assertWithinBudget(kiosk, JOB_ASSETS);
  await assertGenerationsLeft(sessionId, kiosk, JOB_ASSETS);

  const planJob = await db.aiJob.findFirst({
    where: { sessionId, type: JOB_PLAN, status: "SUCCEEDED" },
    orderBy: { createdAt: "desc" },
  });
  const parsed = businessPlanSchema.safeParse(planJob?.output);
  if (!planJob || !parsed.success) {
    throw new ApiError(409, "PLAN_REQUIRED", "ยังไม่มีแผนธุรกิจ เริ่มจากขั้นแรกอีกครั้ง");
  }

  await advanceStage(session.id, "ACTIVITY", "PROCESSING");
  const categoryName = (planJob.input as { categoryName?: string } | null)?.categoryName ?? "";
  return startJob(session.id, JOB_ASSETS, {
    plan: { ...parsed.data, ...review },
    categoryName,
  });
}
