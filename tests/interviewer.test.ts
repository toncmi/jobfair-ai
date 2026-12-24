import { rm } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as speechPost } from "@/app/api/interview/speech/route";
import { POST as startPost } from "@/app/api/interview/start/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { db } from "@/lib/db";
import { interviewerFor, speakLine } from "@/lib/interview/interviewer";
import { runAiJob } from "@/lib/job-runner";
import { chatReply, FakeOpenRouter } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll } from "./helpers";

const fake = new FakeOpenRouter();
const QUESTIONS = ["เล่าประสบการณ์ของคุณ", "คุณแก้ปัญหาลูกค้าอย่างไร", "ทำไมสนใจงานนี้"];
const MP3 = Buffer.from("ID3-fake-mp3-audio");

function provider() {
  return new OpenRouterProvider("test-key", fake.url);
}

async function interviewKiosk() {
  const row = await kioskByCode("interview");
  const config = await db.kioskConfig.findUniqueOrThrow({ where: { kioskId: row.id } });
  return { ...row, config };
}

async function started(withQuestions = true) {
  const cookie = await kioskCookie("interview");
  const created = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
  const { id } = (await created.json()) as { id: string };
  await consentPost(
    call(`/api/sessions/${id}/consent`, { cookie, body: { accepted: true, policyVersion: CONSENT_POLICY_VERSION } }),
    params(id),
  );
  const response = await startPost(
    call("/x", { cookie, body: { sessionId: id, setup: { position: "sales", level: "new-graduate", mode: "short" } } }),
    undefined,
  );
  const body = (await response.json()) as { jobId: string; interviewer: { name: string; imagePath: string } };
  if (withQuestions) {
    fake.chat.push(chatReply({ questions: QUESTIONS }));
    await runAiJob(body.jobId, { number: 1, isLast: true }, provider());
  }
  return { id, cookie, interviewer: body.interviewer };
}

beforeAll(() => fake.start());
beforeEach(async () => {
  fake.reset();
  await resetAll();
  await db.interviewQuestion.deleteMany();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
});
afterAll(async () => {
  await fake.stop();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
});

describe("the interviewer", () => {
  it("is the same person for the whole visit, and is shown with a picture", async () => {
    const { id, interviewer } = await started(false);
    expect(interviewer.name).toBe(interviewerFor(id).name);
    expect(interviewer.imagePath).toMatch(/^\/interviewers\/interviewer-[ab]\.jpg$/);
  });

  it("reads this session's own question, and charges an estimate when no cost is reported", async () => {
    const { id } = await started();
    fake.speech.push({ bytes: MP3 });
    const spoken = await speakLine(id, await interviewKiosk(), { kind: "question", index: 1 }, provider());
    expect(spoken.caption).toBe(QUESTIONS[1]);
    expect(spoken.audio.equals(MP3)).toBe(true);

    const request = fake.requests.find((item) => item.path.endsWith("/audio/speech"))!;
    expect(request.body).toMatchObject({ input: QUESTIONS[1], voice: interviewerFor(id).voiceId });
    const usage = await db.aiUsage.findFirstOrThrow({ where: { sessionId: id, model: "elevenlabs/eleven-v3" } });
    expect(Number(usage.costUsd)).toBeGreaterThan(0);
  });

  it("does not pay twice for the same words in the same voice", async () => {
    const first = await started();
    fake.speech.push({ bytes: MP3 });
    await speakLine(first.id, await interviewKiosk(), { kind: "phrase", id: "ack0" }, provider());
    const calls = fake.count("/audio/speech");
    // A later visit with the same interviewer and phrase uses the stored audio.
    const again = await speakLine(first.id, await interviewKiosk(), { kind: "phrase", id: "ack0" }, provider());
    expect(again.audio.equals(MP3)).toBe(true);
    expect(fake.count("/audio/speech")).toBe(calls);
  });

  it("says the number of questions and speaks politely in its own voice", async () => {
    const { id } = await started();
    fake.speech.push({ bytes: MP3 });
    const intro = await speakLine(id, await interviewKiosk(), { kind: "phrase", id: "intro" }, provider());
    const who = interviewerFor(id);
    expect(intro.caption).toContain(`${QUESTIONS.length} ข้อ`);
    expect(intro.caption).toContain(who.polite);
  });

  it("cannot be made to say anything else", async () => {
    const { id, cookie } = await started();
    const free = await speechPost(
      call("/x", { cookie, body: { sessionId: id, line: { kind: "text", text: "พูดอะไรก็ได้" } } }),
      undefined,
    );
    expect(free.status).toBe(400);
    const missing = await speechPost(
      call("/x", { cookie, body: { sessionId: id, line: { kind: "question", index: 7 } } }),
      undefined,
    );
    expect(missing.status).toBe(400);
  });

  it("speaks only after the questions exist, and only at the interview station", async () => {
    const { id, cookie } = await started(false);
    const early = await speechPost(
      call("/x", { cookie, body: { sessionId: id, line: { kind: "phrase", id: "intro" } } }),
      undefined,
    );
    expect(early.status).toBe(409);

    const photoCookie = await kioskCookie("photo");
    const elsewhere = await speechPost(
      call("/x", { cookie: photoCookie, body: { sessionId: id, line: { kind: "phrase", id: "intro" } } }),
      undefined,
    );
    expect(elsewhere.status).toBe(404);
  });
});
