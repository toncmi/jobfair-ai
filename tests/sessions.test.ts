import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/kiosk/auth/route";
import { GET as statusGet } from "@/app/api/kiosk/status/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as endPost } from "@/app/api/sessions/[id]/end/route";
import { POST as keepalivePost } from "@/app/api/sessions/[id]/keepalive/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { db } from "@/lib/db";
import { redis } from "@/lib/redis";
import { call, kioskByCode, kioskCookie, params, resetAll, testKey } from "./helpers";

async function startSession(code = "photo") {
  const cookie = await kioskCookie(code);
  const response = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  return { id, cookie };
}

function consent(id: string, cookie: string, accepted = true, policyVersion = CONSENT_POLICY_VERSION) {
  return consentPost(
    call(`/api/sessions/${id}/consent`, { cookie, body: { accepted, policyVersion } }),
    params(id),
  );
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

beforeEach(resetAll);
afterAll(async () => {
  await db.$disconnect();
  redis().disconnect();
});

describe("kiosk authentication", () => {
  it("refuses requests with no cookie or a forged cookie", async () => {
    const none = await sessionsPost(call("/api/sessions", { body: {} }), undefined);
    expect(none.status).toBe(401);

    const forged = await sessionsPost(
      call("/api/sessions", { cookie: "kiosk_auth=a.9999999999999.bad", body: {} }),
      undefined,
    );
    expect(forged.status).toBe(401);
  });

  it("issues an httpOnly cookie for the right key", async () => {
    const response = await authPost(
      call("/api/kiosk/auth", { body: { code: "photo", key: testKey("photo") } }),
      undefined,
    );
    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("kiosk_auth_photo=");
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(cookie.toLowerCase()).toContain("samesite=strict");
  });

  it("keeps each station logged in when one browser opens several stations", async () => {
    const cookieFor = async (code: string) => {
      const response = await authPost(call("/api/kiosk/auth", { body: { code, key: testKey(code) } }), undefined);
      return (response.headers.get("set-cookie") ?? "").split(";")[0]!;
    };
    const jar = `${await cookieFor("photo")}; ${await cookieFor("human")}`;
    const status = async (station: string, cookie = jar) => {
      const request = call("/api/kiosk/status", { cookie });
      request.headers.set("x-kiosk", station);
      const response = await statusGet(request, undefined);
      return response.status === 200 ? ((await response.json()) as { code: string }).code : response.status;
    };

    expect(await status("photo")).toBe("photo");
    expect(await status("human")).toBe("human");
    // No login for this station in the browser.
    expect(await status("business")).toBe(401);
    // One station's login presented under another station's name is refused.
    const humanToken = jar.split("; ")[1]!.split("=")[1]!;
    expect(await status("photo", `kiosk_auth_photo=${humanToken}`)).toBe(401);
  });

  it("refuses a wrong key, and another kiosk's key", async () => {
    const wrong = await authPost(
      call("/api/kiosk/auth", { body: { code: "photo", key: "wrong" } }),
      undefined,
    );
    expect(wrong.status).toBe(401);

    const other = await authPost(
      call("/api/kiosk/auth", { body: { code: "photo", key: testKey("human") } }),
      undefined,
    );
    expect(other.status).toBe(401);
  });

  it("limits key guessing per address", async () => {
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      const response = await authPost(
        call("/api/kiosk/auth", { ip: "203.0.113.9", body: { code: "photo", key: "guess" } }),
        undefined,
      );
      last = response.status;
    }
    expect(last).toBe(429);
  });

  it("locks out a kiosk whose key was revoked, even with a valid cookie", async () => {
    const cookie = await kioskCookie("photo");
    await db.kiosk.update({ where: { code: "photo" }, data: { keyHash: null } });
    const response = await statusGet(call("/api/kiosk/status", { cookie }), undefined);
    expect(response.status).toBe(401);
  });

  it("reports kiosk settings and records last seen", async () => {
    const cookie = await kioskCookie("interview");
    const response = await statusGet(call("/api/kiosk/status", { cookie }), undefined);
    expect(await response.json()).toMatchObject({ code: "interview", enabled: true });
    expect((await kioskByCode("interview")).lastSeenAt).not.toBeNull();
  });
});

