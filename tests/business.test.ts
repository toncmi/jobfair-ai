import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as downloadGet } from "@/app/api/artifacts/[token]/route";
import { POST as generatePost } from "@/app/api/business/generate/route";
import { GET as optionsGet } from "@/app/api/business/options/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { GET as previewGet } from "@/app/api/sessions/[id]/artifacts/[artifactId]/route";
import { POST as endPost } from "@/app/api/sessions/[id]/end/route";
import { POST as qrPost } from "@/app/api/sessions/[id]/qr/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { AiError } from "@/lib/ai";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { hashDownloadToken } from "@/lib/artifacts";
import { renderBrandKit } from "@/lib/business/kit-pdf";
import { wrapThai } from "@/lib/pdf/thai-doc";
import { PLAN_SCHEMA } from "@/lib/business/prompts";
import { runAiJob } from "@/lib/job-runner";
import { db } from "@/lib/db";
import { purgeExpiredArtifacts } from "@/lib/maintenance";
import { redis } from "@/lib/redis";
import { resolveStoragePath } from "@/lib/storage";
import { chatReply, FakeOpenRouter, imageReply, VALID_PLAN } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll } from "./helpers";

const fake = new FakeOpenRouter();
let categoryId = "";

function provider() {
  return new OpenRouterProvider("test-key", fake.url);
}

const LAST = { number: 3, isLast: true };
const FIRST = { number: 1, isLast: false };

