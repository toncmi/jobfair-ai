import { randomUUID } from "node:crypto";
import { assertGenerationsLeft, assertWithinBudget, startJob } from "../ai-jobs";
import { ApiError } from "../api";
import { db } from "../db";
import type { AuthenticatedKiosk } from "../kiosk-auth";
import { advanceStage, requireLiveSession } from "../sessions";
import { deleteStoredFile, saveStoredFile } from "../storage";
import { MAX_ANSWER_LENGTH, questionsSchema, type InterviewSetup } from "./content";

export const JOB_QUESTIONS = "interview_questions";
export const JOB_TRANSCRIBE = "interview_transcribe";
export const JOB_REPORT = "interview_report";

export const MAX_VOICE_BYTES = 8 * 1024 * 1024;
/** A backstop only. Voice goes as soon as it has been transcribed. */
const VOICE_MAX_AGE_MS = 30 * 60 * 1000;
/** Allows a few retakes on each of the five questions, and caps the cost of a session. */
const MAX_TRANSCRIPTIONS_PER_SESSION = 15;

function requireInterviewKiosk(kiosk: AuthenticatedKiosk) {
  if (kiosk.activity !== "INTERVIEW") throw new ApiError(404, "NOT_FOUND", "ไม่พบกิจกรรมนี้");
}

export function isVoiceTooLarge(bytes: number) {
  return bytes > MAX_VOICE_BYTES;
}

export async function startInterview(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  setup: InterviewSetup,
) {
  requireInterviewKiosk(kiosk);
  await requireLiveSession(sessionId, kiosk);
  await assertWithinBudget(kiosk, JOB_QUESTIONS);
  await assertGenerationsLeft(sessionId, kiosk, JOB_QUESTIONS);

  await advanceStage(sessionId, "ACTIVITY", "PROCESSING");
  return startJob(sessionId, JOB_QUESTIONS, { setup });
}

async function loadInterview(sessionId: string) {
  const job = await db.aiJob.findFirst({
    where: { sessionId, type: JOB_QUESTIONS, status: "SUCCEEDED" },
    orderBy: { createdAt: "desc" },
  });
  const parsed = questionsSchema.safeParse(job?.output);
  if (!job || !parsed.success) {
    throw new ApiError(409, "INTERVIEW_NOT_STARTED", "ยังไม่ได้เริ่มการสัมภาษณ์");
  }
  return { questions: parsed.data.questions, setup: (job.input as { setup: InterviewSetup }).setup };
}

async function requireAnswering(sessionId: string, kiosk: AuthenticatedKiosk) {
  requireInterviewKiosk(kiosk);
  const session = await requireLiveSession(sessionId, kiosk);
  if (session.stage !== "ACTIVITY") {
    throw new ApiError(409, "INVALID_STAGE_CHANGE", "ขั้นตอนไม่ถูกต้อง");
  }
}

/** Stores a recording only long enough to transcribe it. */
export async function submitVoice(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  position: number,
  data: Buffer,
  contentType: string,
) {
  await requireAnswering(sessionId, kiosk);

  // A spoken answer needs its own permission. Typing does not.
  const consent = await db.consentRecord.findFirst({
    where: { sessionId, accepted: true, scopes: { has: "microphone" } },
  });
  if (!consent) throw new ApiError(403, "CONSENT_REQUIRED", "ต้องยินยอมก่อนบันทึกเสียง");

  const { questions } = await loadInterview(sessionId);
  if (!Number.isInteger(position) || position < 0 || position >= questions.length) {
    throw new ApiError(400, "INVALID_INPUT", "ไม่พบคำถามนี้");
  }
  const isWav =
    contentType === "audio/wav" &&
    data.subarray(0, 4).toString("latin1") === "RIFF" &&
    data.subarray(8, 12).toString("latin1") === "WAVE";
  if (!isWav) throw new ApiError(400, "INVALID_AUDIO", "ไฟล์เสียงไม่ถูกต้อง");

  await assertWithinBudget(kiosk, JOB_TRANSCRIBE);
  const used = await db.aiJob.count({ where: { sessionId, type: JOB_TRANSCRIBE } });
  if (used >= MAX_TRANSCRIPTIONS_PER_SESSION) {
    throw new ApiError(429, "GENERATION_LIMIT_REACHED", "ครบจำนวนครั้งที่ถอดเสียงได้แล้ว พิมพ์คำตอบแทนได้");
  }

  const storagePath = `${sessionId}/voice-${randomUUID()}.wav`;
  await saveStoredFile(storagePath, data);
  const artifact = await db.artifact.create({
    data: {
      sessionId,
      kind: "AUDIO",
      label: "voice",
      mimeType: "audio/wav",
      storagePath,
      sizeBytes: data.length,
      expiresAt: new Date(Date.now() + VOICE_MAX_AGE_MS),
    },
  });

  try {
    const job = await startJob(sessionId, JOB_TRANSCRIBE, { voiceArtifactId: artifact.id, position });
    await db.artifact.update({ where: { id: artifact.id }, data: { jobId: job.id } });
    return job;
  } catch (error) {
    await deleteStoredFile(storagePath).catch(() => undefined);
    await db.artifact.update({ where: { id: artifact.id }, data: { deletedAt: new Date() } });
    throw error;
  }
}

/** Saves what the visitor approved. This, not the raw transcript, is what gets evaluated. */
export async function saveAnswer(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  input: { position: number; transcript?: string; skipped: boolean },
) {
  await requireAnswering(sessionId, kiosk);
  const { questions } = await loadInterview(sessionId);

  const questionText = questions[input.position];
  if (questionText === undefined) throw new ApiError(400, "INVALID_INPUT", "ไม่พบคำถามนี้");

  const transcript = input.skipped ? null : (input.transcript ?? "").trim();
  if (!input.skipped && !transcript) {
    throw new ApiError(400, "INVALID_INPUT", "ยังไม่มีคำตอบ พูดหรือพิมพ์คำตอบก่อน");
  }
  if (transcript && transcript.length > MAX_ANSWER_LENGTH) {
    throw new ApiError(400, "INVALID_INPUT", "คำตอบยาวเกินไป");
  }

  await db.interviewAnswer.upsert({
    where: { sessionId_position: { sessionId, position: input.position } },
    update: { transcript, skipped: input.skipped, questionText },
    create: { sessionId, position: input.position, questionText, transcript, skipped: input.skipped },
  });
}

export async function finishInterview(sessionId: string, kiosk: AuthenticatedKiosk) {
  await requireAnswering(sessionId, kiosk);
  const { setup } = await loadInterview(sessionId);

  const answered = await db.interviewAnswer.count({ where: { sessionId, skipped: false } });
  if (answered === 0) {
    throw new ApiError(409, "ANSWER_REQUIRED", "ยังไม่มีคำตอบให้ประเมิน");
  }

  await assertWithinBudget(kiosk, JOB_REPORT);
  await assertGenerationsLeft(sessionId, kiosk, JOB_REPORT);
  await advanceStage(sessionId, "ACTIVITY", "PROCESSING");
  return startJob(sessionId, JOB_REPORT, { setup });
}

export async function getReport(sessionId: string, kiosk: AuthenticatedKiosk) {
  requireInterviewKiosk(kiosk);
  await requireLiveSession(sessionId, kiosk);
  const report = await db.interviewReport.findUnique({ where: { sessionId } });
  if (!report) throw new ApiError(404, "REPORT_NOT_FOUND", "ยังไม่มีรายงาน");
  return report;
}
