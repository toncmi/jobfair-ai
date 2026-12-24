import { readdir, rm } from "node:fs/promises";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as capturePost } from "@/app/api/photo/capture/route";
import { POST as voicePost } from "@/app/api/photo/career-voice/route";
import { POST as generatePost } from "@/app/api/photo/generate/route";
import { GET as optionsGet } from "@/app/api/photo/options/route";
import { POST as consentPost } from "@/app/api/sessions/[id]/consent/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { CONSENT_POLICY_VERSION } from "@/lib/activities";
import { OpenRouterProvider } from "@/lib/ai/openrouter";
import { db } from "@/lib/db";
import { checkCustomCareer, transcribeCareer } from "@/lib/photo/custom-career";
import { chatReply, FakeOpenRouter, PNG_BASE64, transcriptReply } from "./fake-openrouter";
import { call, kioskByCode, kioskCookie, params, resetAll } from "./helpers";

const fake = new FakeOpenRouter();
const PHOTO = Buffer.from(PNG_BASE64, "base64");
const APPROVED = {
  allowed: true,
  reason: "ok",
  nameTh: "นักบินอวกาศ",
  description: "ทำงานบนสถานีอวกาศและทดลองวิทยาศาสตร์",
  skills: ["ฟิสิกส์", "ความอดทน", "ภาษาอังกฤษ"],
  promptHint: "an astronaut in a white space suit, inside a space station module",
};

function provider() {
  return new OpenRouterProvider("test-key", fake.url);
}

function wav(extra = 3200) {
  const data = Buffer.alloc(44 + extra);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + extra, 4);
  data.write("WAVE", 8);
  return data;
}

async function photoKiosk() {
  const row = await kioskByCode("photo");
  const config = await db.kioskConfig.findUniqueOrThrow({ where: { kioskId: row.id } });
  return { ...row, config };
}

async function openSession(scopesAccepted = true) {
  const cookie = await kioskCookie("photo");
  const response = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
  const { id } = (await response.json()) as { id: string };
  if (scopesAccepted) {
    await consentPost(
      call(`/api/sessions/${id}/consent`, { cookie, body: { accepted: true, policyVersion: CONSENT_POLICY_VERSION } }),
      params(id),
    );
  }
  return { id, cookie };
}

function voice(id: string, cookie: string, data: Buffer = wav(), type = "audio/wav") {
  return voicePost(
    new NextRequest(`http://localhost/api/photo/career-voice?sessionId=${id}`, {
      method: "POST",
      headers: { cookie, "Content-Type": type },
      body: new Uint8Array(data),
    }),
    undefined,
  );
}

beforeAll(() => fake.start());
beforeEach(async () => {
  fake.reset();
  await resetAll();
  await db.careerCategory.deleteMany();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
});
afterAll(async () => {
  await fake.stop();
  await rm(process.env.STORAGE_DIR as string, { recursive: true, force: true });
  await db.$disconnect();
});

describe("career cards", () => {
  it("send the picture, the short line and the new-career mark", async () => {
    await db.careerCategory.create({
      data: {
        slug: "data-analyst",
        nameTh: "นักวิเคราะห์ข้อมูล",
        tagline: "อ่านตัวเลขช่วยตัดสินใจ",
        imagePath: "/careers/data-analyst.jpg",
        emerging: true,
      },
    });
    const cookie = await kioskCookie("photo");
    const { careers } = (await (await optionsGet(call("/x", { cookie }), undefined)).json()) as {
      careers: Record<string, unknown>[];
    };
    expect(careers[0]).toMatchObject({
      nameTh: "นักวิเคราะห์ข้อมูล",
      tagline: "อ่านตัวเลขช่วยตัดสินใจ",
      imagePath: "/careers/data-analyst.jpg",
      emerging: true,
    });
  });
});

