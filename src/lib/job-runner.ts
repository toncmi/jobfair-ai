import { Prisma } from "../generated/prisma/client";
import { aiProvider, AiError, type AiProvider } from "./ai";
import { runAssets, runPlan } from "./business/worker";
import { JOB_ASSETS, JOB_PLAN } from "./business/service";
import { db } from "./db";
import { JOB_SCRIPT, JOB_VIDEO } from "./human/service";
import { runScript, runVideo, type VideoRunOptions } from "./human/worker";
import { JOB_QUESTIONS, JOB_REPORT, JOB_TRANSCRIBE } from "./interview/service";
import { runQuestions, runReport, runTranscribe } from "./interview/worker";
import { loadJob, type LoadedJob } from "./job-support";
import { purgeEndedSessionSources } from "./maintenance";
import { JOB_PORTRAIT } from "./photo/service";
import { runPortrait } from "./photo/worker";
import { advanceStage } from "./sessions";
import { deleteStoredFile } from "./storage";

interface JobHandler {
  run: (job: LoadedJob, provider: AiProvider) => Promise<unknown>;
  /** Where the session goes when this job succeeds. None: the job does not change stage. */
  nextStage?: "ACTIVITY" | "RESULT";
}

const HANDLERS: Record<string, JobHandler> = {
  [JOB_PLAN]: { run: runPlan, nextStage: "ACTIVITY" },
  [JOB_ASSETS]: { run: runAssets, nextStage: "RESULT" },
  [JOB_PORTRAIT]: { run: runPortrait, nextStage: "RESULT" },
  [JOB_QUESTIONS]: { run: runQuestions, nextStage: "ACTIVITY" },
  // Runs while the visitor is answering, so the session stays where it is.
  [JOB_TRANSCRIBE]: { run: runTranscribe },
  [JOB_REPORT]: { run: runReport, nextStage: "RESULT" },
  [JOB_SCRIPT]: { run: runScript, nextStage: "ACTIVITY" },
  // The kiosk has already moved on to the QR code, and usually to the next visitor.
  [JOB_VIDEO]: { run: runVideo },
};

/** A session that already ended simply stays ended. The job's own result remains. */
async function moveSession(sessionId: string, to: "ACTIVITY" | "RESULT") {
  await advanceStage(sessionId, "PROCESSING", to).catch(() => undefined);
}

async function removeJobFiles(jobId: string) {
  const artifacts = await db.artifact.findMany({ where: { jobId, deletedAt: null } });
  for (const artifact of artifacts) {
    await deleteStoredFile(artifact.storagePath).catch(() => undefined);
    await db.artifact.update({
      where: { id: artifact.id },
      data: { deletedAt: new Date(), downloadTokenHash: null },
    });
  }
}

/**
 * Runs one attempt. Throwing asks BullMQ to retry; a job is marked failed only
 * when no attempts remain, so the kiosk does not flash an error mid-retry.
 */
export async function runAiJob(
  aiJobId: string,
  attempt: { number: number; isLast: boolean },
  provider: AiProvider = aiProvider(),
  /** Tests shorten the video polling interval; production uses the defaults. */
  videoOptions?: VideoRunOptions,
) {
  const job = await loadJob(aiJobId);
  if (!job || job.status === "SUCCEEDED" || job.status === "CANCELLED") return;

  await db.aiJob.update({
    where: { id: job.id },
    data: { status: "RUNNING", attempts: attempt.number, startedAt: job.startedAt ?? new Date() },
  });

  const handler = HANDLERS[job.type];
  try {
    if (!handler) throw new Error(`Unknown AI job type: ${job.type}`);
    const output =
      job.type === JOB_VIDEO
        ? await runVideo(job, provider, videoOptions)
        : await handler.run(job, provider);

    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "SUCCEEDED",
        output: output as Prisma.InputJsonValue,
        errorCode: null,
        finishedAt: new Date(),
      },
    });
    if (handler.nextStage) await moveSession(job.sessionId, handler.nextStage);
  } catch (error) {
    const retryable = error instanceof AiError ? error.retryable : false;
    if (retryable && !attempt.isLast) throw error;

    const errorCode = error instanceof AiError ? error.code : "INTERNAL_ERROR";
    await db.aiJob.update({
      where: { id: job.id },
      data: { status: "FAILED", errorCode, finishedAt: new Date() },
    });
    await moveSession(job.sessionId, "ACTIVITY");
    // Files from a failed job are of no use to anyone, so they go immediately.
    await removeJobFiles(job.id);
    console.error(`AI job ${job.id} failed: ${error instanceof Error ? error.message : "unknown"}`);
  }

  // If the visitor left while this ran, their original photo can go now.
  await purgeEndedSessionSources().catch(() => undefined);
}
