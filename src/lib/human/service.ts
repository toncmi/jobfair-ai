import { LOCAL_PRESENTER } from "../activities";
import { redis } from "../redis";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { aiProvider, AiError, resolveModels, type AiProvider } from "../ai";
import { assertGenerationsLeft, assertWithinBudget, startJob } from "../ai-jobs";
import { ApiError } from "../api";
import { hashDownloadToken } from "../artifacts";
import { db } from "../db";
import { env } from "../env";
import type { AuthenticatedKiosk } from "../kiosk-auth";
import { advanceStage, requireLiveSession } from "../sessions";
import { estimateJobCost } from "../cost-estimates";
import { LINK_MESSAGE, REJECTION_MESSAGES, ruleCheckScript, scriptCheckSchema, TOPICS } from "./content";
import { buildScriptCheckPrompt, SCRIPT_CHECK_SCHEMA, SCRIPT_CHECK_SYSTEM_PROMPT } from "./prompts";

export const JOB_SCRIPT = "human_script";
export const JOB_VIDEO = "human_video";

/** A clip costs far more than anything else here, so a visitor gets one. */
const MAX_VIDEOS_PER_SESSION = 1;

function requireHumanKiosk(kiosk: AuthenticatedKiosk) {
  if (kiosk.activity !== "HUMAN") throw new ApiError(404, "NOT_FOUND", "ไม่พบกิจกรรมนี้");
}

/** Only presenters whose image rights were confirmed are ever offered or used. */
export async function usableAvatars() {
  const avatars = await db.avatarPreset.findMany({
    where: { enabled: true, licenseVerified: true, voiceId: { not: "" } },
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true, imagePath: true },
  });
  if (!LOCAL_PRESENTER) return avatars;
  return avatars.slice(0, 2).map((a, index) => ({
    id: a.id,
    name: index ? "น้องดอย" : "น้องปิง",
    imagePath: index ? "/avatars/local-mint.png" : "/avatars/local-blue.png",
  }));
}

async function requireAvatar(avatarId: string) {
  const avatar = await db.avatarPreset.findFirst({
    where: { id: avatarId, enabled: true, licenseVerified: true, voiceId: { not: "" } },
  });
  if (!avatar) throw new ApiError(400, "INVALID_INPUT", "ไม่พบพิธีกรนี้");
  return avatar;
}

export async function startScript(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  input: { avatarId: string; topic: string; idea?: string },
) {
  requireHumanKiosk(kiosk);
  await requireLiveSession(sessionId, kiosk);
  if (LOCAL_PRESENTER) throw new ApiError(409, "LOCAL_ONLY", "เลือกบทตัวอย่างหรือพิมพ์บทเอง");
  await requireAvatar(input.avatarId);
  await assertWithinBudget(kiosk, JOB_SCRIPT);
  await assertGenerationsLeft(sessionId, kiosk, JOB_SCRIPT);

  await advanceStage(sessionId, "ACTIVITY", "PROCESSING");
  return startJob(sessionId, JOB_SCRIPT, { topic: input.topic, idea: input.idea ?? null });
}

/**
 * Checked by a model before any paid video starts. The visitor sees why a script
 * was refused, in words they can act on.
 */
