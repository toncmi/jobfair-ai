import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { aiProvider, AiError, resolveModels, type AiProvider } from "../ai";
import { assertWithinBudget } from "../ai-jobs";
import { ApiError } from "../api";
import { db } from "../db";
import type { AuthenticatedKiosk } from "../kiosk-auth";
import { requireLiveSession } from "../sessions";
import { resolveStoragePath, saveStoredFile } from "../storage";
import { questionsSchema } from "./content";

/** Fictional interviewers. Portraits were generated with ChatGPT; voices are ElevenLabs. */
export const INTERVIEWERS = [
  {
    id: "a",
    name: "คุณกานต์",
    imagePath: "/interviewers/interviewer-a.jpg",
    voiceId: "pNInz6obpgDQGcFmaJgB",
    self: "ผม",
    polite: "ครับ",
    softPolite: "นะครับ",
    firstName: "กานต์",
  },
  {
    id: "b",
    name: "คุณพิมพ์",
    imagePath: "/interviewers/interviewer-b.jpg",
    voiceId: "EXAVITQu4vr4xnSDxMaL",
    self: "ดิฉัน",
    polite: "ค่ะ",
    softPolite: "นะคะ",
    firstName: "พิมพ์",
  },
] as const;

type Interviewer = (typeof INTERVIEWERS)[number];

export const JOB_SPEECH = "interview_speech";
/** Measured: $0.0047 for 59 Thai characters with eleven-v3. */
const COST_PER_CHARACTER = 0.00008;

/** The same visitor always meets the same interviewer, without storing anything. */
export function interviewerFor(sessionId: string): Interviewer {
  const sum = [...sessionId].reduce((total, char) => total + char.charCodeAt(0), 0);
  return INTERVIEWERS[sum % INTERVIEWERS.length]!;
}

export function publicInterviewer(sessionId: string) {
  const { name, imagePath } = interviewerFor(sessionId);
  return { name, imagePath, role: "ฝ่ายบุคคล" };
}

/** What the interviewer can say besides the questions. Fixed, so it is cached and free after once. */
export const PHRASE_IDS = ["intro", "ack0", "ack1", "ack2", "closing"] as const;
export type PhraseId = (typeof PHRASE_IDS)[number];

export function phrase(who: Interviewer, id: PhraseId, questionCount: number) {
  switch (id) {
    case "intro":
      return `สวัสดี${who.polite} ${who.self}${who.firstName} จากฝ่ายบุคคล${who.softPolite} วันนี้จะถามทั้งหมด ${questionCount} ข้อ ตอบตามที่คิดได้เลย${who.polite}`;
    case "ack0":
      return `ขอบคุณ${who.polite} ไปข้อต่อไป${who.softPolite}`;
    case "ack1":
      return `เข้าใจแล้ว${who.polite} ข้อต่อไป${who.polite}`;
    case "ack2":
      return `ขอบคุณที่เล่าให้ฟัง${who.polite} มาที่คำถามถัดไป${who.softPolite}`;
    case "closing":
      return `ขอบคุณที่มาสัมภาษณ์วันนี้${who.polite} รอดูผลประเมินสักครู่${who.softPolite}`;
  }
}

export const speechLineSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), index: z.number().int().min(0).max(9) }),
  z.object({ kind: z.literal("phrase"), id: z.enum(PHRASE_IDS) }),
]);
export type SpeechLine = z.infer<typeof speechLineSchema>;

async function sessionQuestions(sessionId: string) {
  const job = await db.aiJob.findFirst({
    where: { sessionId, type: "interview_questions", status: "SUCCEEDED" },
    orderBy: { createdAt: "desc" },
  });
  const parsed = questionsSchema.safeParse(job?.output);
  if (!parsed.success) throw new ApiError(409, "INTERVIEW_NOT_STARTED", "ยังไม่ได้เริ่มการสัมภาษณ์");
  return parsed.data.questions;
}

async function cached(path: string) {
  try {
    return await readFile(resolveStoragePath(path));
  } catch {
    return null;
  }
}

/**
 * The interviewer's voice for one line of this session: one of its own questions, or
 * a fixed phrase. The kiosk cannot make the interviewer say anything else. Audio is
 * cached by voice and text, so a repeated phrase or a bank question costs nothing again.
 */
export async function speakLine(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  line: SpeechLine,
  provider: AiProvider = aiProvider(),
) {
  if (kiosk.activity !== "INTERVIEW") throw new ApiError(404, "NOT_FOUND", "ไม่พบกิจกรรมนี้");
  await requireLiveSession(sessionId, kiosk);

  const who = interviewerFor(sessionId);
  const questions = await sessionQuestions(sessionId);
  let text: string;
  if (line.kind === "question") {
    const question = questions[line.index];
    if (question === undefined) throw new ApiError(400, "INVALID_INPUT", "ไม่พบคำถามนี้");
    text = question;
  } else {
    text = /^[a-z]/i.test(questions[0]??"") ? englishPhrase(line.id,questions.length) : phrase(who, line.id, questions.length);
  }

  const models = resolveModels(kiosk.config.modelConfig);
  const key = createHash("sha256").update(`${models.speech}|${who.voiceId}|${text}`).digest("hex");
  const path = `speech-cache/${key}.mp3`;
  const hit = await cached(path);
  if (hit) return { audio: hit, caption: text };

  try {
    await assertWithinBudget(kiosk, JOB_SPEECH);
    const { audio, usage } = await provider.speak({
      model: models.speech,
      text,
      voiceId: who.voiceId,
      timeoutMs: 20_000,
    });
    await saveStoredFile(path, audio);
    await db.aiUsage.create({
      data: {
        sessionId,
        provider: usage.provider,
        model: usage.model,
        costUsd: usage.costUsd ?? [...text].length * COST_PER_CHARACTER,
        latencyMs: usage.latencyMs,
      },
    });
    return { audio, caption: text };
  } catch (error) {
  if(process.env.NODE_ENV==="development" && process.env.JOBFAIR_LOCAL_PACK==="1"){
    const file=createHash("sha256").update(text).digest("hex");
    const audio=await readFile("claudedocs/staging/speech/"+file+".mp3").catch(()=>null);
    if(audio?.length)return {audio,caption:text};
  }
    if(error instanceof ApiError)throw error;
    console.error("Interviewer speech failed:", error instanceof AiError ? error.code : error);
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "เสียงผู้สัมภาษณ์ไม่พร้อม อ่านคำถามบนจอได้");
  }
}

export function englishPhrase(id:PhraseId,n:number){
 return {intro:`Welcome. We will practice with ${n} questions. Take your time.`,ack0:"Thank you. Next question.",ack1:"Understood. Let's continue.",ack2:"Thanks for sharing. Let's move on.",closing:"Thank you. Your feedback will be ready shortly."}[id];
}
