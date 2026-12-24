import { z } from "zod";
import { env } from "../env";
import { OpenRouterProvider } from "./openrouter";
import type { AiProvider } from "./provider";

export * from "./provider";

export function aiProvider(): AiProvider {
  const { OPENROUTER_API_KEY, OPENROUTER_BASE_URL } = env();
  return new OpenRouterProvider(OPENROUTER_API_KEY, OPENROUTER_BASE_URL);
}

const modelConfig = z.object({
  text: z.string().min(1).default("anthropic/claude-haiku-5.5"),
  image: z.string().min(1).default("google/gemini-3.1-flash-image"),
  // Chosen by comparing six models on Thai speech: see claudedocs/phase-4-report.md.
  transcribe: z.string().min(1).default("elevenlabs/scribe-v2"),
  // Scoring needs more judgement than generating a plan.
  evaluate: z.string().min(1).default("anthropic/claude-sonnet-5.5"),
  // Verified to speak Thai with matching lips using HeyGen's multilingual voices.
  video: z.string().min(1).default("heygen/avatar-iv"),
  // The interviewer's voice. Read Thai back with no errors in testing.
  speech: z.string().min(1).default("elevenlabs/eleven-v3"),
});

/** Model ids come from each kiosk's config, so they change without a deploy. */
export function resolveModels(stored: unknown) {
  const parsed = modelConfig.safeParse(stored ?? {});
  return parsed.success ? parsed.data : modelConfig.parse({});
}
