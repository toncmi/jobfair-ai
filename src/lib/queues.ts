import { Queue } from "bullmq";
import { bullConnection } from "./redis";

export const AI_QUEUE = "ai";

const holder = globalThis as unknown as { aiQueue?: Queue };

function queue() {
  holder.aiQueue ??= new Queue(AI_QUEUE, { connection: bullConnection() });
  return holder.aiQueue;
}

/** Queue depth and connected workers, for the admin dashboard. Null when Redis is unreachable. */
export async function aiQueueStats() {
  try {
    const counts = await queue().getJobCounts("waiting", "active", "delayed", "failed");
    const workers = await queue().getWorkersCount();
    return { ...counts, workers };
  } catch (error) {
    console.error("Queue stats unavailable:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The AI job row is the source of truth. The queue entry only carries its id. */
export async function enqueueAiJob(aiJobId: string) {
  await queue().add(
    "run",
    { aiJobId },
    {
      jobId: aiJobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 3000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  );
}
