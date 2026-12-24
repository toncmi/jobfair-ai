import { photoExtras } from "./extras";
import { resolveModels, type AiProvider } from "../ai";
import { db } from "../db";
import { recordUsage, saveGeneratedImage, saveShareCard, type LoadedJob } from "../job-support";
import { brandPortrait, renderPortraitCard } from "../share-card";
import { readStoredFile } from "../storage";

interface PortraitInput {
  sourceArtifactId: string;
  careerName: string;
  careerDescription: string;
  skills: string[];
  promptHint: string;
}

export function portraitPrompt(promptHint: string) {
  return `Edit this photo: show this exact same person as ${promptHint}.

Keep the person's face, identity, facial features, skin tone, age, gender presentation and expression exactly as in the photo. Do not beautify, slim, or otherwise alter the face or body. Change only the clothing and the background. Keep the same head position and framing.

Photorealistic. Absolutely no text, letters, numbers, logos, or watermarks anywhere in the image.`;
}

export async function runPortrait(job: LoadedJob, provider: AiProvider) {
  const input = job.input as unknown as PortraitInput;
  const output = {
    careerName: input.careerName,
    description: input.careerDescription,
    skills: input.skills,
  };

  async function deliver(portrait: Buffer) {
    await saveShareCard(job, () => renderPortraitCard({ portrait, careerName: input.careerName }));
    if(process.env.NODE_ENV==="development"){
      const card=await db.artifact.findFirst({where:{jobId:job.id,label:"card",deletedAt:null}});
      if(card)try{await photoExtras(job,portrait,await readStoredFile(card.storagePath))}catch{console.warn("Unable to create optional photo exports")}
    }
  }

  // A retry after saving must not pay for the portrait again.
  const existing = await db.artifact.findFirst({
    where: { jobId: job.id, label: "portrait", deletedAt: null },
  });
  if (existing) {
    await deliver(await readStoredFile(existing.storagePath));
    return output;
  }

  const source = await db.artifact.findFirst({
    where: { id: input.sourceArtifactId, sessionId: job.sessionId, deletedAt: null },
  });
  if (!source) throw new Error("Source photo is no longer available");

  const models = resolveModels(job.session.kiosk.config?.modelConfig);
  const { image, usage } = await provider.generateImage({
    model: models.image,
    prompt: portraitPrompt(input.promptHint),
    aspectRatio: "3:4",
    references: [{ data: await readStoredFile(source.storagePath), mimeType: source.mimeType }],
    sensitive: true,
  });
  await recordUsage(job, usage);
  const portrait = await brandPortrait(image.data);
  await saveGeneratedImage(job, "portrait", { data: portrait, mimeType: "image/png" });
  await deliver(portrait);
  return output;
}
