import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as auditGet } from "@/app/api/admin/audit/route";
import { DELETE as contentDelete, PUT as contentPut } from "@/app/api/admin/content/[resource]/[id]/route";
import { GET as contentGet, POST as contentPost } from "@/app/api/admin/content/[resource]/route";
import { GET as dashboardGet } from "@/app/api/admin/dashboard/route";
import { POST as loginPost } from "@/app/api/admin/login/route";
import { POST as logoutPost } from "@/app/api/admin/logout/route";
import { GET as meGet } from "@/app/api/admin/me/route";
import { PUT as stationPut } from "@/app/api/admin/stations/[code]/route";
import { PATCH as userPatch } from "@/app/api/admin/users/[id]/route";
import { GET as usersGet, POST as usersPost } from "@/app/api/admin/users/route";
import { POST as startPost } from "@/app/api/interview/start/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { rangeStart } from "@/lib/admin/dashboard";
import { hashPassword, verifyPassword } from "@/lib/admin/password";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { db } from "@/lib/db";
import { runAiJob } from "@/lib/job-runner";
import { chatReply, FakeOpenRouter } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll } from "./helpers";

const fake = new FakeOpenRouter();
const PASSWORD = "correct horse battery";
const STATION = {
  enabled: true,
  maxGenerationsPerSession: 3,
  idleSeconds: 90,
  warningSeconds: 20,
  retentionHours: 24,
  budgetLimitUsd: 20,
  models: { text: "", image: "", transcribe: "", evaluate: "", video: "" },
};
const CAREER = {
  nameTh: "นักบินอวกาศ",
  description: "สำรวจอวกาศ",
  skills: ["ฟิสิกส์"],
  promptHint: "an astronaut in a space suit",
  sortOrder: 20,
  enabled: true,
};

let hash: string;

async function resetAdmin() {
  await db.$executeRawUnsafe(
    "TRUNCATE admin_users, admin_sessions, audit_logs, career_categories, interview_questions, avatar_presets RESTART IDENTITY CASCADE",
  );
}

async function account(email: string, role: "OWNER" | "OPERATOR" | "VIEWER", disabled = false) {
  return db.adminUser.create({ data: { email, name: email.split("@")[0]!, role, passwordHash: hash, disabled } });
}

function login(email: string, password = PASSWORD, ip = "10.0.0.1") {
  return loginPost(call("/api/admin/login", { body: { email, password }, ip }), undefined);
}

async function signIn(email: string) {
  const response = await login(email);
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie") ?? "";
  expect(cookie).toContain("HttpOnly");
  expect(cookie.toLowerCase()).toContain("samesite=strict");
  return cookie.split(";")[0]!;
}

function codeParams(code: string) {
  return { params: Promise.resolve({ code }) };
}

function resource(name: string, id?: string) {
  return { params: Promise.resolve({ resource: name, id: id ?? "" }) };
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  await fake.start();
});

beforeEach(async () => {
  fake.reset();
  await resetAll();
  await resetAdmin();
});

afterAll(async () => {
  await resetAdmin();
  await fake.stop();
  await db.$disconnect();
});

describe("passwords", () => {
  it("never stores the password and rejects a wrong one", async () => {
    const stored = await hashPassword("secret password 1");
    expect(stored).not.toContain("secret");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("secret password 1", stored)).toBe(true);
    expect(await verifyPassword("secret password 2", stored)).toBe(false);
    expect(await hashPassword("secret password 1")).not.toBe(stored);
  });
});

