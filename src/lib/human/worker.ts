import { LOCAL_PRESENTER } from "../activities";
import { renderLocalVideo } from "./local-render";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { AiError, resolveModels, type AiProvider } from "../ai";
import { db } from "../db";
import { artifactExpiry, recordUsage, type LoadedJob } from "../job-support";
import { saveStoredFile } from "../storage";
import { trimScript, VIDEO_ASPECT, writtenScriptSchema } from "./content";
import { buildScriptPrompt, SCRIPT_SYSTEM_PROMPT, WRITTEN_SCRIPT_SCHEMA } from "./prompts";

export async function runScript(job: LoadedJob, provider: AiProvider) {
  if (LOCAL_PRESENTER) throw new AiError("AI_REJECTED", false);
  const { topic, idea } = job.input as { topic: string; idea: string | null };
  const models = resolveModels(job.session.kiosk.config?.modelConfig);
  const { value, usage } = await provider.generateJson({
    model: models.text,
    system: SCRIPT_SYSTEM_PROMPT,
    prompt: buildScriptPrompt(topic, idea ?? undefined),
    schemaName: "presenter_script",
    schema: WRITTEN_SCRIPT_SCHEMA,
  });
  await recordUsage(job, usage);

  const parsed = writtenScriptSchema.safeParse(value);
  if (!parsed.success) throw new AiError("AI_BAD_OUTPUT", true);
  // The visitor edits it next, and the limit is enforced again when the video starts.
  return { script: trimScript(parsed.data.script) };
}

/** Presenter images ship with the app, so they are read from its public folder. */
async function presenterImage(imagePath: string) {
  const publicRoot = path.resolve(process.cwd(), "public");
  const file = path.resolve(publicRoot, imagePath.replace(/^\/+/, ""));
  if (!file.startsWith(publicRoot + path.sep)) throw new Error("Presenter image path is invalid");
  const data = await readFile(file);
  return { data, mimeType: file.endsWith(".png") ? "image/png" : "image/jpeg" };
}

export interface VideoRunOptions {
  pollMs: number;
  deadlineMs: number;
}

const DEFAULT_OPTIONS: VideoRunOptions = { pollMs: 10_000, deadlineMs: 12 * 60_000 };

/**
 * Submits once, then polls. The provider job id is saved before anything else, so a
 * retry after a crash or timeout picks up the same paid job instead of buying another.
 */
export async function runVideo(
  job: LoadedJob,
  provider: AiProvider,
  options: VideoRunOptions = DEFAULT_OPTIONS,
) {
  const input = job.input as {
    avatarId: string;
    avatarName: string;
    topic: string;
    script: string;
    renderer?: string;
    style?: string;
  };
  if (LOCAL_PRESENTER !== (input.renderer === "local")) throw new AiError("AI_REJECTED", false);
  const models = resolveModels(job.session.kiosk.config?.modelConfig);

  if (LOCAL_PRESENTER && job.externalId) throw new AiError("AI_REJECTED", false);
  let externalId = job.externalId;
  if (!externalId) {
    const avatar = await db.avatarPreset.findFirst({
      where: { id: input.avatarId, enabled: true, licenseVerified: true },
    });
    if (!avatar) throw new AiError("AI_REJECTED", false);

    if (LOCAL_PRESENTER) {
      const video = await renderLocalVideo(input.script, input.style === "mint" ? "mint" : "blue");
      await saveVideo(job, video);
      return { avatarName: input.avatarName, topic: input.topic, renderer: "local" };
    }
    ({ id: externalId } = await provider.submitVideo({
      model: models.video,
      script: input.script,
      presenter: await presenterImage(avatar.imagePath),
      voiceId: avatar.voiceId,
      aspectRatio: VIDEO_ASPECT,
    }));
    await db.aiJob.update({ where: { id: job.id }, data: { externalId } });
  }

  const deadline = Date.now() + options.deadlineMs;
  for (;;) {
    const status = await provider.videoStatus(externalId);
    if (status.state === "failed") {
      if (status.costUsd) {
        await recordUsage(job, {
          provider: "openrouter",
          model: models.video,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: status.costUsd,
          latencyMs: 0,
        });
      }
      throw new AiError("AI_REJECTED", false);
    }
    if (status.state === "completed") {
      const video = await provider.downloadVideo(externalId);
      await saveVideo(job, video);
      await recordUsage(job, {
        provider: "openrouter",
        model: models.video,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: status.costUsd,
        latencyMs: job.startedAt ? Date.now() - job.startedAt.getTime() : 0,
      });
      return { avatarName: input.avatarName, topic: input.topic };
    }
    if (Date.now() > deadline) throw new AiError("AI_TIMEOUT", true);
    await new Promise((resolve) => setTimeout(resolve, options.pollMs));
  }
}

async function saveVideo(job: LoadedJob, video: Buffer) {
  const storagePath = `${job.sessionId}/video-${randomUUID()}.mp4`;
  await saveStoredFile(storagePath, video);
  await db.artifact.create({
    data: {
      sessionId: job.sessionId,
      jobId: job.id,
      kind: "VIDEO",
      label: "video",
      mimeType: "video/mp4",
      storagePath,
      sizeBytes: video.length,
      expiresAt: artifactExpiry(job),
    },
  });
}
