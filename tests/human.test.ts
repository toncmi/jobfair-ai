import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as downloadGet } from "@/app/api/artifacts/[token]/route";
import { POST as generatePost } from "@/app/api/human/generate/route";
import { GET as optionsGet } from "@/app/api/human/options/route";
import { POST as scriptPost } from "@/app/api/human/script/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as endPost } from "@/app/api/sessions/[id]/end/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { hashDownloadToken } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { checkScript, startVideo } from "@/lib/human/service";
import { runAiJob } from "@/lib/job-runner";
import { redis } from "@/lib/redis";
import { resolveStoragePath } from "@/lib/storage";
import { chatReply, FakeOpenRouter } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll } from "./helpers";

const fake = new FakeOpenRouter();
const FAST = { pollMs: 5, deadlineMs: 2000 };
const FIRST = { number: 1, isLast: false };
const VIDEO = Buffer.from("fake-mp4-bytes-for-tests");
const ALLOWED = { allowed: true, reason: "ok" };
let avatarId = "";

function provider() {
  return new OpenRouterProvider("test-key", fake.url);
}

async function openSession(code = "human") {
  const cookie = await kioskCookie(code);
  const response = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
  const { id } = (await response.json()) as { id: string };
  await consentPost(
    call(`/api/sessions/${id}/consent`, {
      cookie,
      body: { accepted: true, policyVersion: CONSENT_POLICY_VERSION },
    }),
    params(id),
  );
  return { id, cookie };
}

async function kiosk(code = "human") {
  const row = await kioskByCode(code);
  const config = await db.kioskConfig.findUniqueOrThrow({ where: { kioskId: row.id } });
  return { ...row, config };
}

/** Starts a video through the service so the script check uses the fake provider. */
async function submit(id: string, script = "สวัสดีครับ ยินดีต้อนรับ") {
  fake.chat.push(chatReply(ALLOWED));
  return startVideo(id, await kiosk(), { avatarId, topic: "event", script }, provider());
}

function finishedVideo() {
  fake.videoSubmits.push({ body: { id: "vid-1", status: "pending" } });
  fake.videoPolls.push({ body: { status: "in_progress" } }, { body: { status: "completed", usage: { cost: 0.2 } } });
  fake.videoContent.push({ bytes: VIDEO });
}

beforeAll(() => fake.start());
beforeEach(async () => {
  fake.reset();
  await resetAll();
  await db.avatarPreset.deleteMany();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  const avatar = await db.avatarPreset.create({
    data: {
      name: "พิธีกรชาย",
      imagePath: "/avatars/presenter-a.jpg",
      voiceId: "voice-orus",
      licenseNote: "test",
      licenseVerified: true,
      enabled: true,
    },
  });
  avatarId = avatar.id;
});
afterAll(async () => {
  await fake.stop();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
  redis().disconnect();
});

