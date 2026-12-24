import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as downloadGet } from "@/app/api/artifacts/[token]/route";
import { POST as capturePost } from "@/app/api/photo/capture/route";
import { POST as generatePost } from "@/app/api/photo/generate/route";
import { GET as optionsGet } from "@/app/api/photo/options/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as endPost } from "@/app/api/sessions/[id]/end/route";
import { POST as qrPost } from "@/app/api/sessions/[id]/qr/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { hashDownloadToken } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { runAiJob } from "@/lib/job-runner";
import { expireStaleSessions, purgeEndedSessionSources } from "@/lib/maintenance";
import { redis } from "@/lib/redis";
import { resolveStoragePath } from "@/lib/storage";
import { FakeOpenRouter, imageReply, PNG_BASE64 } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll } from "./helpers";

const fake = new FakeOpenRouter();
const PHOTO = Buffer.from(PNG_BASE64, "base64");
const FIRST = { number: 1, isLast: false };
const LAST = { number: 3, isLast: true };
let careerId = "";

function provider() {
  return new OpenRouterProvider("test-key", fake.url);
}

async function openSession(code = "photo", consent = true) {
  const cookie = await kioskCookie(code);
  const response = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
  const { id } = (await response.json()) as { id: string };
  if (consent) {
    await consentPost(
      call(`/api/sessions/${id}/consent`, {
        cookie,
        body: { accepted: true, policyVersion: CONSENT_POLICY_VERSION },
      }),
      params(id),
    );
  }
  return { id, cookie };
}

function capture(
  id: string,
  cookie: string,
  data: Buffer = PHOTO,
  contentType = "image/png",
) {
  return capturePost(
    new NextRequest(`http://localhost/api/photo/capture?sessionId=${id}`, {
      method: "POST",
      headers: { cookie, "Content-Type": contentType },
      body: new Uint8Array(data),
    }),
    undefined,
  );
}

function generate(id: string, cookie: string, career = careerId) {
  return generatePost(
    call("/api/photo/generate", { cookie, body: { sessionId: id, careerId: career } }),
    undefined,
  );
}

async function jobId(response: Response) {
  expect(response.status).toBe(202);
  return ((await response.json()) as { jobId: string }).jobId;
}

async function portraitDone(id: string, cookie: string) {
  await capture(id, cookie);
  const job = await jobId(await generate(id, cookie));
  fake.images.push(imageReply());
  await runAiJob(job, FIRST, provider());
  return job;
}

