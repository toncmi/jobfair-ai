/** Everything outside this folder depends on this interface, not on a vendor. */

export interface AiUsageReport {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** As reported by the provider. Null if it did not report one. */
  costUsd: number | null;
  latencyMs: number;
}

export interface JsonRequest {
  model: string;
  system: string;
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  timeoutMs?: number;
}

export interface ImageRequest {
  model: string;
  prompt: string;
  aspectRatio: "1:1" | "16:9" | "4:3" | "3:4";
  /** Images the model should work from, such as a visitor's photo. */
  references?: readonly GeneratedImage[];
  /** Asks for routing only to providers that do not keep or collect the data. */
  sensitive?: boolean;
  timeoutMs?: number;
}

export interface GeneratedImage {
  data: Buffer;
  mimeType: string;
}

export interface TranscribeRequest {
  model: string;
  audio: Buffer;
  format: "wav";
  /** ISO-639-1 code. */
  language: string;
  /** Asks for routing only to providers that do not keep or collect the data. */
  sensitive?: boolean;
  timeoutMs?: number;
}

export interface SpeechRequest {
  model: string;
  text: string;
  voiceId: string;
  timeoutMs?: number;
}

export interface VideoRequest {
  model: string;
  /** For a talking-presenter model, the words spoken. */
  script: string;
  presenter: GeneratedImage;
  voiceId: string;
  aspectRatio: "9:16" | "16:9";
}

export type VideoStatus =
  | { state: "pending" }
  | { state: "completed"; costUsd: number | null }
  | { state: "failed"; costUsd: number | null };

export interface AiProvider {
  submitVideo(request: VideoRequest): Promise<{ id: string }>;
  videoStatus(id: string): Promise<VideoStatus>;
  downloadVideo(id: string): Promise<Buffer>;
  generateJson(request: JsonRequest): Promise<{ value: unknown; usage: AiUsageReport }>;
  generateImage(request: ImageRequest): Promise<{ image: GeneratedImage; usage: AiUsageReport }>;
  transcribe(request: TranscribeRequest): Promise<{ text: string; usage: AiUsageReport }>;
  /** Thai speech as MP3. Providers do not report a cost for it. */
  speak(request: SpeechRequest): Promise<{ audio: Buffer; usage: AiUsageReport }>;
}

/** Stable codes stored on jobs. Provider text never reaches the screen or the log. */
export type AiErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_TIMEOUT"
  | "AI_RATE_LIMITED"
  | "AI_OUT_OF_CREDIT"
  | "AI_REJECTED"
  | "AI_UNAVAILABLE"
  | "AI_BAD_OUTPUT";

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(status ? `${code} (HTTP ${status})` : code);
  }
}
