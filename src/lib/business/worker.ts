import { randomUUID } from "node:crypto";
import { AiError, resolveModels, type AiProvider } from "../ai";
import { db } from "../db";
import { artifactExpiry, recordUsage, saveGeneratedImage, saveShareCard, type LoadedJob } from "../job-support";
import { renderBusinessCard } from "../share-card";
import { readStoredFile, saveStoredFile } from "../storage";
import {
  businessPlanSchema,
  trimPlanOutput,
  type BusinessBrief,
  type BusinessPlan,
} from "./content";
import { renderBrandKit } from "./kit-pdf";
import { adImagePrompt, buildPlanPrompt, logoImagePrompt, PLAN_SCHEMA, PLAN_SYSTEM_PROMPT } from "./prompts";

/** The schema is checked here too: strict mode is not enforced by every provider. */
export async function runPlan(job: LoadedJob, provider: AiProvider) {
  const { brief, categoryName } = job.input as { brief: BusinessBrief; categoryName: string };
  const models = resolveModels(job.session.kiosk.config?.modelConfig);

  const { value, usage } = await provider.generateJson({
    model: models.text,
    system: PLAN_SYSTEM_PROMPT,
    prompt: buildPlanPrompt(brief, categoryName),
    schemaName: "business_plan",
    schema: PLAN_SCHEMA,
  });
  await recordUsage(job, usage);

  const plan = businessPlanSchema.safeParse(trimPlanOutput(value));
  if (!plan.success) throw new AiError("AI_BAD_OUTPUT", true);
  return plan.data;
}

/**
 * Generates one image unless an earlier attempt of this job already saved it,
 * so a retry after a partial failure never pays for the same image twice.
 */
async function ensureImage(
  job: LoadedJob,
  provider: AiProvider,
  label: "logo" | "ad",
  prompt: string,
  aspectRatio: "1:1" | "16:9",
) {
  const existing = await db.artifact.findFirst({
    where: { jobId: job.id, label, deletedAt: null },
  });
  if (existing) return readStoredFile(existing.storagePath);

  const models = resolveModels(job.session.kiosk.config?.modelConfig);
  const { image, usage } = await provider.generateImage({ model: models.image, prompt, aspectRatio });
  await recordUsage(job, usage);
  await saveGeneratedImage(job, label, image);
  return image.data;
}

export async function runAssets(job: LoadedJob, provider: AiProvider) {
  const { plan, categoryName } = job.input as { plan: BusinessPlan; categoryName: string };

  const [logo, ad] = await Promise.allSettled([
    ensureImage(job, provider, "logo", logoImagePrompt(plan.logoPrompt), "1:1"),
    ensureImage(job, provider, "ad", adImagePrompt(plan.adPrompt), "16:9"),
  ]);

  // Retry for whichever failed. The saved one is reused rather than bought again.
  for (const result of [logo, ad]) {
    if (result.status === "rejected") throw result.reason;
  }
  if (logo.status !== "fulfilled" || ad.status !== "fulfilled") {
    throw new AiError("AI_BAD_OUTPUT", true);
  }

  await saveShareCard(job, () =>
    renderBusinessCard({
      ad: ad.value,
      logo: logo.value,
      shopName: plan.brandName,
      slogan: plan.slogan,
      categoryName,
    }),
  );

  const pdf = await renderBrandKit(plan, { logo: logo.value, ad: ad.value }, categoryName);
  const storagePath = `${job.sessionId}/kit-${randomUUID()}.pdf`;
  await saveStoredFile(storagePath, pdf);
  await db.artifact.create({
    data: {
      sessionId: job.sessionId,
      jobId: job.id,
      kind: "PDF",
      label: "kit",
      mimeType: "application/pdf",
      storagePath,
      sizeBytes: pdf.length,
      expiresAt: artifactExpiry(job),
    },
  });
  return plan;
}
