import { statfs } from "node:fs/promises";
import path from "node:path";
import { db } from "../db";
import { env } from "../env";
import { aiQueueStats } from "../queues";
import { MAIN_JOB } from "./labels";

/** Kiosks report every 15 seconds. Three missed reports means it is not responding. */
const OFFLINE_AFTER_MS = 45_000;
/** Thailand has no daylight saving time. */
const BANGKOK_OFFSET_MS = 7 * 3_600_000;

export type DashboardRange = "today" | "all";

export function rangeStart(range: DashboardRange, now = new Date()) {
  if (range === "all") return new Date(0);
  const local = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - BANGKOK_OFFSET_MS);
}

type KioskStatRow = { kiosk_id: string; value: number | string | null };

function byKiosk(rows: KioskStatRow[]) {
  return new Map(rows.map((row) => [row.kiosk_id, Number(row.value ?? 0)]));
}

async function diskSpace() {
  try {
    const stats = await statfs(path.resolve(env().STORAGE_DIR));
    return { freeBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize };
  } catch {
    return null;
  }
}

export async function dashboard(range: DashboardRange, now = new Date()) {
  const since = rangeStart(range, now);

  const kiosks = await db.kiosk.findMany({
    orderBy: { stationNumber: "asc" },
    include: { config: true },
  });

  const [visitors, succeeded, failed, avgSeconds, cost, totalCost] = await Promise.all([
    db.$queryRaw<KioskStatRow[]>`
      SELECT s.kiosk_id, COUNT(DISTINCT s.id)::int AS value
      FROM sessions s JOIN consent_records c ON c.session_id = s.id AND c.accepted
      WHERE s.created_at >= ${since} GROUP BY s.kiosk_id`,
    db.$queryRaw<KioskStatRow[]>`
      SELECT s.kiosk_id, COUNT(*)::int AS value FROM ai_jobs j JOIN sessions s ON s.id = j.session_id
      WHERE j.status = 'SUCCEEDED' AND j.created_at >= ${since} GROUP BY s.kiosk_id`,
    db.$queryRaw<KioskStatRow[]>`
      SELECT s.kiosk_id, COUNT(*)::int AS value FROM ai_jobs j JOIN sessions s ON s.id = j.session_id
      WHERE j.status = 'FAILED' AND j.created_at >= ${since} GROUP BY s.kiosk_id`,
    db.$queryRaw<KioskStatRow[]>`
      SELECT s.kiosk_id, AVG(EXTRACT(EPOCH FROM (j.finished_at - j.started_at)))::float AS value
      FROM ai_jobs j JOIN sessions s ON s.id = j.session_id
      WHERE j.status = 'SUCCEEDED' AND j.started_at IS NOT NULL AND j.finished_at IS NOT NULL
        AND j.created_at >= ${since}
        AND j.type = CASE s.activity::text
          WHEN 'PHOTO' THEN ${MAIN_JOB.PHOTO} WHEN 'BUSINESS' THEN ${MAIN_JOB.BUSINESS}
          WHEN 'INTERVIEW' THEN ${MAIN_JOB.INTERVIEW} ELSE ${MAIN_JOB.HUMAN} END
      GROUP BY s.kiosk_id`,
    db.$queryRaw<KioskStatRow[]>`
      SELECT s.kiosk_id, SUM(u.cost_usd)::float AS value FROM ai_usage u JOIN sessions s ON s.id = u.session_id
      WHERE u.created_at >= ${since} GROUP BY s.kiosk_id`,
    // The budget limit applies to everything a kiosk has ever spent.
    db.$queryRaw<KioskStatRow[]>`
      SELECT s.kiosk_id, SUM(u.cost_usd)::float AS value FROM ai_usage u JOIN sessions s ON s.id = u.session_id
      GROUP BY s.kiosk_id`,
  ]);

  const maps = {
    visitors: byKiosk(visitors),
    succeeded: byKiosk(succeeded),
    failed: byKiosk(failed),
    avgSeconds: byKiosk(avgSeconds),
    cost: byKiosk(cost),
    totalCost: byKiosk(totalCost),
  };

  const stations = kiosks.map((kiosk) => {
    const lastSeenAt = kiosk.lastSeenAt;
    const limit = kiosk.config?.budgetLimitUsd;
    return {
      code: kiosk.code,
      name: kiosk.name,
      stationNumber: kiosk.stationNumber,
      activity: kiosk.activity,
      enabled: kiosk.config?.enabled ?? false,
      registered: kiosk.keyHash !== null,
      lastSeenAt: lastSeenAt?.toISOString() ?? null,
      responding: lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() <= OFFLINE_AFTER_MS,
      visitors: maps.visitors.get(kiosk.id) ?? 0,
      succeeded: maps.succeeded.get(kiosk.id) ?? 0,
      failed: maps.failed.get(kiosk.id) ?? 0,
      avgSeconds: maps.avgSeconds.has(kiosk.id) ? Math.round(maps.avgSeconds.get(kiosk.id)!) : null,
      costUsd: maps.cost.get(kiosk.id) ?? 0,
      spentUsd: maps.totalCost.get(kiosk.id) ?? 0,
      budgetLimitUsd: limit === null || limit === undefined ? null : Number(limit),
    };
  });

  const [pending, running, failedJobs, storedBytes, disk, queue, recent] = await Promise.all([
    db.aiJob.count({ where: { status: "PENDING" } }),
    db.aiJob.count({ where: { status: "RUNNING" } }),
    db.aiJob.count({ where: { status: "FAILED", createdAt: { gte: since } } }),
    db.artifact.aggregate({ where: { deletedAt: null }, _sum: { sizeBytes: true } }),
    diskSpace(),
    aiQueueStats(),
    db.aiJob.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        type: true,
        status: true,
        errorCode: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        session: { select: { kiosk: { select: { stationNumber: true, activity: true } } } },
        usage: { select: { costUsd: true } },
      },
    }),
  ]);

  return {
    range,
    since: since.toISOString(),
    generatedAt: now.toISOString(),
    stations,
    jobs: { pending, running, failed: failedJobs, queue },
    storage: {
      storedBytes: Number(storedBytes._sum.sizeBytes ?? 0),
      freeBytes: disk?.freeBytes ?? null,
      totalBytes: disk?.totalBytes ?? null,
      retentionHours: kiosks[0]?.config?.retentionHours ?? null,
    },
    recent: recent.map((job) => ({
      id: job.id,
      type: job.type,
      status: job.status,
      errorCode: job.errorCode,
      createdAt: job.createdAt.toISOString(),
      seconds:
        job.startedAt && job.finishedAt
          ? Math.round((job.finishedAt.getTime() - job.startedAt.getTime()) / 1000)
          : null,
      stationNumber: job.session.kiosk.stationNumber,
      activity: job.session.kiosk.activity,
      costUsd: job.usage.reduce((sum, item) => sum + Number(item.costUsd), 0),
    })),
  };
}

export type Dashboard = Awaited<ReturnType<typeof dashboard>>;
