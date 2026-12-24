import { AiError, type AiProvider, type AiUsageReport, type VideoStatus } from "./provider";

const DEFAULT_TEXT_TIMEOUT_MS = 60_000;
const DEFAULT_IMAGE_TIMEOUT_MS = 120_000;
const DEFAULT_TRANSCRIBE_TIMEOUT_MS = 90_000;

interface ProviderUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  cost?: number;
}

function classifyStatus(status: number) {
  if (status === 402) return new AiError("AI_OUT_OF_CREDIT", false, status);
  if (status === 408) return new AiError("AI_TIMEOUT", true, status);
  if (status === 429) return new AiError("AI_RATE_LIMITED", true, status);
  if (status >= 500) return new AiError("AI_UNAVAILABLE", true, status);
  return new AiError("AI_REJECTED", false, status);
}

export class OpenRouterProvider implements AiProvider {
  constructor(
    private readonly apiKey: string | undefined,
    private readonly baseUrl: string,
  ) {}

  private async post(path: string, body: unknown, timeoutMs: number) {
    if (!this.apiKey) throw new AiError("AI_NOT_CONFIGURED", false);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new AiError(timedOut ? "AI_TIMEOUT" : "AI_UNAVAILABLE", true);
    }

    if (!response.ok) throw classifyStatus(response.status);

