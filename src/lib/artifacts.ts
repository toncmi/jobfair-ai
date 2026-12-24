import { createHash, randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { ApiError } from "./api";
import { db } from "./db";
import { env } from "./env";
import type { AuthenticatedKiosk } from "./kiosk-auth";
import { advanceStage, requireLiveSession } from "./sessions";

export function hashDownloadToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Creates the link the visitor scans. The token is random and stored only as a
 * hash, and the URL says nothing about the session or the person.
 */
export async function issueDownloadQr(sessionId: string, kiosk: AuthenticatedKiosk) {
  const session = await requireLiveSession(sessionId, kiosk);
  if (session.stage !== "RESULT" && session.stage !== "QR_CODE") {
    throw new ApiError(409, "RESULT_NOT_READY", "ผลงานยังไม่พร้อม");
  }

  const artifact = await db.artifact.findFirst({
    where: {
      sessionId,
      label: { in: ["kit", "portrait", "report"] },
      deletedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!artifact) throw new ApiError(409, "RESULT_NOT_READY", "ผลงานยังไม่พร้อม");

  const token = randomBytes(32).toString("base64url");
  await db.artifact.update({
    where: { id: artifact.id },
    data: { downloadTokenHash: hashDownloadToken(token) },
  });
  if (session.stage === "RESULT") {
    await advanceStage(sessionId, "RESULT", "QR_CODE");
  }

  const url = `${env().PUBLIC_BASE_URL}/r/${token}`;
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
  return { svg, expiresAt: artifact.expiresAt };
}

/** How long a video link waits for its job before giving up. Matches the default retention. */
const PENDING_LINK_HOURS = 24;

const artifactInclude = {
  job: { select: { output: true } },
  session: { select: { activity: true } },
} as const;

/**
 * Resolves a download token. A token can point at a finished file, or at a job whose
 * file does not exist yet (a video): that one reports pending or failed instead.
 */
export async function findDownloadBundle(token: string) {
  if (token.length > 128) return null;
  const hash = hashDownloadToken(token);
  const now = new Date();

  let main = await db.artifact.findUnique({ where: { downloadTokenHash: hash }, include: artifactInclude });

  if (!main) {
    const job = await db.aiJob.findUnique({ where: { downloadTokenHash: hash } });
    if (!job || job.createdAt.getTime() + PENDING_LINK_HOURS * 3_600_000 <= now.getTime()) {
      return null;
    }
    if (job.status === "FAILED" || job.status === "CANCELLED") return { state: "failed" as const };
    if (job.status !== "SUCCEEDED") return { state: "pending" as const };
    main = await db.artifact.findFirst({
      where: { jobId: job.id, label: "video" },
      include: artifactInclude,
    });
    if (!main) return null;
  }

  if (main.deletedAt || main.expiresAt <= now || !main.jobId) return null;

  const files = await db.artifact.findMany({
    where: { jobId: main.jobId, deletedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "asc" },
  });
  return { state: "ready" as const, main, files };
}