describe("signing in", () => {
  it("gives the same answer for a wrong password and an unknown account", async () => {
    await account("owner@test.th", "OWNER");
    const wrong = await login("owner@test.th", "nope");
    const unknown = await login("nobody@test.th", "nope");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it("locks an account after five wrong passwords, even with the right one", async () => {
    await account("owner@test.th", "OWNER");
    for (let i = 0; i < 5; i += 1) expect((await login("owner@test.th", "nope")).status).toBe(401);
    const locked = await login("owner@test.th");
    expect(locked.status).toBe(423);
    const audit = await db.auditLog.findFirst({ where: { action: "admin.locked" } });
    expect(audit).not.toBeNull();
  });

  it("refuses a disabled account", async () => {
    await account("old@test.th", "OWNER", true);
    expect((await login("old@test.th")).status).toBe(401);
  });

  it("limits attempts from one address", async () => {
    await account("owner@test.th", "OWNER");
    let last = 0;
    for (let i = 0; i < 21; i += 1) {
      last = (await login(`guess${i}@test.th`, "nope", "10.9.9.9")).status;
    }
    expect(last).toBe(429);
  });

  it("ends the session on sign-out", async () => {
    await account("owner@test.th", "OWNER");
    const cookie = await signIn("owner@test.th");
    expect((await meGet(call("/api/admin/me", { cookie }), undefined)).status).toBe(200);
    await logoutPost(call("/api/admin/logout", { cookie, body: {} }), undefined);
    expect((await meGet(call("/api/admin/me", { cookie }), undefined)).status).toBe(401);
  });

  it("stores only a hash of the session token", async () => {
    await account("owner@test.th", "OWNER");
    const cookie = await signIn("owner@test.th");
    const token = cookie.split("=")[1]!;
    const session = await db.adminSession.findFirstOrThrow();
    expect(session.tokenHash).not.toBe(token);
  });
});

describe("access", () => {
  it("refuses every admin API without signing in", async () => {
    expect((await dashboardGet(call("/api/admin/dashboard"), undefined)).status).toBe(401);
    expect((await contentGet(call("/x"), resource("careers"))).status).toBe(401);
    expect((await auditGet(call("/x"), undefined)).status).toBe(401);
  });

  it("refuses a kiosk's cookie", async () => {
    const cookie = await kioskCookie("photo");
    expect((await dashboardGet(call("/api/admin/dashboard", { cookie }), undefined)).status).toBe(401);
  });

  it("lets a viewer look but not change anything", async () => {
    await account("viewer@test.th", "VIEWER");
    const cookie = await signIn("viewer@test.th");
    expect((await dashboardGet(call("/api/admin/dashboard", { cookie }), undefined)).status).toBe(200);
    const change = await stationPut(call("/x", { cookie, method: "PUT", body: STATION }), codeParams("photo"));
    expect(change.status).toBe(403);
    expect((await usersGet(call("/x", { cookie }), undefined)).status).toBe(403);
  });

  it("lets an operator change settings but not accounts", async () => {
    await account("op@test.th", "OPERATOR");
    const cookie = await signIn("op@test.th");
    const change = await stationPut(call("/x", { cookie, method: "PUT", body: STATION }), codeParams("photo"));
    expect(change.status).toBe(200);
    const create = await usersPost(
      call("/x", { cookie, body: { email: "new@test.th", name: "ใหม่", role: "OWNER" } }),
      undefined,
    );
    expect(create.status).toBe(403);
  });

  it("refuses a change sent from another site", async () => {
    await account("owner@test.th", "OWNER");
    const cookie = await signIn("owner@test.th");
    const response = await stationPut(
      call("/x", { cookie, method: "PUT", body: STATION, origin: "https://evil.example" }),
      codeParams("photo"),
    );
    expect(response.status).toBe(403);
  });
});

describe("station settings", () => {
  let cookie: string;
  beforeEach(async () => {
    await account("op@test.th", "OPERATOR");
    cookie = await signIn("op@test.th");
  });

  function save(body: unknown, code = "photo") {
    return stationPut(call("/x", { cookie, method: "PUT", body }), codeParams(code));
  }

  it("saves, records who changed what, and drops blank models back to the default", async () => {
    const response = await save({
      ...STATION,
      enabled: false,
      budgetLimitUsd: 12.5,
      models: { ...STATION.models, image: "google/gemini-3.5-flash-image" },
    });
    expect(response.status).toBe(200);

    const kiosk = await kioskByCode("photo");
    const config = await db.kioskConfig.findUniqueOrThrow({ where: { kioskId: kiosk.id } });
    expect(config.enabled).toBe(false);
    expect(Number(config.budgetLimitUsd)).toBe(12.5);
    expect(config.modelConfig).toEqual({ image: "google/gemini-3.5-flash-image" });

    const log = await db.auditLog.findFirstOrThrow({ where: { action: "station.update" } });
    const changes = (log.metadata as { changes: Record<string, { from: unknown; to: unknown }> }).changes;
    expect(changes.enabled).toEqual({ from: true, to: false });
    expect(Object.keys(changes)).not.toContain("idleSeconds");
  });

  it("a disabled station starts no new visits", async () => {
    await save({ ...STATION, enabled: false });
    const kioskCookieValue = await kioskCookie("photo");
    const response = await sessionsPost(call("/api/sessions", { cookie: kioskCookieValue, body: {} }), undefined);
    expect(response.status).not.toBe(201);
  });

  it("rejects values outside safe limits", async () => {
    expect((await save({ ...STATION, maxGenerationsPerSession: 50 })).status).toBe(400);
    expect((await save({ ...STATION, warningSeconds: 90, idleSeconds: 60 })).status).toBe(400);
    expect((await save({ ...STATION, models: { ...STATION.models, text: "rm -rf /" } })).status).toBe(400);
    expect((await save(STATION, "nope")).status).toBe(404);
  });
});

describe("content", () => {
  let cookie: string;
  beforeEach(async () => {
    await account("op@test.th", "OPERATOR");
    cookie = await signIn("op@test.th");
  });

  it("adds, edits and removes a career, logging each step", async () => {
    const created = await contentPost(call("/x", { cookie, body: CAREER }), resource("careers"));
    expect(created.status).toBe(201);
    const { item } = (await created.json()) as { item: { id: string } };

    const edited = await contentPut(
      call("/x", { cookie, method: "PUT", body: { ...CAREER, enabled: false } }),
      resource("careers", item.id),
    );
    expect(edited.status).toBe(200);
    expect((await db.careerCategory.findUniqueOrThrow({ where: { id: item.id } })).enabled).toBe(false);

    const removed = await contentDelete(call("/x", { cookie, method: "DELETE" }), resource("careers", item.id));
    expect(removed.status).toBe(200);
    const actions = (await db.auditLog.findMany({ orderBy: { createdAt: "asc" } })).map((row) => row.action);
    expect(actions).toEqual(["admin.login", "content.create", "content.update", "content.delete"]);
  });

  it("refuses unknown lists and missing rows", async () => {
    expect((await contentGet(call("/x", { cookie }), resource("users"))).status).toBe(404);
    const missing = await contentPut(
      call("/x", { cookie, method: "PUT", body: CAREER }),
      resource("careers", "00000000-0000-0000-0000-000000000000"),
    );
    expect(missing.status).toBe(404);
    const malformed = await contentDelete(call("/x", { cookie, method: "DELETE" }), resource("careers", "abc"));
    expect(malformed.status).toBe(404);
  });

  it("needs a written note before a presenter's rights are marked confirmed", async () => {
    const avatar = await db.avatarPreset.create({
      data: { name: "พิธีกร", imagePath: "/avatars/a.jpg", licenseNote: "", voiceId: "abc", enabled: true },
    });
    const body = { name: "พิธีกร", voiceId: "abc", licenseVerified: true, sortOrder: 0, enabled: true };
    const noNote = await contentPut(
      call("/x", { cookie, method: "PUT", body: { ...body, licenseNote: "" } }),
      resource("avatars", avatar.id),
    );
    expect(noNote.status).toBe(400);
    const withNote = await contentPut(
      call("/x", { cookie, method: "PUT", body: { ...body, licenseNote: "สัญญาใช้ภาพเลขที่ 12/2569" } }),
      resource("avatars", avatar.id),
    );
    expect(withNote.status).toBe(200);
    expect((await contentPost(call("/x", { cookie, body: body }), resource("avatars"))).status).toBe(400);
  });

  it("only accepts interview questions for known positions and levels", async () => {
    const body = { position: "sales", level: "new-graduate", text: "เล่าเรื่องการขาย", sortOrder: 0, enabled: true };
    expect((await contentPost(call("/x", { cookie, body }), resource("interview-questions"))).status).toBe(201);
    const bad = await contentPost(
      call("/x", { cookie, body: { ...body, position: "astronaut" } }),
      resource("interview-questions"),
    );
    expect(bad.status).toBe(400);
  });
});

describe("interview question bank", () => {
  async function startInterview() {
    const cookie = await kioskCookie("interview");
    const created = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
    const { id } = (await created.json()) as { id: string };
    await consentPost(
      call(`/api/sessions/${id}/consent`, {
        cookie,
        body: { accepted: true, policyVersion: CONSENT_POLICY_VERSION },
      }),
      params(id),
    );
    const response = await startPost(
      call("/x", { cookie, body: { sessionId: id, setup: { position: "sales", level: "new-graduate", mode: "short" } } }),
      undefined,
    );
    const { jobId } = (await response.json()) as { jobId: string };
    await runAiJob(jobId, { number: 1, isLast: true }, new OpenRouterProvider("test-key", fake.url));
    return db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
  }

  it("uses staff questions when there are enough, without paying for a model", async () => {
    const texts = ["คำถาม ก", "คำถาม ข", "คำถาม ค", "คำถาม ง"];
    for (const text of texts) {
      await db.interviewQuestion.create({ data: { position: "sales", level: "new-graduate", text } });
    }
    await db.interviewQuestion.create({ data: { position: "sales", level: "new-graduate", text: "ปิดไว้", enabled: false } });

    const job = await startInterview();
    expect(job.status).toBe("SUCCEEDED");
    const questions = (job.output as { questions: string[] }).questions;
    expect(questions).toHaveLength(3);
    expect(questions.every((question) => texts.includes(question))).toBe(true);
    expect(fake.requests).toHaveLength(0);
  });

  it("asks the model when the bank has too few", async () => {
    await db.interviewQuestion.create({ data: { position: "sales", level: "new-graduate", text: "คำถามเดียว" } });
    fake.chat.push(chatReply({ questions: ["ก", "ข", "ค"] }));
    const job = await startInterview();
    expect(job.status).toBe("SUCCEEDED");
    expect(fake.requests).toHaveLength(1);
  });
});

describe("accounts", () => {
  let owner: { id: string };
  let cookie: string;
  beforeEach(async () => {
    owner = await account("owner@test.th", "OWNER");
    cookie = await signIn("owner@test.th");
  });

  it("creates an account with a one-time password that works", async () => {
    const response = await usersPost(
      call("/x", { cookie, body: { email: "Staff@Test.th", name: "สมชาย", role: "VIEWER" } }),
      undefined,
    );
    expect(response.status).toBe(201);
    const { password, user } = (await response.json()) as { password: string; user: { email: string } };
    expect(user.email).toBe("staff@test.th");
    expect((await login("staff@test.th", password)).status).toBe(200);
    const duplicate = await usersPost(
      call("/x", { cookie, body: { email: "staff@test.th", name: "ซ้ำ", role: "VIEWER" } }),
      undefined,
    );
    expect(duplicate.status).toBe(409);
  });

  it("keeps at least one owner and stops owners locking themselves out", async () => {
    const self = await userPatch(call("/x", { cookie, method: "PATCH", body: { disabled: true } }), params(owner.id));
    expect(self.status).toBe(409);
    expect(await errorCode(self)).toBe("LAST_OWNER");
  });

  it("ends the sessions of an account that is disabled or reset", async () => {
    const staff = await account("staff@test.th", "OPERATOR");
    const staffCookie = await signIn("staff@test.th");
    const reset = await userPatch(
      call("/x", { cookie, method: "PATCH", body: { resetPassword: true } }),
      params(staff.id),
    );
    expect(reset.status).toBe(200);
    expect((await meGet(call("/x", { cookie: staffCookie }), undefined)).status).toBe(401);
    expect((await login("staff@test.th")).status).toBe(401);

    const disabled = await userPatch(
      call("/x", { cookie, method: "PATCH", body: { disabled: true } }),
      params(staff.id),
    );
    expect(disabled.status).toBe(200);
    const actions = (await db.auditLog.findMany()).map((row) => row.action);
    expect(actions).toContain("user.reset_password");
    expect(actions).toContain("user.update");
  });
});

describe("dashboard", () => {
  let cookie: string;
  beforeEach(async () => {
    await account("viewer@test.th", "VIEWER");
    cookie = await signIn("viewer@test.th");
  });

  it("counts visitors, results, failures, time and cost per station", async () => {
    const photo = await kioskByCode("photo");
    await db.kiosk.update({ where: { id: photo.id }, data: { lastSeenAt: new Date() } });
    const now = Date.now();

    const session = await db.session.create({
      data: { kioskId: photo.id, activity: "PHOTO", expiresAt: new Date(now + 60_000) },
    });
    await db.consentRecord.create({
      data: { sessionId: session.id, kioskId: photo.id, policyVersion: "x", accepted: true, scopes: [] },
    });
    // A visitor who declined is not counted.
    const declined = await db.session.create({
      data: { kioskId: photo.id, activity: "PHOTO", expiresAt: new Date(now + 60_000) },
    });
    await db.consentRecord.create({
      data: { sessionId: declined.id, kioskId: photo.id, policyVersion: "x", accepted: false, scopes: [] },
    });
    const done = await db.aiJob.create({
      data: {
        sessionId: session.id,
        type: "photo_portrait",
        status: "SUCCEEDED",
        startedAt: new Date(now - 20_000),
        finishedAt: new Date(now),
      },
    });
    await db.aiJob.create({
      data: { sessionId: session.id, type: "photo_portrait", status: "FAILED", errorCode: "AI_TIMEOUT" },
    });
    await db.aiUsage.create({
      data: { sessionId: session.id, jobId: done.id, provider: "openrouter", model: "m", costUsd: 0.07 },
    });

    const response = await dashboardGet(call("/api/admin/dashboard?range=today", { cookie }), undefined);
    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      stations: {
        code: string;
        responding: boolean;
        visitors: number;
        succeeded: number;
        failed: number;
        avgSeconds: number;
        costUsd: number;
      }[];
      jobs: { failed: number };
      recent: { errorCode: string | null; costUsd: number }[];
    };
    const station = data.stations.find((item) => item.code === "photo")!;
    expect(station).toMatchObject({ responding: true, visitors: 1, succeeded: 1, failed: 1, avgSeconds: 20 });
    expect(station.costUsd).toBeCloseTo(0.07);
    expect(data.stations.find((item) => item.code === "human")!.responding).toBe(false);
    expect(data.jobs.failed).toBe(1);
    expect(data.recent).toHaveLength(2);
    // Results never carry what a visitor typed or said.
    expect(JSON.stringify(data)).not.toContain("input");
  });

  it("starts 'today' at midnight in Bangkok", () => {
    expect(rangeStart("today", new Date("2026-11-07T16:59:00Z")).toISOString()).toBe("2026-11-06T17:00:00.000Z");
    expect(rangeStart("today", new Date("2026-11-07T17:01:00Z")).toISOString()).toBe("2026-11-07T17:00:00.000Z");
  });
});
