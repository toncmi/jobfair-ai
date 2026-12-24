import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { db } from "@/lib/db";
import {
  expireStaleSessions,
  purgeExpiredArtifacts,
  purgeSessionContent,
} from "@/lib/maintenance";
import { redis, WORKER_HEARTBEAT_KEY } from "@/lib/redis";
import { resolveStoragePath } from "@/lib/storage";
import { kioskByCode, resetAll } from "./helpers";

const HOUR = 3_600_000;

async function makeSession(overrides: { createdAt?: Date; expiresAt?: Date } = {}) {
  const kiosk = await kioskByCode("interview");
  return db.session.create({
    data: {
      kioskId: kiosk.id,
      activity: "INTERVIEW",
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + HOUR),
      createdAt: overrides.createdAt,
    },
  });
}

async function makeArtifact(sessionId: string, relativePath: string, expiresAt: Date) {
  return db.artifact.create({
    data: {
      sessionId,
      kind: "PDF",
      mimeType: "application/pdf",
      storagePath: relativePath,
      downloadTokenHash: `hash-${relativePath}`,
      expiresAt,
    },
  });
}

beforeEach(async () => {
  await resetAll();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
});
afterAll(async () => {
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
  redis().disconnect();
});

describe("expireStaleSessions", () => {
  it("closes only sessions past their expiry", async () => {
    const stale = await makeSession({ expiresAt: new Date(Date.now() - 1000) });
    const live = await makeSession();

    expect(await expireStaleSessions()).toBe(1);
    expect((await db.session.findUniqueOrThrow({ where: { id: stale.id } })).endReason).toBe("TIMEOUT");
    expect((await db.session.findUniqueOrThrow({ where: { id: live.id } })).endedAt).toBeNull();
  });
});

describe("purgeExpiredArtifacts", () => {
  it("deletes the file and the download token, and keeps unexpired files", async () => {
    const session = await makeSession();
    const oldFile = resolveStoragePath("old.pdf");
    const newFile = resolveStoragePath("new.pdf");
    await mkdir(path.dirname(oldFile), { recursive: true });
    await writeFile(oldFile, "old");
    await writeFile(newFile, "new");

    const expired = await makeArtifact(session.id, "old.pdf", new Date(Date.now() - 1000));
    const current = await makeArtifact(session.id, "new.pdf", new Date(Date.now() + HOUR));

    expect(await purgeExpiredArtifacts()).toEqual({ deleted: 1, failed: 0 });
    expect(existsSync(oldFile)).toBe(false);
    expect(existsSync(newFile)).toBe(true);

    const purged = await db.artifact.findUniqueOrThrow({ where: { id: expired.id } });
    expect(purged.deletedAt).not.toBeNull();
    expect(purged.downloadTokenHash).toBeNull();
    expect((await db.artifact.findUniqueOrThrow({ where: { id: current.id } })).deletedAt).toBeNull();
  });

  it("treats an already missing file as deleted", async () => {
    const session = await makeSession();
    await makeArtifact(session.id, "gone.pdf", new Date(Date.now() - 1000));
    expect(await purgeExpiredArtifacts()).toEqual({ deleted: 1, failed: 0 });
  });

  it("refuses a path outside storage and retries it next run", async () => {
    const session = await makeSession();
    const bad = await makeArtifact(session.id, "../../package.json", new Date(Date.now() - 1000));

    expect(await purgeExpiredArtifacts()).toEqual({ deleted: 0, failed: 1 });
    expect(existsSync(path.resolve("package.json"))).toBe(true);
    expect((await db.artifact.findUniqueOrThrow({ where: { id: bad.id } })).deletedAt).toBeNull();
  });
});

describe("purgeSessionContent", () => {
  it("removes visitor content past retention and keeps recent content", async () => {
    const old = await makeSession({ createdAt: new Date(Date.now() - 25 * HOUR) });
    const recent = await makeSession();

    for (const session of [old, recent]) {
      await db.interviewAnswer.create({
        data: { sessionId: session.id, questionText: "q", position: 1, transcript: "คำตอบ" },
      });
      await db.interviewReport.create({
        data: { sessionId: session.id, scores: {}, strengths: [], improve: [], examples: [] },
      });
      await db.aiJob.create({ data: { sessionId: session.id, type: "x", input: { a: 1 } } });
    }

    expect(await purgeSessionContent()).toEqual({ answers: 1, reports: 1, jobInputs: 1 });
    expect(await db.interviewAnswer.count({ where: { sessionId: old.id } })).toBe(0);
    expect(await db.interviewAnswer.count({ where: { sessionId: recent.id } })).toBe(1);
    const oldJob = await db.aiJob.findFirstOrThrow({ where: { sessionId: old.id } });
    const recentJob = await db.aiJob.findFirstOrThrow({ where: { sessionId: recent.id } });
    expect(oldJob.input).toBeNull();
    expect(recentJob.input).toEqual({ a: 1 });
  });

  it("follows the kiosk's retention setting", async () => {
    const kiosk = await kioskByCode("interview");
    await db.kioskConfig.update({ where: { kioskId: kiosk.id }, data: { retentionHours: 48 } });
    const session = await makeSession({ createdAt: new Date(Date.now() - 25 * HOUR) });
    await db.interviewAnswer.create({
      data: { sessionId: session.id, questionText: "q", position: 1 },
    });

    expect((await purgeSessionContent()).answers).toBe(0);
  });
});

describe("GET /api/health", () => {
  it("reports degraded without a worker, ok with one, and no connection details", async () => {
    const degraded = await healthGet();
    const body = await degraded.text();
    expect(degraded.status).toBe(200);
    expect(JSON.parse(body)).toEqual({
      status: "degraded",
      checks: { database: true, redis: true, worker: false },
    });
    expect(body).not.toContain("postgresql");

    await redis().set(WORKER_HEARTBEAT_KEY, "now", "EX", 30);
    expect(await (await healthGet()).json()).toMatchObject({ status: "ok" });
  });
});
