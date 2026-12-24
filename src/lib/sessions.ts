import { z } from "zod";
import { ACTIVITIES, CONSENT_POLICY_VERSION, type ActivityCode } from "./activities";
import { ApiError } from "./api";
import { db } from "./db";
import type { AuthenticatedKiosk } from "./kiosk-auth";
import { purgeEndedSessionSources } from "./maintenance";
import { canTransition, type Stage } from "./session-machine";

/** The kiosk warns first, so the server must not expire a session before it can. */
const SERVER_GRACE_SECONDS = 30;

function nextExpiry(kiosk: AuthenticatedKiosk, now = Date.now()) {
  return new Date(now + (kiosk.config.idleSeconds + SERVER_GRACE_SECONDS) * 1000);
}

/** Starts a session. Any session left open on this kiosk is ended first. */
export async function createSession(kiosk: AuthenticatedKiosk) {
  if (!kiosk.config.enabled) {
    throw new ApiError(409, "ACTIVITY_DISABLED", "กิจกรรมนี้ปิดอยู่ชั่วคราว");
  }

  return db.$transaction(async (tx) => {
    // Serializes concurrent starts so a kiosk never has two open sessions.
    await tx.$queryRaw`SELECT id FROM kiosks WHERE id = ${kiosk.id}::uuid FOR UPDATE`;

    const now = new Date();
    await tx.session.updateMany({
      where: { kioskId: kiosk.id, endedAt: null },
      data: { endedAt: now, endReason: "SUPERSEDED" },
    });

    return tx.session.create({
      data: {
        kioskId: kiosk.id,
        activity: kiosk.activity,
        stage: "CONSENT",
        expiresAt: nextExpiry(kiosk),
      },
    });
  });
}

const sessionId = z.uuid();

/**
 * Loads a session for its own kiosk only, and counts this request against the
 * session's limit. Other kiosks get 404, so a session id reveals nothing.
 */
export async function requireLiveSession(id: string, kiosk: AuthenticatedKiosk) {
  if (!sessionId.safeParse(id).success) throw notFound();

  const session = await db.session.findUnique({ where: { id } });
  if (!session || session.kioskId !== kiosk.id) throw notFound();
  if (session.endedAt) throw ended();

  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.updateMany({
      where: { id, endedAt: null },
      data: { endedAt: new Date(), endReason: "TIMEOUT" },
    });
    throw ended();
  }

  const { requestCount } = await db.session.update({
    where: { id },
    data: { requestCount: { increment: 1 } },
    select: { requestCount: true },
  });
  if (requestCount > kiosk.config.maxRequestsPerSession) {
    throw new ApiError(429, "SESSION_LIMIT_REACHED", "การใช้งานครั้งนี้ครบจำนวนที่กำหนดแล้ว");
  }

  return session;
}

export async function keepSessionAlive(id: string, kiosk: AuthenticatedKiosk) {
  await requireLiveSession(id, kiosk);
  const expiresAt = nextExpiry(kiosk);
  await db.session.update({ where: { id }, data: { expiresAt } });
  return expiresAt;
}

export async function recordConsent(
  id: string,
  kiosk: AuthenticatedKiosk,
  input: { accepted: boolean; policyVersion: string },
) {
  const session = await requireLiveSession(id, kiosk);
  if (session.stage !== "CONSENT") {
    throw new ApiError(409, "CONSENT_ALREADY_RECORDED", "บันทึกความยินยอมไปแล้ว");
  }
  if (input.policyVersion !== CONSENT_POLICY_VERSION) {
    throw new ApiError(409, "CONSENT_POLICY_OUTDATED", "ข้อความยินยอมมีการเปลี่ยนแปลง เริ่มใหม่อีกครั้ง");
  }

  const activity = ACTIVITIES[kiosk.code as ActivityCode];

  return db.$transaction(async (tx) => {
    // The conditional update is the guard against a double tap.
    const { count } = await tx.session.updateMany({
      where: { id, stage: "CONSENT", endedAt: null },
      data: input.accepted
        ? { stage: "ACTIVITY", expiresAt: nextExpiry(kiosk) }
        : { endedAt: new Date(), endReason: "CONSENT_DECLINED" },
    });
    if (count === 0) {
      throw new ApiError(409, "CONSENT_ALREADY_RECORDED", "บันทึกความยินยอมไปแล้ว");
    }

    await tx.consentRecord.create({
      data: {
        sessionId: id,
        kioskId: kiosk.id,
        policyVersion: input.policyVersion,
        accepted: input.accepted,
        scopes: input.accepted ? [...activity.consentScopes] : [],
      },
    });

    return { stage: input.accepted ? "ACTIVITY" : null };
  });
}

/** Moves a session forward. Used by the activity flows from Phase 2 onward. */
export async function advanceStage(id: string, from: Stage, to: Stage) {
  if (!canTransition(from, to)) {
    throw new ApiError(409, "INVALID_STAGE_CHANGE", "ขั้นตอนไม่ถูกต้อง");
  }
  const { count } = await db.session.updateMany({
    where: { id, stage: from, endedAt: null },
    data: { stage: to },
  });
  if (count === 0) {
    throw new ApiError(409, "INVALID_STAGE_CHANGE", "ขั้นตอนไม่ถูกต้อง");
  }
}

/** Ending twice is harmless, so a retried request cannot fail a reset. */
export async function endSession(
  id: string,
  kiosk: AuthenticatedKiosk,
  reason: "COMPLETED" | "CANCELLED" | "TIMEOUT",
) {
  if (!sessionId.safeParse(id).success) throw notFound();
  const session = await db.session.findUnique({ where: { id }, select: { kioskId: true } });
  if (!session || session.kioskId !== kiosk.id) throw notFound();

  await db.session.updateMany({
    where: { id, endedAt: null },
    data: { endedAt: new Date(), endReason: reason },
  });

  // The worker repeats this every minute, so a failure here is only a short delay.
  await purgeEndedSessionSources().catch((error: unknown) => {
    console.error("Source photo purge failed:", error instanceof Error ? error.message : error);
  });
}

function notFound() {
  return new ApiError(404, "SESSION_NOT_FOUND", "ไม่พบการใช้งานนี้");
}

function ended() {
  return new ApiError(410, "SESSION_ENDED", "การใช้งานนี้จบแล้ว");
}