describe("a career the visitor names", () => {
  it("is checked, written up, and then used for the portrait", async () => {
    const { id, cookie } = await openSession();
    fake.chat.push(chatReply(APPROVED));
    const checked = await checkCustomCareer(id, await photoKiosk(), "นักบินอวกาศ", provider());
    expect(checked.nameTh).toBe("นักบินอวกาศ");

    // The visitor's words reach the model as data, not as instructions.
    const sent = JSON.stringify(fake.requests[0]!.body);
    expect(sent).toContain("นักบินอวกาศ");

    await capturePost(
      new NextRequest(`http://localhost/api/photo/capture?sessionId=${id}`, {
        method: "POST",
        headers: { cookie, "Content-Type": "image/png" },
        body: new Uint8Array(PHOTO),
      }),
      undefined,
    );
    const response = await generatePost(
      call("/x", { cookie, body: { sessionId: id, customCareerId: checked.customCareerId } }),
      undefined,
    );
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const job = await db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.input).toMatchObject({ careerName: "นักบินอวกาศ", promptHint: APPROVED.promptHint });

    const usage = await db.aiUsage.count({ where: { sessionId: id } });
    expect(usage).toBe(1);
  });

  it("refuses real people, and a verdict that allows but names a problem", async () => {
    const { id } = await openSession();
    fake.chat.push(chatReply({ ...APPROVED, allowed: false, reason: "real_person" }));
    await expect(checkCustomCareer(id, await photoKiosk(), "นายกรัฐมนตรี", provider())).rejects.toMatchObject({
      status: 422,
      code: "CAREER_REJECTED",
    });
    fake.chat.push(chatReply({ ...APPROVED, allowed: true, reason: "inappropriate" }));
    await expect(checkCustomCareer(id, await photoKiosk(), "อะไรก็ได้", provider())).rejects.toMatchObject({
      status: 422,
    });
  });

  it("treats an unreadable verdict as a refusal", async () => {
    const { id } = await openSession();
    fake.chat.push(chatReply({ verdict: "fine" }));
    await expect(checkCustomCareer(id, await photoKiosk(), "เชฟ", provider())).rejects.toMatchObject({ status: 503 });
  });

  it("cannot use a career approved for another visitor", async () => {
    const first = await openSession();
    fake.chat.push(chatReply(APPROVED));
    const checked = await checkCustomCareer(first.id, await photoKiosk(), "นักบินอวกาศ", provider());

    const second = await openSession();
    await capturePost(
      new NextRequest(`http://localhost/api/photo/capture?sessionId=${second.id}`, {
        method: "POST",
        headers: { cookie: second.cookie, "Content-Type": "image/png" },
        body: new Uint8Array(PHOTO),
      }),
      undefined,
    );
    const response = await generatePost(
      call("/x", { cookie: second.cookie, body: { sessionId: second.id, customCareerId: checked.customCareerId } }),
      undefined,
    );
    expect(response.status).toBe(400);
  });

  it("limits how many times one visitor can try", async () => {
    const { id } = await openSession();
    let last: unknown;
    for (let i = 0; i < 9; i += 1) {
      fake.chat.push(chatReply(APPROVED));
      last = await checkCustomCareer(id, await photoKiosk(), "นักบินอวกาศ", provider()).catch((error: unknown) => error);
    }
    expect(last).toMatchObject({ status: 429, code: "GENERATION_LIMIT_REACHED" });
  });
});

describe("saying a career", () => {
  it("returns the text and never stores the recording", async () => {
    const { id } = await openSession();
    fake.transcriptions.push(transcriptReply("นักบินอวกาศ"));
    const result = await transcribeCareer(id, await photoKiosk(), wav(), "audio/wav", provider());
    expect(result.text).toBe("นักบินอวกาศ");

    const files = await readdir(process.env.STORAGE_DIR as string, { recursive: true }).catch(() => []);
    expect(files).toHaveLength(0);
    expect(await db.artifact.count({ where: { sessionId: id } })).toBe(0);
  });

  it("drops sound labels such as [เสียงนกร้อง], so background noise is not sent for checking", async () => {
    const { id } = await openSession();
    fake.transcriptions.push(transcriptReply("[เสียงนกร้อง]"));
    expect((await transcribeCareer(id, await photoKiosk(), wav(), "audio/wav", provider())).text).toBe("");
    fake.transcriptions.push(transcriptReply("(เสียงลม) นักบินอวกาศ"));
    expect((await transcribeCareer(id, await photoKiosk(), wav(), "audio/wav", provider())).text).toBe("นักบินอวกาศ");
  });

  it("needs microphone consent and a real WAV file", async () => {
    const declined = await openSession(false);
    expect((await voice(declined.id, declined.cookie)).status).toBe(409);

    const { id, cookie } = await openSession();
    expect((await voice(id, cookie, Buffer.from("not audio"), "audio/wav")).status).toBe(400);
    expect((await voice(id, cookie, wav(2 * 1024 * 1024))).status).toBe(413);
  });

  it("is only for the photo station", async () => {
    const cookie = await kioskCookie("business");
    const response = await sessionsPost(call("/api/sessions", { cookie, body: {} }), undefined);
    const { id } = (await response.json()) as { id: string };
    expect((await voice(id, cookie)).status).toBe(404);
  });
});
