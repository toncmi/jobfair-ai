import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPost } from "@/app/api/admin/login/route";
import { POST as scriptPost } from "@/app/api/human/script/route";
import { POST as kioskAuthPost } from "@/app/api/kiosk/auth/route";
import { POST as kioskLoginPost } from "@/app/api/kiosk/login/route";
import { GET as statusGet } from "@/app/api/kiosk/status/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { hashPassword } from "@/lib/admin/password";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { db } from "@/lib/db";
import { ruleCheckScript } from "@/lib/human/content";
import { checkScript } from "@/lib/human/service";
import { recordUsage, type LoadedJob } from "@/lib/job-support";
import { generateKioskKey, hashKioskKey } from "@/lib/kiosk-auth";
import { purgeExpiredArtifacts } from "@/lib/maintenance";
import { withSessionLock } from "@/lib/session-lock";
import { chatReply, FakeOpenRouter } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll, testKey } from "./helpers";

const fake = new FakeOpenRouter();

async function humanKiosk() {
  const row = await kioskByCode("human");
  const config = await db.kioskConfig.findUniqueOrThrow({ where: { kioskId: row.id } });
  return { ...row, config };
}

async function openSession(code: string) {
  const cookie = await kioskCookie(code);
  const response = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
  const { id } = (await response.json()) as { id: string };
  await consentPost(
    call(`/api/sessions/${id}/consent`, { cookie, body: { accepted: true, policyVersion: CONSENT_POLICY_VERSION } }),
    params(id),
  );
  return { id, cookie };
}

beforeAll(() => fake.start());
beforeEach(async () => {
  fake.reset();
  await resetAll();
  await db.$executeRawUnsafe("TRUNCATE admin_users, admin_sessions, audit_logs, avatar_presets RESTART IDENTITY CASCADE");
});
afterAll(async () => {
  await db.$executeRawUnsafe("TRUNCATE admin_users, admin_sessions, audit_logs, avatar_presets RESTART IDENTITY CASCADE");
  await fake.stop();
  await db.$disconnect();
});

describe("kiosk keys", () => {
  it("a new key ends cookies issued for the old one", async () => {
    const login = await kioskAuthPost(
      call("/api/kiosk/auth", { body: { code: "photo", key: testKey("photo") } }),
      undefined,
    );
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    expect((await statusGet(call("/api/kiosk/status?kiosk=photo", { cookie }), undefined)).status).toBe(200);

    const kiosk = await kioskByCode("photo");
    await db.kiosk.update({ where: { id: kiosk.id }, data: { keyHash: hashKioskKey(generateKioskKey()) } });
    expect((await statusGet(call("/api/kiosk/status?kiosk=photo", { cookie }), undefined)).status).toBe(401);
  });
});

describe("signing stations in with an Admin account", () => {
  const signIn = async (role: "OWNER" | "OPERATOR" | "VIEWER", password = "right password 1") => {
    const email = `${role.toLowerCase()}@test.th`;
    if (!(await db.adminUser.findUnique({ where: { email } }))) {
      await db.adminUser.create({
        data: { email, name: role, role, passwordHash: await hashPassword("right password 1") },
      });
    }
    return kioskLoginPost(call("/api/kiosk/login", { body: { email, password } }), undefined);
  };
  const statusWith = async (jar: string, station: string) => {
    const request = call("/api/kiosk/status", { cookie: jar });
    request.headers.set("x-kiosk", station);
    return (await statusGet(request, undefined)).status;
  };
  const jarFrom = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");

  it("opens every station in the browser after one sign-in", async () => {
    const response = await signIn("OPERATOR");
    expect(response.status).toBe(200);
    const jar = jarFrom(response);
    for (const station of ["photo", "business", "interview", "human"]) {
      expect(await statusWith(jar, station)).toBe(200);
    }
    expect(await db.auditLog.count({ where: { action: "kiosk.login" } })).toBe(1);
  });

  it("refuses a wrong password and a view-only account", async () => {
    expect((await signIn("OWNER", "wrong")).status).toBe(401);
    const viewer = await signIn("VIEWER");
    expect(viewer.status).toBe(403);
    expect(viewer.headers.getSetCookie()).toHaveLength(0);
  });

  it("leaves a station closed when its key was revoked", async () => {
    await db.kiosk.update({ where: { code: "human" }, data: { keyHash: null } });
    const jar = jarFrom(await signIn("OWNER"));
    expect(await statusWith(jar, "photo")).toBe(200);
    expect(await statusWith(jar, "human")).toBe(401);
  });
});

describe("caller address", () => {
  it("ignores forwarded-for headers a client can forge", async () => {
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      const request = call("/api/kiosk/auth", { body: { code: "photo", key: "guess" } });
      request.headers.set("x-forwarded-for", `198.51.100.${i}`);
      request.headers.set("cf-connecting-ip", `198.51.100.${i}`);
      last = (await kioskAuthPost(request, undefined)).status;
    }
    expect(last).toBe(429);
  });
});

describe("request bodies", () => {
  it("refuses an oversized body without a declared length", async () => {
    const response = await kioskAuthPost(
      call("/api/kiosk/auth", { rawBody: JSON.stringify({ code: "photo", key: "x".repeat(40_000) }) }),
      undefined,
    );
    expect(response.status).toBe(413);
  });
});