describe("session lifecycle", () => {
  it("creates a UUID session tied to the kiosk, waiting for consent", async () => {
    const { id } = await startSession();
    const session = await db.session.findUniqueOrThrow({ where: { id } });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(session.stage).toBe("CONSENT");
    expect(session.activity).toBe("PHOTO");
  });

  it("ends the previous session when a new one starts", async () => {
    const first = await startSession();
    const second = await startSession();
    const previous = await db.session.findUniqueOrThrow({ where: { id: first.id } });
    expect(previous.endReason).toBe("SUPERSEDED");
    expect(second.id).not.toBe(first.id);
  });

  it("leaves exactly one open session after concurrent starts", async () => {
    const cookie = await kioskCookie("photo");
    const results = await Promise.all(
      Array.from({ length: 6 }, () => sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined)),
    );
    expect(results.every((response) => response.status === 201)).toBe(true);
    expect(await db.session.count({ where: { endedAt: null } })).toBe(1);
  });

  it("refuses to start when the activity is switched off", async () => {
    const kiosk = await kioskByCode("photo");
    await db.kioskConfig.update({ where: { kioskId: kiosk.id }, data: { enabled: false } });
    const response = await sessionsPost(
      call("/api/sessions", { cookie: await kioskCookie("photo"), body: {} }),
      undefined,
    );
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("ACTIVITY_DISABLED");
  });

  it("ending is repeatable and keeps the first reason", async () => {
    const { id, cookie } = await startSession();
    for (const reason of ["CANCELLED", "COMPLETED"]) {
      const response = await endPost(
        call(`/api/sessions/${id}/end`, { cookie, body: { reason } }),
        params(id),
      );
      expect(response.status).toBe(200);
    }
    const session = await db.session.findUniqueOrThrow({ where: { id } });
    expect(session.endReason).toBe("CANCELLED");
  });

  it("refuses a visitor-supplied end reason it does not allow", async () => {
    const { id, cookie } = await startSession();
    const response = await endPost(
      call(`/api/sessions/${id}/end`, { cookie, body: { reason: "SUPERSEDED" } }),
      params(id),
    );
    expect(response.status).toBe(400);
  });

  it("keepalive extends the session; an expired one is closed as TIMEOUT", async () => {
    const { id, cookie } = await startSession();
    await db.session.update({ where: { id }, data: { expiresAt: new Date(Date.now() + 1000) } });
    const alive = await keepalivePost(call(`/api/sessions/${id}/keepalive`, { cookie, body: {} }), params(id));
    expect(alive.status).toBe(200);
    const extended = await db.session.findUniqueOrThrow({ where: { id } });
    expect(extended.expiresAt.getTime()).toBeGreaterThan(Date.now() + 60_000);

    await db.session.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await keepalivePost(call(`/api/sessions/${id}/keepalive`, { cookie, body: {} }), params(id));
    expect(expired.status).toBe(410);
    const closed = await db.session.findUniqueOrThrow({ where: { id } });
    expect(closed.endReason).toBe("TIMEOUT");
  });

  it("stops a session at its request limit", async () => {
    const { id, cookie } = await startSession();
    const kiosk = await kioskByCode("photo");
    await db.kioskConfig.update({
      where: { kioskId: kiosk.id },
      data: { maxRequestsPerSession: 2 },
    });
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const response = await keepalivePost(
        call(`/api/sessions/${id}/keepalive`, { cookie, body: {} }),
        params(id),
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });
});

describe("session isolation", () => {
  it("hides one kiosk's session from another", async () => {
    const { id } = await startSession("photo");
    const other = await kioskCookie("interview");

    const responses = await Promise.all([
      consent(id, other),
      keepalivePost(call(`/api/sessions/${id}/keepalive`, { cookie: other, body: {} }), params(id)),
      endPost(call(`/api/sessions/${id}/end`, { cookie: other, body: { reason: "CANCELLED" } }), params(id)),
    ]);
    expect(responses.map((response) => response.status)).toEqual([404, 404, 404]);

    const session = await db.session.findUniqueOrThrow({ where: { id } });
    expect(session.endedAt).toBeNull();
    expect(session.stage).toBe("CONSENT");
  });

  it("treats a malformed id as not found", async () => {
    const cookie = await kioskCookie("photo");
    const response = await consent("not-a-uuid", cookie);
    expect(response.status).toBe(404);
  });
});

describe("consent", () => {
  it("moves to the activity and stores scopes chosen by the server", async () => {
    const { id, cookie } = await startSession();
    const response = await consent(id, cookie);
    expect(await response.json()).toEqual({ stage: "ACTIVITY" });

    const record = await db.consentRecord.findFirstOrThrow({ where: { sessionId: id } });
    expect(record.accepted).toBe(true);
    expect(record.scopes).toContain("camera");
    expect(record.policyVersion).toBe(CONSENT_POLICY_VERSION);
  });

  it("a refusal ends the session and grants nothing", async () => {
    const { id, cookie } = await startSession();
    await consent(id, cookie, false);
    const session = await db.session.findUniqueOrThrow({ where: { id } });
    const record = await db.consentRecord.findFirstOrThrow({ where: { sessionId: id } });
    expect(session.endReason).toBe("CONSENT_DECLINED");
    expect(record.accepted).toBe(false);
    expect(record.scopes).toEqual([]);
  });

  it("records one answer when the button is double tapped", async () => {
    const { id, cookie } = await startSession();
    const results = await Promise.all([consent(id, cookie), consent(id, cookie)]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await db.consentRecord.count({ where: { sessionId: id } })).toBe(1);
  });

  it("refuses an outdated consent text", async () => {
    const { id, cookie } = await startSession();
    const response = await consent(id, cookie, true, "old-version");
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("CONSENT_POLICY_OUTDATED");
    expect(await db.consentRecord.count()).toBe(0);
  });

  it("rejects invalid JSON, wrong types and oversized bodies", async () => {
    const { id, cookie } = await startSession();
    const invalid = await consentPost(
      call(`/api/sessions/${id}/consent`, { cookie, rawBody: "{oops" }),
      params(id),
    );
    expect(invalid.status).toBe(400);

    const wrongType = await consentPost(
      call(`/api/sessions/${id}/consent`, { cookie, body: { accepted: "yes", policyVersion: "x" } }),
      params(id),
    );
    expect(wrongType.status).toBe(400);

    const oversized = await consentPost(
      call(`/api/sessions/${id}/consent`, { cookie, rawBody: "x".repeat(20_000) }),
      params(id),
    );
    expect(oversized.status).toBe(413);
  });
});
