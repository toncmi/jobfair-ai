import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as erasePost } from "@/app/api/artifacts/[token]/erase/route";
import { GET as privacyGet, PUT as privacyPut } from "@/app/api/admin/privacy/route";
import { POST as loginPost } from "@/app/api/admin/login/route";
import { GET as statusGet } from "@/app/api/kiosk/status/route";
import { hashPassword } from "@/lib/admin/password";
import { findDownloadBundle, hashDownloadToken } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { stationPrivacy } from "@/lib/privacy-settings";
import { redis } from "@/lib/redis";
import { resolveStoragePath } from "@/lib/storage";
import { call, kioskByCode, kioskCookie, resetAll } from "./helpers";

const PASSWORD = "correct horse battery";
let hash: string;

async function resetAdmin() {
  await db.$executeRawUnsafe(
    "TRUNCATE admin_users, admin_sessions, audit_logs, site_settings RESTART IDENTITY CASCADE",
  );
}

async function signIn(email: string, role: "OWNER" | "VIEWER") {
  await db.adminUser.create({ data: { email, name: "x", role, passwordHash: hash } });
  const response = await loginPost(call("/api/admin/login", { body: { email, password: PASSWORD }, ip: "10.0.0.9" }), undefined);
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0]!;
}

const tokenParams = (token: string) => ({ params: Promise.resolve({ token }) });

/** A finished interview visit with one stored file, an answer and a report, reachable by token. */
async function finishedVisit(token: string) {
  const kiosk = await kioskByCode("interview");
  const session = await db.session.create({
    data: { kioskId: kiosk.id, activity: "INTERVIEW", expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const job = await db.aiJob.create({
    data: { sessionId: session.id, type: "interview_report", status: "SUCCEEDED", input: { a: 1 }, output: { b: 2 } },
  });
  const relativePath = `test/${session.id}.pdf`;
  await mkdir(path.dirname(resolveStoragePath(relativePath)), { recursive: true });
  await writeFile(resolveStoragePath(relativePath), "pdf");
  await db.artifact.create({
    data: {
      sessionId: session.id,
      jobId: job.id,
      kind: "PDF",
      label: "report",
      mimeType: "application/pdf",
      storagePath: relativePath,
      downloadTokenHash: hashDownloadToken(token),
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  await db.interviewAnswer.create({
    data: { sessionId: session.id, position: 0, questionText: "q", transcript: "my answer" },
  });
  return { session, relativePath };
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
});
beforeEach(async () => {
  await resetAll();
  await resetAdmin();
});
afterAll(async () => {
  await resetAdmin();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
  redis().disconnect();
});

describe("privacy settings", () => {
  it("lets only an owner change who controls the data, and records the change", async () => {
    const viewer = await signIn("viewer@example.com", "VIEWER");
    const body = { controller: "บริษัท ตัวอย่าง จำกัด", contact: "privacy@example.com", dpo: "" };

    const denied = await privacyPut(call("/api/admin/privacy", { method: "PUT", cookie: viewer, body }), undefined);
    expect(denied.status).toBe(403);
    expect((await (await privacyGet(call("/api/admin/privacy", { cookie: viewer }), undefined)).json()).settings.controller).toBe("");

    const owner = await signIn("owner@example.com", "OWNER");
    const saved = await privacyPut(call("/api/admin/privacy", { method: "PUT", cookie: owner, body }), undefined);
    expect(saved.status).toBe(200);
    expect((await saved.json()).settings).toEqual(body);
    expect(await db.auditLog.count({ where: { action: "privacy.update" } })).toBe(1);
  });

  it("shows the controller and a QR to the full notice on every kiosk", async () => {
    await db.siteSetting.create({ data: { key: "privacy.controller", value: "ผู้จัดงานทดสอบ" } });
    const response = await statusGet(call("/api/kiosk/status", { cookie: await kioskCookie("photo") }), undefined);
    const status = await response.json();
    expect(status.privacy.controller).toBe("ผู้จัดงานทดสอบ");
    expect(status.privacy.qrSvg).toContain("<svg");
  });

  it("names the companies each station sends data to, from its model settings", async () => {
    const photo = (await stationPrivacy()).find((station) => station.code === "photo")!;
    expect(photo.providers).toEqual(expect.arrayContaining(["Google", "ElevenLabs", "Anthropic"]));

    const kiosk = await kioskByCode("photo");
    await db.kioskConfig.update({
      where: { kioskId: kiosk.id },
      data: { modelConfig: { image: "openai/gpt-image-2", text: "openai/gpt-5", transcribe: "openai/whisper" } },
    });
    expect((await stationPrivacy()).find((station) => station.code === "photo")!.providers).toEqual(["OpenAI"]);
  });
});

describe("visitor deletes their own result", () => {
  it("removes the files, answers and job data, and the link stops working", async () => {
    const token = "erase-token-1";
    const { session, relativePath } = await finishedVisit(token);

    const response = await erasePost(call(`/api/artifacts/${token}/erase`, { method: "POST" }), tokenParams(token));
    expect(response.status).toBe(200);

    expect(existsSync(resolveStoragePath(relativePath))).toBe(false);
    expect(await findDownloadBundle(token)).toBeNull();
    expect(await db.interviewAnswer.count({ where: { sessionId: session.id } })).toBe(0);
    const job = await db.aiJob.findFirstOrThrow({ where: { sessionId: session.id } });
    expect(job.input).toBeNull();
    expect(job.output).toBeNull();
    expect(await db.auditLog.count({ where: { action: "visitor.erase", targetId: session.id } })).toBe(1);

    const again = await erasePost(call(`/api/artifacts/${token}/erase`, { method: "POST" }), tokenParams(token));
    expect(again.status).toBe(404);
  });

  it("refuses a request from another site and an unknown token", async () => {
    const token = "erase-token-2";
    const { relativePath } = await finishedVisit(token);

    const foreign = await erasePost(
      call(`/api/artifacts/${token}/erase`, { method: "POST", origin: "https://evil.example" }),
      tokenParams(token),
    );
    expect(foreign.status).toBe(403);
    expect(existsSync(resolveStoragePath(relativePath))).toBe(true);

    const unknown = await erasePost(call("/api/artifacts/nope/erase", { method: "POST" }), tokenParams("nope"));
    expect(unknown.status).toBe(404);
  });
});