async function openSession(code = "business", consent = true) {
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

function brief() {
  return { categoryId, shopName: "บ้านสวน", audience: "families", style: "friendly" };
}

async function startPlan(id: string, cookie: string) {
  return generatePost(
    call("/api/business/generate", { cookie, body: { step: "plan", sessionId: id, brief: brief() } }),
    undefined,
  );
}

async function jobIdFrom(response: Response) {
  expect(response.status).toBe(202);
  return ((await response.json()) as { jobId: string }).jobId;
}

/** Runs the plan step and leaves the session on the review stage. */
async function planDone(id: string, cookie: string) {
  const jobId = await jobIdFrom(await startPlan(id, cookie));
  fake.chat.push(chatReply(VALID_PLAN));
  await runAiJob(jobId, FIRST, provider());
  return jobId;
}

async function startAssets(id: string, cookie: string, review = { brandName: "ร้านแก้ไขแล้ว", slogan: "สโลแกนใหม่" }) {
  return generatePost(
    call("/api/business/generate", { cookie, body: { step: "assets", sessionId: id, review } }),
    undefined,
  );
}

async function assetsDone(id: string, cookie: string) {
  await planDone(id, cookie);
  const jobId = await jobIdFrom(await startAssets(id, cookie));
  fake.images.push(imageReply(), imageReply());
  await runAiJob(jobId, FIRST, provider());
  return jobId;
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

beforeAll(() => fake.start());
beforeEach(async () => {
  fake.reset();
  await resetAll();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  const category = await db.businessCategory.create({
    data: { slug: "coffee-shop", nameTh: "ร้านกาแฟ" },
  });
  categoryId = category.id;
});
afterAll(async () => {
  await fake.stop();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
  redis().disconnect();
});

describe("OpenRouter adapter", () => {
  it("sends the key server-side and the schema in strict mode", async () => {
    fake.chat.push(chatReply({ ok: true }));
    await provider().generateJson({
      model: "m",
      system: "s",
      prompt: "p",
      schemaName: "n",
      schema: { type: "object" },
    });
    const [request] = fake.requests;
    expect(request?.auth).toBe("Bearer test-key");
    expect(request?.body).toMatchObject({
      response_format: { type: "json_schema", json_schema: { strict: true } },
      provider: { require_parameters: true },
    });
  });

  it("reports provider cost and tokens", async () => {
    fake.images.push(imageReply(0.05));
    const { usage, image } = await provider().generateImage({
      model: "m",
      prompt: "p",
      aspectRatio: "1:1",
    });
    expect(usage).toMatchObject({ costUsd: 0.05, outputTokens: 1120, provider: "openrouter" });
    expect(image.mimeType).toBe("image/png");
    expect(fake.requests[0]?.path).toBe("/api/v1/images");
  });

  it.each([
    [402, "AI_OUT_OF_CREDIT", false],
    [429, "AI_RATE_LIMITED", true],
    [400, "AI_REJECTED", false],
    [502, "AI_UNAVAILABLE", true],
  ])("treats HTTP %i as %s", async (status, code, retryable) => {
    fake.images.push({ status, body: { error: { message: "secret provider detail" } } });
    const error = await provider()
      .generateImage({ model: "m", prompt: "p", aspectRatio: "1:1" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiError);
    expect(error).toMatchObject({ code, retryable });
    expect((error as Error).message).not.toContain("secret");
  });

  it("times out instead of waiting forever", async () => {
    fake.chat.push({ delayMs: 500, body: {} });
    await expect(
      provider().generateJson({
        model: "m",
        system: "s",
        prompt: "p",
        schemaName: "n",
        schema: {},
        timeoutMs: 50,
      }),
    ).rejects.toMatchObject({ code: "AI_TIMEOUT", retryable: true });
  });

  it("refuses to call anything without a key", async () => {
    await expect(
      new OpenRouterProvider(undefined, fake.url).generateImage({
        model: "m",
        prompt: "p",
        aspectRatio: "1:1",
      }),
    ).rejects.toMatchObject({ code: "AI_NOT_CONFIGURED" });
    expect(fake.requests).toHaveLength(0);
  });

  it("uses a strict schema: every object forbids extra fields", () => {
    expect(PLAN_SCHEMA).toMatchObject({ type: "object", additionalProperties: false });
    expect((PLAN_SCHEMA as { required: string[] }).required).toContain("logoPrompt");
  });
});

describe("plan step", () => {
  it("lists choices for a registered kiosk only", async () => {
    expect((await optionsGet(call("/api/business/options"), undefined)).status).toBe(401);
    const response = await optionsGet(
      call("/api/business/options", { cookie: await kioskCookie("business") }),
      undefined,
    );
    const body = (await response.json()) as { categories: { nameTh: string }[] };
    expect(body.categories[0]?.nameTh).toBe("ร้านกาแฟ");
  });

  it("will not start before consent", async () => {
    const { id, cookie } = await openSession("business", false);
    const response = await startPlan(id, cookie);
    expect(response.status).toBe(409);
    expect(await db.aiJob.count()).toBe(0);
  });

  it("belongs to the Business kiosk only", async () => {
    const { id, cookie } = await openSession("photo");
    expect((await startPlan(id, cookie)).status).toBe(404);
  });

  it("rejects invalid choices before spending anything", async () => {
    const { id, cookie } = await openSession();
    const bad = await generatePost(
      call("/api/business/generate", {
        cookie,
        body: { step: "plan", sessionId: id, brief: { ...brief(), audience: "hackers" } },
      }),
      undefined,
    );
    expect(bad.status).toBe(400);
    const long = await generatePost(
      call("/api/business/generate", {
        cookie,
        body: { step: "plan", sessionId: id, brief: { ...brief(), shopName: "ก".repeat(41) } },
      }),
      undefined,
    );
    expect(long.status).toBe(400);
    expect(await db.aiJob.count()).toBe(0);
  });

  it("stores a schema-valid plan, records cost, and returns to review", async () => {
    const { id, cookie } = await openSession();
    const jobId = await planDone(id, cookie);

    const response = await jobGet(call(`/api/jobs/${jobId}`, { cookie }), params(jobId));
    const job = (await response.json()) as { status: string; output: typeof VALID_PLAN };
    expect(job.status).toBe("SUCCEEDED");
    expect(job.output.brandName).toBe(VALID_PLAN.brandName);

    const session = await db.session.findUniqueOrThrow({ where: { id } });
    expect(session.stage).toBe("ACTIVITY");
    const usage = await db.aiUsage.findFirstOrThrow({ where: { sessionId: id } });
    expect(Number(usage.costUsd)).toBeCloseTo(0.001);
  });

  it("passes the visitor's text as data inside the prompt", async () => {
    const { id, cookie } = await openSession();
    await planDone(id, cookie);
    const messages = fake.requests[0]?.body.messages as { role: string; content: string }[];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).not.toContain("บ้านสวน");
    expect(messages[1]?.content).toContain("บ้านสวน");
  });

  it("keeps a plan that only has too many list items, as a real model returned", async () => {
    const { id, cookie } = await openSession();
    const jobId = await jobIdFrom(await startPlan(id, cookie));
    fake.chat.push(
      chatReply({ ...VALID_PLAN, marketingSteps: ["1", "2", "3", "4", "5", "6"] }),
    );
    await runAiJob(jobId, FIRST, provider());
    const job = await db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("SUCCEEDED");
    expect((job.output as { marketingSteps: string[] }).marketingSteps).toHaveLength(5);
  });

  it("retries output that breaks the schema, then fails with a clear code", async () => {
    const { id, cookie } = await openSession();
    const jobId = await jobIdFrom(await startPlan(id, cookie));

    fake.chat.push(chatReply({ brandName: "ไม่ครบ" }));
    await expect(runAiJob(jobId, FIRST, provider())).rejects.toMatchObject({
      code: "AI_BAD_OUTPUT",
    });
    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("RUNNING");

    fake.chat.push(chatReply({ brandName: "ไม่ครบ" }));
    await runAiJob(jobId, LAST, provider());
    const job = await db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("FAILED");
    expect(job.errorCode).toBe("AI_BAD_OUTPUT");
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("ACTIVITY");
  });

  it("does not retry errors that cannot succeed", async () => {
    const { id, cookie } = await openSession();
    const jobId = await jobIdFrom(await startPlan(id, cookie));
    fake.chat.push({ status: 402, body: {} });
    await runAiJob(jobId, FIRST, provider());
    const job = await db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("FAILED");
    expect(job.errorCode).toBe("AI_OUT_OF_CREDIT");
  });

  it("stops at the generation limit", async () => {
    const { id, cookie } = await openSession();
    const kiosk = await kioskByCode("business");
    await db.kioskConfig.update({
      where: { kioskId: kiosk.id },
      data: { maxGenerationsPerSession: 1 },
    });
    await planDone(id, cookie);
    const response = await startPlan(id, cookie);
    expect(response.status).toBe(429);
    expect(await errorCode(response)).toBe("GENERATION_LIMIT_REACHED");
  });

  it("refuses new work once the budget is spent", async () => {
    const { id, cookie } = await openSession();
    const kiosk = await kioskByCode("business");
    await planDone(id, cookie);
    // Set after the first plan, which spent $0.001: the next plan's estimate no longer fits.
    await db.kioskConfig.update({ where: { kioskId: kiosk.id }, data: { budgetLimitUsd: 0.001 } });
    const response = await startPlan(id, cookie);
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("BUDGET_EXCEEDED");
  });

  it("keeps working after the kiosk resets", async () => {
    const { id, cookie } = await openSession();
    const jobId = await jobIdFrom(await startPlan(id, cookie));
    await endPost(
      call(`/api/sessions/${id}/end`, { cookie, body: { reason: "CANCELLED" } }),
      params(id),
    );

    fake.chat.push(chatReply(VALID_PLAN));
    await runAiJob(jobId, FIRST, provider());

    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("SUCCEEDED");
    // The result is never shown on the kiosk again.
    const response = await jobGet(call(`/api/jobs/${jobId}`, { cookie }), params(jobId));
    expect(response.status).toBe(404);
  });

  it("hides one kiosk's job from another", async () => {
    const { id, cookie } = await openSession();
    const jobId = await planDone(id, cookie);
    const other = await kioskCookie("photo");
    const response = await jobGet(call(`/api/jobs/${jobId}`, { cookie: other }), params(jobId));
    expect(response.status).toBe(404);
  });
});

describe("images and Brand Starter Kit", () => {
  it("will not generate images before a plan exists", async () => {
    const { id, cookie } = await openSession();
    const response = await startAssets(id, cookie);
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("PLAN_REQUIRED");
    expect(fake.count("/images")).toBe(0);
  });

  it("uses the visitor's edited wording and creates logo, ad and PDF", async () => {
    const { id, cookie } = await openSession();
    const jobId = await assetsDone(id, cookie);

    const job = await db.aiJob.findUniqueOrThrow({
      where: { id: jobId },
      include: { artifacts: true },
    });
    expect(job.status).toBe("SUCCEEDED");
    expect((job.output as { brandName: string }).brandName).toBe("ร้านแก้ไขแล้ว");
    expect(job.artifacts.map((artifact) => artifact.label).sort()).toEqual(["ad", "card", "kit", "logo"]);
    for (const artifact of job.artifacts) {
      expect(existsSync(resolveStoragePath(artifact.storagePath))).toBe(true);
      expect(artifact.expiresAt.getTime()).toBeGreaterThan(Date.now());
    }
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("RESULT");
  });

  it("tells the image model not to draw text", async () => {
    const { id, cookie } = await openSession();
    await assetsDone(id, cookie);
    const prompts = fake.requests
      .filter((request) => request.path.endsWith("/images"))
      .map((request) => request.body.prompt as string);
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) expect(prompt).toContain("no text");
  });

  it("a retry reuses the image that already succeeded", async () => {
    const { id, cookie } = await openSession();
    await planDone(id, cookie);
    const jobId = await jobIdFrom(await startAssets(id, cookie));

    fake.images.push(imageReply(), { status: 502, body: {} });
    await expect(runAiJob(jobId, FIRST, provider())).rejects.toMatchObject({
      code: "AI_UNAVAILABLE",
    });
    expect(fake.count("/images")).toBe(2);

    fake.images.push(imageReply());
    await runAiJob(jobId, { number: 2, isLast: false }, provider());

    expect(fake.count("/images")).toBe(3);
    // Logo and advert once each, plus the share card drawn from them.
    expect(await db.artifact.count({ where: { jobId, kind: "IMAGE", label: { in: ["logo", "ad"] } } })).toBe(2);
    expect(await db.artifact.count({ where: { jobId, label: "card" } })).toBe(1);
    expect((await db.aiJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("SUCCEEDED");
  });

  it("a final failure removes partial files and lets the visitor try again", async () => {
    const { id, cookie } = await openSession();
    await planDone(id, cookie);
    const jobId = await jobIdFrom(await startAssets(id, cookie));

    fake.images.push(imageReply(), { status: 400, body: {} });
    await runAiJob(jobId, LAST, provider());

    const artifacts = await db.artifact.findMany({ where: { jobId } });
    expect(artifacts.length).toBeGreaterThan(0);
    for (const artifact of artifacts) {
      expect(artifact.deletedAt).not.toBeNull();
      expect(existsSync(resolveStoragePath(artifact.storagePath))).toBe(false);
    }
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("ACTIVITY");
    expect((await startAssets(id, cookie)).status).toBe(202);
  });

  it("previews files only to the open session on its own kiosk", async () => {
    const { id, cookie } = await openSession();
    const jobId = await assetsDone(id, cookie);
    const artifact = await db.artifact.findFirstOrThrow({ where: { jobId, label: "logo" } });
    const context = { params: Promise.resolve({ id, artifactId: artifact.id }) };

    const own = await previewGet(call("/x", { cookie }), context);
    expect(own.status).toBe(200);
    expect(own.headers.get("content-type")).toBe("image/png");

    const other = await previewGet(call("/x", { cookie: await kioskCookie("photo") }), context);
    expect(other.status).toBe(404);

    await endPost(call("/x", { cookie, body: { reason: "COMPLETED" } }), params(id));
    expect((await previewGet(call("/x", { cookie }), context)).status).toBe(410);
  });
});

describe("QR delivery", () => {
  async function issue(id: string, cookie: string) {
    const response = await qrPost(call("/x", { cookie, body: {} }), params(id));
    expect(response.status).toBe(200);
    return (await response.json()) as { svg: string };
  }

  /** Reads the token back through our own hash, as a phone scanning the QR would hold it. */
  async function mintToken(jobId: string) {
    const token = `known-token-${jobId}`;
    await db.artifact.updateMany({
      where: { jobId, label: "kit" },
      data: { downloadTokenHash: hashDownloadToken(token) },
    });
    return token;
  }

  it("refuses a QR before the result exists", async () => {
    const { id, cookie } = await openSession();
    const response = await qrPost(call("/x", { cookie, body: {} }), params(id));
    expect(response.status).toBe(409);
  });

  it("issues an SVG and stores only a hash of the token", async () => {
    const { id, cookie } = await openSession();
    const jobId = await assetsDone(id, cookie);
    const { svg } = await issue(id, cookie);
    expect(svg).toContain("<svg");
    expect(svg).not.toContain(id);

    const kit = await db.artifact.findFirstOrThrow({ where: { jobId, label: "kit" } });
    expect(kit.downloadTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await db.session.findUniqueOrThrow({ where: { id } })).stage).toBe("QR_CODE");
  });

  it("downloads the kit and its images, and counts the download", async () => {
    const { id, cookie } = await openSession();
    const jobId = await assetsDone(id, cookie);
    const token = await mintToken(jobId);
    const context = { params: Promise.resolve({ token }) };

    const pdf = await downloadGet(call(`/api/artifacts/${token}`), context);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF");

    const logo = await db.artifact.findFirstOrThrow({ where: { jobId, label: "logo" } });
    const image = await downloadGet(call(`/api/artifacts/${token}?file=${logo.id}`), context);
    expect(image.headers.get("content-type")).toBe("image/png");

    const kit = await db.artifact.findFirstOrThrow({ where: { jobId, label: "kit" } });
    expect(kit.downloadCount).toBe(1);
  });

  it("a token cannot open another visitor's file", async () => {
    const first = await openSession();
    const firstJob = await assetsDone(first.id, first.cookie);
    const second = await openSession();
    const secondJob = await assetsDone(second.id, second.cookie);

    const token = await mintToken(firstJob);
    const stranger = await db.artifact.findFirstOrThrow({
      where: { jobId: secondJob, label: "logo" },
    });
    const response = await downloadGet(
      call(`/api/artifacts/${token}?file=${stranger.id}`),
      { params: Promise.resolve({ token }) },
    );
    expect(response.status).toBe(404);
  });

  it("stops working after expiry, and the purge deletes the files", async () => {
    const { id, cookie } = await openSession();
    const jobId = await assetsDone(id, cookie);
    const token = await mintToken(jobId);
    await db.artifact.updateMany({ where: { jobId }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const response = await downloadGet(call("/x"), { params: Promise.resolve({ token }) });
    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("LINK_EXPIRED");

    // Logo, advert, share card and kit.
    expect((await purgeExpiredArtifacts()).deleted).toBe(4);
    const files = await db.artifact.findMany({ where: { jobId } });
    for (const file of files) expect(existsSync(resolveStoragePath(file.storagePath))).toBe(false);
  });

  it("rejects unknown tokens and limits guessing", async () => {
    let last = 0;
    for (let i = 0; i < 61; i += 1) {
      const response = await downloadGet(call("/x", { ip: "203.0.113.5" }), {
        params: Promise.resolve({ token: `guess-${i}` }),
      });
      last = response.status;
    }
    expect(last).toBe(429);
  });
});

describe("PDF", () => {
  it("wraps Thai at word boundaries without losing text", () => {
    const text = "ร้านกาแฟเล็กๆ ที่ใช้เมล็ดจากเกษตรกรในท้องถิ่น เน้นบรรยากาศอบอุ่น";
    const lines = wrapThai(text, (line) => line.length <= 20);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("").replaceAll(" ", "")).toBe(text.replaceAll(" ", ""));
    expect(lines.every((line) => line.length <= 22)).toBe(true);
  });

  it("moves down the page as it writes, so long content reaches a second page", async () => {
    const long = "ร้านกาแฟเล็กๆ ที่ใช้เมล็ดจากเกษตรกรในท้องถิ่น ".repeat(4);
    const pdf = await renderBrandKit(
      {
        ...VALID_PLAN,
        concept: long,
        salesChannels: Array.from({ length: 4 }, () => ({ name: "หน้าร้าน", reason: long })),
        marketingSteps: Array.from({ length: 5 }, () => long),
      },
      {},
      "ร้านกาแฟ",
    );
    const pages = pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThanOrEqual(2);
  });

  it("renders without images when one is unavailable", async () => {
    const pdf = await renderBrandKit(VALID_PLAN, {}, "ร้านกาแฟ");
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});