async function sources(sessionId: string) {
  return db.artifact.findMany({ where: { sessionId, label: "source" } });
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

beforeAll(() => fake.start());
beforeEach(async () => {
  fake.reset();
  await resetAll();
  await db.careerCategory.deleteMany();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  const career = await db.careerCategory.create({
    data: {
      slug: "pilot",
      nameTh: "นักบิน",
      description: "ควบคุมอากาศยาน",
      skills: ["ภาษาอังกฤษ"],
      promptHint: "an airline pilot",
    },
  });
  careerId = career.id;
});
afterAll(async () => {
  await fake.stop();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
  redis().disconnect();
});

describe("photo capture", () => {
  it("lists careers for a registered kiosk only", async () => {
    expect((await optionsGet(call("/x"), undefined)).status).toBe(401);
    const response = await optionsGet(call("/x", { cookie: await kioskCookie("photo") }), undefined);
    const body = (await response.json()) as { careers: { nameTh: string }[] };
    expect(body.careers[0]?.nameTh).toBe("นักบิน");
  });

  it("refuses a photo before consent", async () => {
    const { id, cookie } = await openSession("photo", false);
    const response = await capture(id, cookie);
    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("CONSENT_REQUIRED");
    expect(await sources(id)).toHaveLength(0);
  });

  it("refuses a photo after the visitor declined", async () => {
    const { id, cookie } = await openSession("photo", false);
    await consentPost(
      call(`/api/sessions/${id}/consent`, {
        cookie,
        body: { accepted: false, policyVersion: CONSENT_POLICY_VERSION },
      }),
      params(id),
    );
    expect((await capture(id, cookie)).status).toBe(410);
  });

  it("belongs to the Photo kiosk only", async () => {
    const { id, cookie } = await openSession("business");
    expect((await capture(id, cookie)).status).toBe(404);
    expect((await generate(id, cookie)).status).toBe(404);
  });

  it("rejects files that are not the image they claim to be", async () => {
    const { id, cookie } = await openSession();
    const fakePng = await capture(id, cookie, Buffer.from("<script>alert(1)</script>"));
    expect(fakePng.status).toBe(400);
    expect(await errorCode(fakePng)).toBe("INVALID_IMAGE");
    const wrongType = await capture(id, cookie, PHOTO, "image/svg+xml");
    expect(wrongType.status).toBe(400);
    expect(await sources(id)).toHaveLength(0);
  });

  it("rejects an oversized photo", async () => {
    const { id, cookie } = await openSession();
    const huge = Buffer.concat([PHOTO, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await capture(id, cookie, huge)).status).toBe(413);
    expect(await sources(id)).toHaveLength(0);
  });

  it("a retake deletes the earlier photo from disk", async () => {
    const { id, cookie } = await openSession();
    await capture(id, cookie);
    const [first] = await sources(id);
    await capture(id, cookie);

    const all = await sources(id);
    expect(all.filter((artifact) => !artifact.deletedAt)).toHaveLength(1);
    expect(existsSync(resolveStoragePath(first?.storagePath as string))).toBe(false);
  });
});

describe("portrait generation", () => {
  it("requires a photo first", async () => {
    const { id, cookie } = await openSession();
    const response = await generate(id, cookie);
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("PHOTO_REQUIRED");
  });

  it("sends the photo with a face-keeping prompt and privacy options", async () => {
    const { id, cookie } = await openSession();
    await portraitDone(id, cookie);

    const body = fake.requests.find((request) => request.path.endsWith("/images"))?.body as {
      prompt: string;
      input_references: { type: string; image_url: { url: string } }[];
      provider: unknown;
      aspect_ratio: string;
    };
    expect(body.input_references[0]?.image_url.url).toBe(
      `data:image/png;base64,${PNG_BASE64}`,
    );
    expect(body.prompt).toContain("Keep the person's face");
    expect(body.prompt).toContain("an airline pilot");
    expect(body.provider).toEqual({ data_collection: "deny", zdr: true });
    expect(body.aspect_ratio).toBe("3:4");
  });

  it("never copies image data into the job record", async () => {
    const { id, cookie } = await openSession();
    const job = await portraitDone(id, cookie);
    const row = await db.aiJob.findUniqueOrThrow({ where: { id: job } });
    expect(JSON.stringify(row.input)).not.toContain(PNG_BASE64);
    expect(JSON.stringify(row.output)).not.toContain(PNG_BASE64);
  });

  it("returns the career text and moves to the result", async () => {
    const { id, cookie } = await openSession();
    const job = await portraitDone(id, cookie);
    const response = await jobGet(call(`/api/jobs/${job}`, { cookie }), params(job));
    const body = (await response.json()) as {
      output: { careerName: string; skills: string[] };
      artifacts: { label: string }[];
    };
    expect(body.output).toMatchObject({ careerName: "นักบิน", skills: ["ภาษาอังกฤษ"] });
    expect(body.artifacts.map((artifact) => artifact.label).sort()).toEqual(["card", "portrait"]);
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("RESULT");
  });

  it("a failure returns to the camera step and lets the visitor retry", async () => {
    const { id, cookie } = await openSession();
    await capture(id, cookie);
    const job = await jobId(await generate(id, cookie));
    fake.images.push({ status: 400, body: {} });
    await runAiJob(job, LAST, provider());

    expect((await db.aiJob.findUniqueOrThrow({ where: { id: job } })).status).toBe("FAILED");
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("ACTIVITY");
    expect((await sources(id)).filter((artifact) => !artifact.deletedAt)).toHaveLength(1);
    expect((await generate(id, cookie)).status).toBe(202);
  });

  it("allows a retake from the result, up to the limit", async () => {
    const { id, cookie } = await openSession();
    const kiosk = await kioskByCode("photo");
    await db.kioskConfig.update({
      where: { kioskId: kiosk.id },
      data: { maxGenerationsPerSession: 2 },
    });
    await portraitDone(id, cookie);
    await portraitDone(id, cookie);

    await capture(id, cookie);
    const response = await generate(id, cookie);
    expect(response.status).toBe(429);
    expect(await errorCode(response)).toBe("GENERATION_LIMIT_REACHED");
  });
});

describe("deleting the original photo", () => {
  it("goes as soon as the visitor finishes, and the portrait stays", async () => {
    const { id, cookie } = await openSession();
    const job = await portraitDone(id, cookie);
    const [source] = await sources(id);
    const sourcePath = resolveStoragePath(source?.storagePath as string);
    expect(existsSync(sourcePath)).toBe(true);

    await endPost(call("/x", { cookie, body: { reason: "COMPLETED" } }), params(id));

    expect(existsSync(sourcePath)).toBe(false);
    expect((await sources(id))[0]?.deletedAt).not.toBeNull();
    const portrait = await db.artifact.findFirstOrThrow({ where: { jobId: job, label: "portrait" } });
    expect(existsSync(resolveStoragePath(portrait.storagePath))).toBe(true);
  });

  it("waits for a running job, then goes when it finishes", async () => {
    const { id, cookie } = await openSession();
    await capture(id, cookie);
    const job = await jobId(await generate(id, cookie));
    const [source] = await sources(id);
    const sourcePath = resolveStoragePath(source?.storagePath as string);

    await endPost(call("/x", { cookie, body: { reason: "CANCELLED" } }), params(id));
    expect(existsSync(sourcePath)).toBe(true);

    fake.images.push(imageReply());
    await runAiJob(job, FIRST, provider());

    expect(fake.count("/images")).toBe(1);
    expect(existsSync(sourcePath)).toBe(false);
  });

  it("goes when an abandoned session times out", async () => {
    const { id, cookie } = await openSession();
    await capture(id, cookie);
    const [source] = await sources(id);
    await db.session.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    await expireStaleSessions();
    expect(await purgeEndedSessionSources()).toBe(1);
    expect(existsSync(resolveStoragePath(source?.storagePath as string))).toBe(false);
  });

  it("goes when the next visitor starts on the same kiosk", async () => {
    const { id, cookie } = await openSession();
    await capture(id, cookie);
    const [source] = await sources(id);

    await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
    await purgeEndedSessionSources();
    expect(existsSync(resolveStoragePath(source?.storagePath as string))).toBe(false);
  });
});

describe("QR delivery", () => {
  it("gives the portrait, and never the original photo", async () => {
    const { id, cookie } = await openSession();
    const job = await portraitDone(id, cookie);
    expect((await qrPost(call("/x", { cookie, body: {} }), params(id))).status).toBe(200);

    const token = "known-token";
    await db.artifact.updateMany({
      where: { jobId: job, label: "portrait" },
      data: { downloadTokenHash: hashDownloadToken(token) },
    });
    const context = { params: Promise.resolve({ token }) };

    const portrait = await downloadGet(call("/x"), context);
    expect(portrait.status).toBe(200);
    expect(portrait.headers.get("content-disposition")).toContain("portrait");

    const [source] = await sources(id);
    const stolen = await downloadGet(call(`/api/artifacts/${token}?file=${source?.id}`), context);
    expect(stolen.status).toBe(404);
  });
});
