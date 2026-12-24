import "dotenv/config";
import { Queue, Worker } from "bullmq";
import { db } from "../lib/db";
import { runAiJob } from "../lib/job-runner";
import {
  expireStaleSessions,
  purgeEndedSessionSources,
  purgeExpiredArtifacts,
  purgeSessionContent,
} from "../lib/maintenance";
import { AI_QUEUE } from "../lib/queues";
import { bullConnection, redis, WORKER_HEARTBEAT_KEY } from "../lib/redis";

const MAINTENANCE_QUEUE = "maintenance";
const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_TTL_SECONDS = 45;
/** Matches the four kiosks. Jobs mostly wait on the AI service, not on local CPU. */
const AI_CONCURRENCY = 4;

const SCHEDULES = [
  { id: "expire-sessions", everyMs: 60_000 },
  { id: "purge-retention", everyMs: 15 * 60_000 },
] as const;

async function runMaintenance(name: string) {
  switch (name) {
    case "expire-sessions":
      return {
        expired: await expireStaleSessions(),
        sourcePhotosDeleted: await purgeEndedSessionSources(),
      };
    case "purge-retention":
      return {
        artifacts: await purgeExpiredArtifacts(),
        content: await purgeSessionContent(),
      };
    default:
      throw new Error(`Unknown job: ${name}`);
  }
}

async function main() {
  const connection = bullConnection();
  const queue = new Queue(MAINTENANCE_QUEUE, { connection });

  for (const schedule of SCHEDULES) {
    await queue.upsertJobScheduler(
      schedule.id,
      { every: schedule.everyMs },
      {
        name: schedule.id,
        opts: { removeOnComplete: 50, removeOnFail: 200 },
      },
    );
  }

  const maintenance = new Worker(MAINTENANCE_QUEUE, (job) => runMaintenance(job.name), {
    connection,
    concurrency: 1,
  });
  maintenance.on("completed", (job, result) => {
    console.log(`${job.name} completed`, JSON.stringify(result));
  });
  maintenance.on("failed", (job, error) => {
    console.error(`${job?.name ?? "job"} failed: ${error.message}`);
  });

  const ai = new Worker(
    AI_QUEUE,
    async (job) => {
      const attempts = job.opts.attempts ?? 1;
      const number = job.attemptsMade + 1;
      await runAiJob(job.data.aiJobId as string, { number, isLast: number >= attempts });
    },
    { connection, concurrency: AI_CONCURRENCY },
  );
  ai.on("failed", (job, error) => {
    console.warn(`AI job ${job?.data?.aiJobId ?? "?"} will retry: ${error.message}`);
  });

  const beat = () =>
    redis()
      .set(WORKER_HEARTBEAT_KEY, new Date().toISOString(), "EX", HEARTBEAT_TTL_SECONDS)
      .catch((error: Error) => console.error(`Heartbeat failed: ${error.message}`));
  await beat();
  const heartbeat = setInterval(beat, HEARTBEAT_INTERVAL_MS);

  const shutdown = async () => {
    clearInterval(heartbeat);
    await Promise.all([maintenance.close(), ai.close()]);
    await queue.close();
    await db.$disconnect();
    redis().disconnect();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  console.log("Worker started");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
