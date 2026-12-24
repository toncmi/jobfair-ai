import { redis, WORKER_HEARTBEAT_KEY } from "../redis";
import { portraitHint } from "../local-pack";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { assertGenerationsLeft, assertWithinBudget, startJob } from "../ai-jobs";
import { ApiError } from "../api";
import { db } from "../db";
import type { AuthenticatedKiosk } from "../kiosk-auth";
import { advanceStage, requireLiveSession } from "../sessions";
import { deleteStoredFile, saveStoredFile } from "../storage";
import { approvedCustomCareer } from "./custom-career";

export const JOB_PORTRAIT = "photo_portrait";
export const SOURCE_LABEL = "source";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** A backstop only. The source normally goes as soon as the session ends. */
const SOURCE_MAX_AGE_MS = 60 * 60 * 1000;

const SIGNATURES: Record<string, { bytes: number[]; extension: string }> = {
  "image/jpeg": { bytes: [0xff, 0xd8, 0xff], extension: "jpg" },
  "image/png": { bytes: [0x89, 0x50, 0x4e, 0x47], extension: "png" },
};

export const portraitOutputSchema = z.object({
  careerName: z.string(),
  description: z.string(),
  skills: z.array(z.string()),
});

function requirePhotoKiosk(kiosk: AuthenticatedKiosk) {
  if (kiosk.activity !== "PHOTO") throw new ApiError(404, "NOT_FOUND", "ไม่พบกิจกรรมนี้");
}

/** A photo of a person is only ever accepted after that person agreed to it. */
async function requireCameraConsent(sessionId: string) {
  const consent = await db.consentRecord.findFirst({
    where: { sessionId, accepted: true, scopes: { has: "camera" } },
  });
  if (!consent) throw new ApiError(403, "CONSENT_REQUIRED", "ต้องยินยอมก่อนถ่ายภาพ");
}

async function removeSources(sessionId: string) {
  const previous = await db.artifact.findMany({
    where: { sessionId, label: SOURCE_LABEL, deletedAt: null },
  });
  for (const artifact of previous) {
    await deleteStoredFile(artifact.storagePath);
    await db.artifact.update({ where: { id: artifact.id }, data: { deletedAt: new Date() } });
  }
}

/** Stores the visitor's photo. A retake replaces the earlier photo completely. */
export async function savePhoto(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  data: Buffer,
  contentType: string,
) {
  requirePhotoKiosk(kiosk);
  const session = await requireLiveSession(sessionId, kiosk);
  await requireCameraConsent(sessionId);

  if (session.stage !== "ACTIVITY" && session.stage !== "RESULT") {
    throw new ApiError(409, "INVALID_STAGE_CHANGE", "ขั้นตอนไม่ถูกต้อง");
  }
  const signature = SIGNATURES[contentType];
  if (!signature || !signature.bytes.every((byte, index) => data[index] === byte)) {
    throw new ApiError(400, "INVALID_IMAGE", "ไฟล์ภาพไม่ถูกต้อง");
  }

  if (session.stage === "RESULT") await advanceStage(sessionId, "RESULT", "ACTIVITY");
  await removeSources(sessionId);

  const storagePath = `${sessionId}/${SOURCE_LABEL}-${randomUUID()}.${signature.extension}`;
  await saveStoredFile(storagePath, data);
  return db.artifact.create({
    data: {
      sessionId,
      kind: "IMAGE",
      label: SOURCE_LABEL,
      mimeType: contentType,
      storagePath,
      sizeBytes: data.length,
      expiresAt: new Date(Date.now() + SOURCE_MAX_AGE_MS),
    },
    select: { id: true },
  });
}

export function isPhotoTooLarge(bytes: number) {
  return bytes > MAX_PHOTO_BYTES;
}

/** A career from the list, or one the visitor named and the check approved. */
export type PortraitCareer = { careerId: string } | { customCareerId: string };

async function careerFor(sessionId: string, choice: PortraitCareer) {
  if ("customCareerId" in choice) {
    return approvedCustomCareer(sessionId, choice.customCareerId);
  }
  const career = await db.careerCategory.findFirst({ where: { id: choice.careerId, enabled: true } });
  if (!career) throw new ApiError(400, "INVALID_INPUT", "ไม่พบอาชีพนี้");

  return {
    nameTh: career.nameTh,
    description: career.description ?? "",
    skills: career.skills,
    promptHint: portraitHint(career),
  };
}

export async function startPortrait(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  choice: PortraitCareer,
) {
  requirePhotoKiosk(kiosk);
  const session = await requireLiveSession(sessionId, kiosk);
  await requireCameraConsent(sessionId);
  if (process.env.NODE_ENV === "development" && !(await redis().exists(WORKER_HEARTBEAT_KEY))) {
    throw new ApiError(503, "PHOTO_WORKER_OFFLINE", "ระบบสร้างภาพยังไม่พร้อม กรุณาแจ้งเจ้าหน้าที่");
  }
  await assertWithinBudget(kiosk, JOB_PORTRAIT);
  await assertGenerationsLeft(sessionId, kiosk, JOB_PORTRAIT);

  const career = await careerFor(sessionId, choice);

  const source = await db.artifact.findFirst({
    where: { sessionId, label: SOURCE_LABEL, deletedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!source) throw new ApiError(409, "PHOTO_REQUIRED", "ยังไม่มีภาพ ถ่ายภาพก่อน");

  if (session.stage === "RESULT") await advanceStage(sessionId, "RESULT", "ACTIVITY");
  await advanceStage(sessionId, "ACTIVITY", "PROCESSING");

  // The job refers to the photo by id. Image data is never copied into the job row.
  return startJob(sessionId, JOB_PORTRAIT, {
    sourceArtifactId: source.id,
    careerName: career.nameTh,
    careerDescription: career.description,
    skills: career.skills,
    promptHint: career.promptHint,
  });
}