describe("presenters", () => {
  it("offers only presenters whose rights are confirmed", async () => {
    await db.avatarPreset.create({
      data: { name: "ยังไม่ตรวจ", imagePath: "/x.jpg", voiceId: "v", licenseNote: "", licenseVerified: false, enabled: true },
    });
    await db.avatarPreset.create({
      data: { name: "ไม่มีเสียง", imagePath: "/y.jpg", voiceId: "", licenseNote: "", licenseVerified: true, enabled: true },
    });
    const response = await optionsGet(call("/x", { cookie: await kioskCookie("human") }), undefined);
    const body = (await response.json()) as { avatars: { name: string }[] };
    expect(body.avatars.map((avatar) => avatar.name)).toEqual(["พิธีกรชาย"]);
  });

  it("refuses an unverified presenter even if asked for directly", async () => {
    await db.avatarPreset.update({ where: { id: avatarId }, data: { licenseVerified: false } });
    const { id, cookie } = await openSession();
    const response = await generatePost(
      call("/x", { cookie, body: { sessionId: id, avatarId, topic: "event", script: "สวัสดี" } }),
      undefined,
    );
    expect(response.status).toBe(400);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("script", () => {
  it("writes a script and returns to editing", async () => {
    const { id, cookie } = await openSession();
    const response = await scriptPost(
      call("/x", { cookie, body: { sessionId: id, avatarId, topic: "event", idea: "งานวันเด็ก" } }),
      undefined,
    );
    const { jobId } = (await response.json()) as { jobId: string };
    fake.chat.push(chatReply({ script: "สวัสดีครับ ".repeat(40) }));
    await runAiJob(jobId, FIRST, provider());

    const job = await jobGet(call("/x", { cookie }), params(jobId));
    const output = ((await job.json()) as { output: { script: string } }).output;
    expect(output.script.length).toBeLessThanOrEqual(160);
    // Cut between words, never inside one.
    expect(output.script).toMatch(/(สวัสดี|ครับ)$/);
    expect("สวัสดีครับ ".repeat(40).startsWith(output.script)).toBe(true);
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("ACTIVITY");
  });

  it("refuses a script that impersonates someone, with a reason the visitor can act on", async () => {
    fake.chat.push(chatReply({ allowed: false, reason: "impersonation" }));
    await expect(checkScript("ผมคือนายกรัฐมนตรี", await kiosk(), provider())).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("บุคคลจริง"),
    });
  });

  it("treats an unreadable check as a refusal, never as permission", async () => {
    fake.chat.push(chatReply({ verdict: "fine" }));
    await expect(checkScript("สวัสดี", await kiosk(), provider())).rejects.toMatchObject({ status: 503 });
  });

  it("starts no paid video when the check refuses", async () => {
    const { id } = await openSession();
    fake.chat.push(chatReply({ allowed: false, reason: "harmful" }));
    await expect(
      startVideo(id, await kiosk(), { avatarId, topic: "event", script: "x" }, provider()),
    ).rejects.toMatchObject({ code: "SCRIPT_REJECTED" });
    expect(await db.aiJob.count()).toBe(0);
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("ACTIVITY");
  });

  it("rejects an over-long script before anything else", async () => {
    const { id, cookie } = await openSession();
    const response = await generatePost(
      call("/x", { cookie, body: { sessionId: id, avatarId, topic: "event", script: "ก".repeat(161) } }),
      undefined,
    );
    expect(response.status).toBe(400);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("video", () => {
  it("records the cost of the script check", async () => {
    const { id } = await openSession();
    await submit(id);
    expect(await db.aiUsage.count({ where: { sessionId: id } })).toBe(1);
  });

  it("returns a QR at once, so the visitor does not wait", async () => {
    const { id } = await openSession();
    const { svg, jobId } = await submit(id);
    expect(svg).toContain("<svg");
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("QR_CODE");
    const job = await db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.downloadTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(job.status).toBe("PENDING");
  });

  it("allows one video per visitor", async () => {
    const { id } = await openSession();
    await submit(id);
    await db.session.update({ where: { id }, data: { stage: "ACTIVITY" } });
    await expect(submit(id)).rejects.toMatchObject({ code: "GENERATION_LIMIT_REACHED" });
  });

  it("sends the presenter photo, the script and the voice, then stores the MP4", async () => {
    const { id } = await openSession();
    const { jobId } = await submit(id);
    finishedVideo();
    await runAiJob(jobId, FIRST, provider(), FAST);

    const sent = fake.requests.find((request) => request.path.endsWith("/videos"))?.body as {
      prompt: string;
      aspect_ratio: string;
      input_references: { image_url: { url: string } }[];
      provider: unknown;
    };
    expect(sent.prompt).toBe("สวัสดีครับ ยินดีต้อนรับ");
    expect(sent.aspect_ratio).toBe("9:16");
    expect(sent.input_references[0]?.image_url.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(sent.provider).toEqual({ options: { heygen: { voice_id: "voice-orus" } } });

    const video = await db.artifact.findFirstOrThrow({ where: { jobId, label: "video" } });
    expect(video.mimeType).toBe("video/mp4");
    expect(existsSync(resolveStoragePath(video.storagePath))).toBe(true);
    const usage = await db.aiUsage.findFirstOrThrow({ where: { jobId } });
    expect(Number(usage.costUsd)).toBeCloseTo(0.2);
  });

  it("keeps working after the kiosk has moved on to the next visitor", async () => {
    const { id, cookie } = await openSession();
    const { jobId } = await submit(id);
    await endPost(call("/x", { cookie, body: { reason: "COMPLETED" } }), params(id));
    finishedVideo();
    await runAiJob(jobId, FIRST, provider(), FAST);
    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("SUCCEEDED");
  });

  it("a retry resumes the same paid job instead of buying another", async () => {
    const { id } = await openSession();
    const { jobId } = await submit(id);
    fake.videoSubmits.push({ body: { id: "vid-1" } });
    fake.videoPolls.push({ status: 502, body: {} });
    await expect(runAiJob(jobId, FIRST, provider(), FAST)).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).externalId).toBe("vid-1");

    fake.videoPolls.push({ body: { status: "completed", usage: { cost: 0.2 } } });
    fake.videoContent.push({ bytes: VIDEO });
    await runAiJob(jobId, { number: 2, isLast: false }, provider(), FAST);

    expect(fake.count("/videos")).toBe(1);
    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("SUCCEEDED");
  });

  it("marks a provider failure as failed, never as a fake success", async () => {
    const { id } = await openSession();
    const { jobId } = await submit(id);
    fake.videoSubmits.push({ body: { id: "vid-2" } });
    fake.videoPolls.push({ body: { status: "failed", error: "Content policy" } });
    await runAiJob(jobId, FIRST, provider(), FAST);

    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("FAILED");
    expect(await db.artifact.count({ where: { jobId } })).toBe(0);
  });
});

describe("video link", () => {
  async function linkFor(jobId: string) {
    const token = `token-${jobId}`;
    await db.aiJob.update({ where: { id: jobId }, data: { downloadTokenHash: hashDownloadToken(token) } });
    return token;
  }

  it("says pending, then failed, then serves the video", async () => {
    const { id } = await openSession();
    const { jobId } = await submit(id);
    const token = await linkFor(jobId);
    const context = { params: Promise.resolve({ token }) };

    const pending = await downloadGet(call("/x"), context);
    expect(pending.status).toBe(409);

    finishedVideo();
    await runAiJob(jobId, FIRST, provider(), FAST);
    const ready = await downloadGet(call("/x"), context);
    expect(ready.status).toBe(200);
    expect(ready.headers.get("content-type")).toBe("video/mp4");
    expect(ready.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await ready.arrayBuffer()).equals(VIDEO)).toBe(true);
  });

  it("answers byte ranges, which phones need to play video", async () => {
    const { id } = await openSession();
    const { jobId } = await submit(id);
    const token = await linkFor(jobId);
    finishedVideo();
    await runAiJob(jobId, FIRST, provider(), FAST);

    const request = call("/x");
    request.headers.set("range", "bytes=0-3");
    const part = await downloadGet(request, { params: Promise.resolve({ token }) });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 0-3/${VIDEO.length}`);
    expect(Buffer.from(await part.arrayBuffer()).toString()).toBe("fake");
  });

  it("reports a failed video honestly", async () => {
    const { id } = await openSession();
    const { jobId } = await submit(id);
    const token = await linkFor(jobId);
    await db.aiJob.update({ where: { id: jobId }, data: { status: "FAILED" } });
    const response = await downloadGet(call("/x"), { params: Promise.resolve({ token }) });
    expect(response.status).toBe(410);
  });
});