    try {
      return (await response.json()) as unknown;
    } catch {
      throw new AiError("AI_BAD_OUTPUT", true);
    }
  }

  private usage(model: string, usage: ProviderUsage | undefined, startedAt: number): AiUsageReport {
    return {
      provider: "openrouter",
      model,
      inputTokens: usage?.prompt_tokens ?? 0,
      outputTokens: usage?.completion_tokens ?? 0,
      costUsd: usage?.cost ?? null,
      latencyMs: Date.now() - startedAt,
    };
  }

  async generateJson(request: Parameters<AiProvider["generateJson"]>[0]) {
    const startedAt = Date.now();
    const data = (await this.post(
      "/chat/completions",
      {
        model: request.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.prompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: request.schemaName, strict: true, schema: request.schema },
        },
        // Only route to providers that really honour the schema.
        provider: { require_parameters: true },
      },
      request.timeoutMs ?? DEFAULT_TEXT_TIMEOUT_MS,
    )) as {
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: ProviderUsage;
    };

    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new AiError("AI_BAD_OUTPUT", true);

    let value: unknown;
    try {
      value = JSON.parse(content);
    } catch {
      throw new AiError("AI_BAD_OUTPUT", true);
    }
    return { value, usage: this.usage(request.model, data.usage, startedAt) };
  }

  private async get(path: string, timeoutMs = 30_000) {
    if (!this.apiKey) throw new AiError("AI_NOT_CONFIGURED", false);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new AiError(timedOut ? "AI_TIMEOUT" : "AI_UNAVAILABLE", true);
    }
    if (!response.ok) throw classifyStatus(response.status);
    return response;
  }

  /**
   * Verified with heygen/avatar-iv: the photo may be a data URL, the script goes in
   * `prompt`, and the voice in provider options. Video is not eligible for ZDR.
   */
  async submitVideo(request: Parameters<AiProvider["submitVideo"]>[0]) {
    const data = (await this.post(
      "/videos",
      {
        model: request.model,
        prompt: request.script,
        input_references: [
          {
            type: "image_url",
            image_url: {
              url: `data:${request.presenter.mimeType};base64,${request.presenter.data.toString("base64")}`,
            },
          },
        ],
        resolution: "720p",
        aspect_ratio: request.aspectRatio,
        provider: { options: { heygen: { voice_id: request.voiceId } } },
      },
      DEFAULT_TEXT_TIMEOUT_MS,
    )) as { id?: string };
    if (!data.id) throw new AiError("AI_BAD_OUTPUT", true);
    return { id: data.id };
  }

  async videoStatus(id: string): Promise<VideoStatus> {
    const response = await this.get(`/videos/${encodeURIComponent(id)}`);
    const data = (await response.json()) as { status?: string; usage?: { cost?: number | null } };
    if (data.status === "completed") return { state: "completed", costUsd: data.usage?.cost ?? null };
    if (data.status === "failed" || data.status === "cancelled" || data.status === "expired") {
      return { state: "failed", costUsd: data.usage?.cost ?? null };
    }
    return { state: "pending" };
  }

  async downloadVideo(id: string) {
    const response = await this.get(`/videos/${encodeURIComponent(id)}/content?index=0`, 120_000);
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length === 0) throw new AiError("AI_BAD_OUTPUT", true);
    return data;
  }

  /** Verified with elevenlabs/eleven-v3: Thai read back with no errors, about 2 seconds a line. */
  async speak(request: Parameters<AiProvider["speak"]>[0]) {
    if (!this.apiKey) throw new AiError("AI_NOT_CONFIGURED", false);
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/audio/speech`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: request.model,
          input: request.text,
          voice: request.voiceId,
          response_format: "mp3",
        }),
        signal: AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TEXT_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new AiError(timedOut ? "AI_TIMEOUT" : "AI_UNAVAILABLE", true);
    }
    if (!response.ok) throw classifyStatus(response.status);
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length === 0) throw new AiError("AI_BAD_OUTPUT", true);
    return { audio, usage: this.usage(request.model, undefined, startedAt) };
  }

  async transcribe(request: Parameters<AiProvider["transcribe"]>[0]) {
    const startedAt = Date.now();
    const data = (await this.post(
      "/audio/transcriptions",
      {
        model: request.model,
        input_audio: { data: request.audio.toString("base64"), format: request.format },
        language: request.language,
        // Verified: models without a ZDR endpoint are refused with 404, not sent the audio.
        ...(request.sensitive ? { provider: { data_collection: "deny", zdr: true } } : {}),
      },
      request.timeoutMs ?? DEFAULT_TRANSCRIBE_TIMEOUT_MS,
    )) as {
      text?: string;
      usage?: { input_tokens?: number; output_tokens?: number; cost?: number };
    };

    if (typeof data.text !== "string") throw new AiError("AI_BAD_OUTPUT", true);
    return {
      text: data.text.trim(),
      usage: this.usage(
        request.model,
        {
          prompt_tokens: data.usage?.input_tokens,
          completion_tokens: data.usage?.output_tokens,
          cost: data.usage?.cost,
        },
        startedAt,
      ),
    };
  }

  async generateImage(request: Parameters<AiProvider["generateImage"]>[0]) {
    const startedAt = Date.now();
    const data = (await this.post(
      "/images",
      {
        model: request.model,
        prompt: request.prompt,
        aspect_ratio: request.aspectRatio,
        resolution: "1K",
        n: 1,
        ...(request.references?.length
          ? {
              input_references: request.references.map((reference) => ({
                type: "image_url",
                image_url: {
                  url: `data:${reference.mimeType};base64,${reference.data.toString("base64")}`,
                },
              })),
            }
          : {}),
        // OpenRouter documents these for chat. Its image docs do not confirm them,
        // so this is a request, not proof. See claudedocs for what was verified.
        ...(request.sensitive ? { provider: { data_collection: "deny", zdr: true } } : {}),
      },
      request.timeoutMs ?? DEFAULT_IMAGE_TIMEOUT_MS,
    )) as {
      data?: { b64_json?: string; media_type?: string }[];
      usage?: ProviderUsage;
    };

    const first = data.data?.[0];
    if (!first?.b64_json) throw new AiError("AI_BAD_OUTPUT", true);

    const image = Buffer.from(first.b64_json, "base64");
    const mimeType = first.media_type ?? "image/png";
    if (image.length === 0 || !["image/png", "image/jpeg"].includes(mimeType)) {
      throw new AiError("AI_BAD_OUTPUT", true);
    }
    return {
      image: { data: image, mimeType },
      usage: this.usage(request.model, data.usage, startedAt),
    };
  }
}
