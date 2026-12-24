import { Prisma } from "../generated/prisma/client";
import { db } from "./db";
import { deleteStoredFile } from "./storage";

const BATCH_SIZE = 200;

/** Closes sessions whose kiosk went away without ending them. */
export async function expireStaleSessions(now = new Date()) {
  const { count } = await db.session.updateMany({
    where: { endedAt: null, expiresAt: { lte: now } },
    data: { endedAt: now, endReason: "TIMEOUT" },
  });
  return count;
}

/**
 * Deletes expired files, then marks their rows. A file that fails to delete
 * keeps its row unmarked and is retried on the next run.
 */
export async function purgeExpiredArtifacts(now = new Date()) {
  // Retention may have been lowered since a file was made: the current setting wins.
  const configs = await db.kioskConfig.findMany({ select: { kioskId: true, retentionHours: true } });
  for (const { kioskId, retentionHours } of configs) {
    await db.artifact.updateMany({
      where: {
        deletedAt: null,
        expiresAt: { gt: now },
        createdAt: { lte: new Date(now.getTime() - retentionHours * 3_600_000) },
        session: { kioskId },
      },
      data: { expiresAt: now },
    });
  }

  const expired = await db.artifact.findMany({
    where: { deletedAt: null, expiresAt: { lte: now } },
    select: { id: true, storagePath: true },
    take: BATCH_SIZE,
  });

  let deleted = 0;
  let failed = 0;
  for (const artifact of expired) {
    try {
      await deleteStoredFile(artifact.storagePath);
      await db.artifact.update({
        where: { id: artifact.id },
        data: { deletedAt: now, downloadTokenHash: null },
      });
      deleted += 1;
    } catch (error) {
      failed += 1;
      console.error(
        `Could not delete artifact ${artifact.id}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return { deleted, failed };
}

/**
 * Deletes original photos and voice recordings once their session has ended. A
 * file stays only while a job still needs it: the job's finish calls this again.
 */
export async function purgeEndedSessionSources() {
  const sources = await db.artifact.findMany({
    where: {
      label: { in: ["source", "voice"] },
      deletedAt: null,
      session: {
        endedAt: { not: null },
        jobs: { none: { status: { in: ["PENDING", "RUNNING"] } } },
      },
    },
    select: { id: true, storagePath: true },
    take: BATCH_SIZE,
  });

  let deleted = 0;
  for (const source of sources) {
    try {
      await deleteStoredFile(source.storagePath);
      await db.artifact.update({ where: { id: source.id }, data: { deletedAt: new Date() } });
      deleted += 1;
    } catch (error) {
      console.error(
        `Could not delete source photo ${source.id}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return deleted;
}

/** Removes visitor content past each kiosk's retention period. */
export async function purgeSessionContent(now = new Date()) {
  const configs = await db.kioskConfig.findMany({
    select: { kioskId: true, retentionHours: true },
  });

  let answers = 0;
  let reports = 0;
  let jobInputs = 0;
  for (const { kioskId, retentionHours } of configs) {
    const cutoff = new Date(now.getTime() - retentionHours * 3_600_000);
    const expired = { kioskId, createdAt: { lte: cutoff } };

    answers += (await db.interviewAnswer.deleteMany({ where: { session: expired } })).count;
    reports += (await db.interviewReport.deleteMany({ where: { session: expired } })).count;
    jobInputs += (
      await db.aiJob.updateMany({
        where: {
          session: expired,
          OR: [
            { NOT: { input: { equals: Prisma.DbNull } } },
            { NOT: { output: { equals: Prisma.DbNull } } },
          ],
        },
        data: { input: Prisma.DbNull, output: Prisma.DbNull },
      })
    ).count;
  }
  return { answers, reports, jobInputs };
}

/**
 * The visitor's own "delete now": every file and stored answer of one visit.
 * A file that fails to delete keeps its row with an expiry of now, so the next
 * cleanup run retries it; the visitor's link stops working either way.
 */
export async function eraseSession(sessionId: string, now = new Date()) {
  const artifacts = await db.artifact.findMany({
    where: { sessionId, deletedAt: null },
    select: { id: true, storagePath: true },
  });
  await db.artifact.updateMany({
    where: { sessionId, deletedAt: null },
    data: { expiresAt: now, downloadTokenHash: null },
  });
  let files = 0;
  for (const artifact of artifacts) {
    try {
      await deleteStoredFile(artifact.storagePath);
      await db.artifact.update({ where: { id: artifact.id }, data: { deletedAt: now } });
      files += 1;
    } catch (error) {
      console.error(`Could not erase artifact ${artifact.id}:`, error instanceof Error ? error.message : error);
    }
  }
  await db.interviewAnswer.deleteMany({ where: { sessionId } });
  await db.interviewReport.deleteMany({ where: { sessionId } });
  await db.aiJob.updateMany({
    where: { sessionId },
    data: { input: Prisma.DbNull, output: Prisma.DbNull, downloadTokenHash: null },
  });
  return { files, failed: artifacts.length - files };
}
