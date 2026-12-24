import { json } from "@/lib/api";
import { db } from "@/lib/db";
import { redis, WORKER_HEARTBEAT_KEY } from "@/lib/redis";

export const dynamic = "force-dynamic";

const TIMEOUT_MS = 2000;

async function check(probe: () => Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      probe().then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Public, so it reports only up or down and never connection details. */
export async function GET() {
  const [database, cache, worker] = await Promise.all([
    check(() => db.$queryRaw`SELECT 1`),
    check(() => redis().ping()),
    check(async () => {
      if (!(await redis().exists(WORKER_HEARTBEAT_KEY))) throw new Error("no heartbeat");
    }),
  ]);

  const healthy = database && cache;
  return json(
    {
      status: !healthy ? "down" : worker ? "ok" : "degraded",
      checks: { database, redis: cache, worker },
    },
    healthy ? 200 : 503,
  );
}