describe("admin sign-in lock", () => {
  it("locks only the address the wrong passwords came from", async () => {
    await db.adminUser.create({
      data: { email: "owner@test.th", name: "owner", role: "OWNER", passwordHash: await hashPassword("right password 1") },
    });
    const attempt = (password: string, ip: string) =>
      loginPost(call("/api/admin/login", { body: { email: "owner@test.th", password }, ip }), undefined);

    for (let i = 0; i < 5; i += 1) expect((await attempt("wrong", "203.0.113.1")).status).toBe(401);
    expect((await attempt("right password 1", "203.0.113.1")).status).toBe(423);
    expect((await attempt("right password 1", "203.0.113.2")).status).toBe(200);
  });
});

describe("spending", () => {
  it("counts work still running against the budget", async () => {
    await db.avatarPreset.create({
      data: { name: "พิธีกร", imagePath: "/avatars/presenter-a.jpg", licenseNote: "ทดสอบสิทธิ์", licenseVerified: true, voiceId: "abc", enabled: true },
    });
    const avatar = await db.avatarPreset.findFirstOrThrow();
    const kiosk = await kioskByCode("human");
    await db.kioskConfig.update({ where: { kioskId: kiosk.id }, data: { budgetLimitUsd: 0.5 } });
    const { id, cookie } = await openSession("human");

    // A video still rendering has not reported its cost yet, but is held against the budget.
    await db.aiJob.create({ data: { sessionId: id, type: "human_video", status: "RUNNING" } });
    const refused = await scriptPost(call("/x", { cookie, body: { sessionId: id, avatarId: avatar.id, topic: "event" } }), undefined);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("BUDGET_EXCEEDED");

    await db.aiJob.updateMany({ where: { sessionId: id }, data: { status: "SUCCEEDED" } });
    const allowed = await scriptPost(call("/x", { cookie, body: { sessionId: id, avatarId: avatar.id, topic: "event" } }), undefined);
    expect(allowed.status).toBe(202);
  });

  it("records an estimate, not zero, when the provider reports no cost", async () => {
    const { id } = await openSession("human");
    const job = await db.aiJob.create({ data: { sessionId: id, type: "human_video" } });
    await recordUsage({ ...job } as unknown as LoadedJob, {
      provider: "openrouter",
      model: "heygen/avatar-iv",
      inputTokens: 0,
      outputTokens: 0,
      costUsd: null,
      latencyMs: 1,
    });
    const usage = await db.aiUsage.findFirstOrThrow({ where: { jobId: job.id } });
    expect(Number(usage.costUsd)).toBeGreaterThan(0.5);
  });
});

describe("video scripts", () => {
  it("refuses phone numbers, ID numbers and links before asking the model", () => {
    expect(ruleCheckScript("โทรหาเราที่ 081-234-5678")).toBe("personal_data");
    expect(ruleCheckScript("เลข ๑๒๓๔๕๖๗๘๙๐๑๒๓")).toBe("personal_data");
    expect(ruleCheckScript("ดูเพิ่มที่ www.example.com")).toBe("link");
    expect(ruleCheckScript("ติดตามได้ที่ shop.co.th")).toBe("link");
    expect(ruleCheckScript("สวัสดีครับ งานเริ่ม 9 โมง ถึง 17 นาฬิกา ปี 2569")).toBeNull();
  });

  it("treats 'allowed' with a named problem as a refusal", async () => {
    fake.chat.push(chatReply({ allowed: true, reason: "political" }));
    await expect(
      checkScript("สวัสดีครับ", await humanKiosk(), new OpenRouterProvider("test-key", fake.url)),
    ).rejects.toMatchObject({ status: 422, code: "SCRIPT_REJECTED" });
  });

  it("spends nothing on a script the rules already refuse", async () => {
    await expect(
      checkScript("โทร 0812345678", await humanKiosk(), new OpenRouterProvider("test-key", fake.url)),
    ).rejects.toMatchObject({ status: 422 });
    expect(fake.requests).toHaveLength(0);
  });
});

describe("retention", () => {
  it("applies a lowered retention to files made before the change", async () => {
    const { id } = await openSession("photo");
    const old = await db.artifact.create({
      data: {
        sessionId: id,
        kind: "IMAGE",
        label: "portrait",
        mimeType: "image/png",
        storagePath: `${id}/old.png`,
        createdAt: new Date(Date.now() - 48 * 3_600_000),
        expiresAt: new Date(Date.now() + 600 * 3_600_000),
      },
    });
    await purgeExpiredArtifacts();
    expect((await db.artifact.findUniqueOrThrow({ where: { id: old.id } })).deletedAt).not.toBeNull();
  });
});

describe("session lock", () => {
  it("refuses a second paid request for the same session while one is running", async () => {
    let inner: unknown;
    await withSessionLock("s1", async () => {
      inner = await withSessionLock("s1", async () => "ran").catch((error: unknown) => error);
    });
    expect(inner).toMatchObject({ status: 409, code: "BUSY" });
    expect(await withSessionLock("s1", async () => "free again")).toBe("free again");
  });
});
