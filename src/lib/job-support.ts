import { randomUUID } from "node:crypto";
import type { AiUsageReport, GeneratedImage } from "./ai";
import { estimateJobCost } from "./cost-estimates";
import { db } from "./db";
import { saveStoredFile } from "./storage";

export function loadJob(aiJobId: string) {
  return db.aiJob.findUnique({
    where: { id: aiJobId },
    include: { session: { include: { kiosk: { include: { config: true } } } } },
  });
}

export type LoadedJob = NonNullable<Awaited<ReturnType<typeof loadJob>>>;

export async function recordUsage(job: LoadedJob, usage: AiUsageReport) {
  await db.aiUsage.create({
    data: {
      jobId: job.id,
      sessionId: job.sessionId,
      provider: usage.provider,
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      // A missing cost is counted at the estimate, never as free.
      costUsd: usage.costUsd ?? estimateJobCost(job.type),
      latencyMs: usage.latencyMs,
    },
  });
}

export function artifactExpiry(job: LoadedJob) {
  const hours = job.session.kiosk.config?.retentionHours ?? 24;
  return new Date(Date.now() + hours * 3_600_000);
}

function extensionFor(mimeType: string) {
  return mimeType === "image/jpeg" ? "jpg" : "png";
}

export async function saveGeneratedImage(job: LoadedJob, label: string, image: GeneratedImage) {
  const storagePath = `${job.sessionId}/${label}-${randomUUID()}.${extensionFor(image.mimeType)}`;
  await saveStoredFile(storagePath, image.data);
  return db.artifact.create({
    data: {
      sessionId: job.sessionId,
      jobId: job.id,
      kind: "IMAGE",
      label,
      mimeType: image.mimeType,
      storagePath,
      sizeBytes: image.data.length,
      expiresAt: artifactExpiry(job),
    },
  });
}

/**
 * Adds the share card to a finished job. The card is extra: the visitor already
 * has the paid result, so a card that fails to draw is logged and skipped, never
 * a reason to fail or retry the job. A retry does not draw a second card.
 */
export async function saveShareCard(job: LoadedJob, draw: () => Promise<Buffer>) {
  const existing = await db.artifact.findFirst({ where: { jobId: job.id, label: "card", deletedAt: null } });
  if (existing) return;
  try {
    await saveGeneratedImage(job, "card", { data: await draw(), mimeType: "image/jpeg" });
  } catch (error) {
    console.error(`Share card for job ${job.id} not made: ${error instanceof Error ? error.message : "unknown"}`);
  }
}