export async function checkScript(
  script: string,
  kiosk: AuthenticatedKiosk,
  provider: AiProvider = aiProvider(),
  sessionId?: string,
) {
  const ruled = ruleCheckScript(script);
  if (ruled) {
    throw new ApiError(
      422,
      "SCRIPT_REJECTED",
      ruled === "link" ? LINK_MESSAGE : (REJECTION_MESSAGES[ruled] ?? ""),
    );
  }

  if (LOCAL_PRESENTER) {
    // Local rules only. Never send text to an external moderator in this mode.
    const text = script.normalize("NFKC").replace(/[\s\p{Cf}]/gu, "");
    const reason =
      ruleCheckScript(text) ??
      (/@|บ้านเลขที่|เลขบัตรประชาชน|โทรหา|เบอร์โทร/.test(text)
        ? "personal_data"
        : /เลือกตั้ง|พรรคการเมือง|ลงคะแนนให้/.test(text)
          ? "political"
          : /รับประกันรายได้|รักษาได้ทุกโรค|รวยแน่นอน/.test(text)
            ? "advertising_claim"
            : /ในนามของ|ประกาศจาก|ผู้อำนวยการสำนักงาน/.test(text)
              ? "impersonation"
              : /ฆ่า|ทำร้าย|พนันออนไลน์|ยาเสพติด|ลามก/.test(text) || !/[a-zA-Zก-ฮ]/.test(text)
                ? "harmful"
                : null);
    if (reason) throw new ApiError(422, "SCRIPT_REJECTED", REJECTION_MESSAGES[reason] ?? LINK_MESSAGE);
    return;
  }
  const models = resolveModels(kiosk.config.modelConfig);
  let value: unknown;
  try {
    let usage;
    ({ value, usage } = await provider.generateJson({
      model: models.text,
      system: SCRIPT_CHECK_SYSTEM_PROMPT,
      prompt: buildScriptCheckPrompt(script),
      schemaName: "script_check",
      schema: SCRIPT_CHECK_SCHEMA,
      timeoutMs: 20_000,
    }));
    // Every paid call counts towards the kiosk's budget, including this check.
    if (sessionId) {
      await db.aiUsage.create({
        data: {
          sessionId,
          provider: usage.provider,
          model: usage.model,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          costUsd: usage.costUsd ?? estimateJobCost(JOB_SCRIPT),
          latencyMs: usage.latencyMs,
        },
      });
    }
  } catch (error) {
    console.error("Script check failed:", error instanceof AiError ? error.code : error);
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "ระบบตรวจบทไม่พร้อมใช้งาน ลองใหม่อีกครั้ง");
  }
  const result = scriptCheckSchema.safeParse(value);
  // An unreadable verdict is treated as a refusal, never as permission.
  if (!result.success) {
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "ระบบตรวจบทไม่พร้อมใช้งาน ลองใหม่อีกครั้ง");
  }
  // Both must agree: a verdict that allows the script but names a problem is a refusal.
  if (!result.data.allowed || result.data.reason !== "ok") {
    throw new ApiError(
      422,
      "SCRIPT_REJECTED",
      REJECTION_MESSAGES[result.data.reason] ?? REJECTION_MESSAGES.harmful ?? "",
    );
  }
}

/**
 * Starts the video and hands back its QR code at once. The visitor does not wait:
 * the link shows progress until the video is ready.
 */
export async function startVideo(
  sessionId: string,
  kiosk: AuthenticatedKiosk,
  input: { avatarId: string; topic: string; script: string },
  provider?: AiProvider,
) {
  requireHumanKiosk(kiosk);
  const session = await requireLiveSession(sessionId, kiosk);
  if (session.stage !== "ACTIVITY") {
    throw new ApiError(409, "INVALID_STAGE_CHANGE", "ขั้นตอนไม่ถูกต้อง");
  }
  const avatar = await requireAvatar(input.avatarId);
  const local = LOCAL_PRESENTER ? (await usableAvatars()).find((a) => a.id === avatar.id) : undefined;
  const receiver = LOCAL_PRESENTER ? await redis().get("presenter:receiver") : env().PUBLIC_BASE_URL;
  if (!receiver || (LOCAL_PRESENTER && !local)) {
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "ตรวจสอบ Wi-Fi และเครื่องสร้างวิดีโอ");
  }
  if (!LOCAL_PRESENTER) await assertWithinBudget(kiosk, JOB_VIDEO);
  const used = await db.aiJob.count({ where: { sessionId, type: JOB_VIDEO } });
  if (used >= MAX_VIDEOS_PER_SESSION) {
    throw new ApiError(429, "GENERATION_LIMIT_REACHED", "สร้างวิดีโอได้ครั้งเดียวต่อการใช้งาน");
  }

  await checkScript(input.script, kiosk, provider, sessionId);

  await advanceStage(sessionId, "ACTIVITY", "PROCESSING");
  const job = await startJob(sessionId, JOB_VIDEO, {
    avatarId: avatar.id,
    avatarName: local?.name ?? avatar.name,
    ...(local ? { renderer: "local", style: local.imagePath.endsWith("mint.png") ? "mint" : "blue" } : {}),
    topic: TOPICS.find((item) => item.id === input.topic)?.label ?? "",
    script: input.script,
  });

  const token = randomBytes(32).toString("base64url");
  await db.aiJob.update({ where: { id: job.id }, data: { downloadTokenHash: hashDownloadToken(token) } });
  await advanceStage(sessionId, "PROCESSING", "QR_CODE");

  const url = `${receiver}/r/${token}`;
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
  return { jobId: job.id, svg };
}
