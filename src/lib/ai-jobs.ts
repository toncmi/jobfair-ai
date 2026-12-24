import {redis} from "./redis";
import { ApiError } from "./api";
import { estimateJobCost } from "./cost-estimates";
import { db } from "./db";
import { env } from "./env";
import type { AuthenticatedKiosk } from "./kiosk-auth";
import { enqueueAiJob } from "./queues";
import { enforceRateLimit } from "./rate-limit";
import { advanceStage } from "./sessions";

/**
 * Called before every paid job. Caps how fast one kiosk can start paid work, and
 * refuses it once spending, plus the estimated cost of work still running and of
 * this job, would reach the kiosk's budget.
 */
export async function assertWithinBudget(kiosk: AuthenticatedKiosk, type: string) {
  if(await redis().get("ops:pause-paid")==="1")throw new ApiError(429,"BUDGET_EXCEEDED","เจ้าหน้าที่พักการใช้บริการที่มีค่าใช้จ่าย");
  const limits = env();
  await enforceRateLimit(`paid:${kiosk.id}`, limits.PAID_JOBS_PER_KIOSK_PER_5_MIN, 5 * 60_000);
  if (type === "human_video") {
    await enforceRateLimit(`video:${kiosk.id}`, limits.VIDEOS_PER_KIOSK_PER_10_MIN, 10 * 60_000);
  }

  const limit = kiosk.config.budgetLimitUsd;
  if (limit === null) return;
  const [{ _sum }, running] = await Promise.all([
    db.aiUsage.aggregate({ where: { session: { kioskId: kiosk.id } }, _sum: { costUsd: true } }),
    db.aiJob.findMany({
      where: { status: { in: ["PENDING", "RUNNING"] }, session: { kioskId: kiosk.id } },
      select: { type: true },
    }),
  ]);
  const reserved = running.reduce((sum, job) => sum + estimateJobCost(job.type), estimateJobCost(type));
  if (Number(_sum.costUsd ?? 0) + reserved > Number(limit)) {
    throw new ApiError(409, "BUDGET_EXCEEDED", "กิจกรรมนี้ใช้งบที่ตั้งไว้ครบแล้ว แจ้งเจ้าหน้าที่");
  }
}

export async function assertGenerationsLeft(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  type: string,
) {
  const used = await db.aiJob.count({ where: { sessionId, type } });
  if (used >= kiosk.config.maxGenerationsPerSession) {
    throw new ApiError(429, "GENERATION_LIMIT_REACHED", "ครบจำนวนครั้งที่สร้างได้แล้ว");
  }
}

export async function startJob(sessionId: string, type: string, input: object) {
  const job = await db.aiJob.create({ data: { sessionId, type, input } });
  try {
    await enqueueAiJob(job.id);
  } catch (error) {
    await db.aiJob.update({
      where: { id: job.id },
      data: { status: "FAILED", errorCode: "QUEUE_UNAVAILABLE", finishedAt: new Date() },
    });
    await advanceStage(sessionId, "PROCESSING", "ACTIVITY").catch(() => undefined);
    console.error("Could not queue AI job:", error instanceof Error ? error.message : error);
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "ระบบไม่พร้อมใช้งานชั่วคราว ลองใหม่อีกครั้ง");
  }
  return job;
}

/** Job status for the kiosk that owns it. */
export async function getJobForKiosk(jobId: string, kiosk: AuthenticatedKiosk) {
  const job = await db.aiJob.findUnique({
    where: { id: jobId },
    include: {
      session: { select: { kioskId: true, endedAt: true } },
      artifacts: {
        where: { deletedAt: null },
        select: { id: true, label: true, mimeType: true },
      },
    },
  });
  // An ended session's result is never shown again, even on the same kiosk.
  if (!job || job.session.kioskId !== kiosk.id || job.session.endedAt) {
    throw new ApiError(404, "JOB_NOT_FOUND", "ไม่พบงานนี้");
  }
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    errorCode: job.errorCode,
    output: job.status === "SUCCEEDED" ? job.output : null,
    artifacts: job.artifacts,
  };
}
