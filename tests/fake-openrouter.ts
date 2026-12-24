import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** A smallest-possible valid PNG, so the PDF step embeds a real image. */
export const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==";

export interface FakeReply {
  status?: number;
  body?: unknown;
  rawBody?: string;
  bytes?: Buffer;
  delayMs?: number;
}

/**
 * Local stand-in for OpenRouter's HTTP API, used to test failure handling
 * without spending credit. It proves our logic, not the real service.
 */
export class FakeOpenRouter {
  private server: Server | undefined;
  readonly requests: { path: string; body: Record<string, unknown>; auth?: string }[] = [];
  chat: FakeReply[] = [];
  images: FakeReply[] = [];
  transcriptions: FakeReply[] = [];
  videoSubmits: FakeReply[] = [];
  videoPolls: FakeReply[] = [];
  videoContent: FakeReply[] = [];
  speech: FakeReply[] = [];

  get url() {
    return `http://127.0.0.1:${(this.server?.address() as AddressInfo).port}/api/v1`;
  }

  count(suffix: string) {
    return this.requests.filter((request) => request.path.endsWith(suffix)).length;
  }

  async start() {
    this.server = createServer((request, response) => {
      let raw = "";
      request.on("data", (chunk) => (raw += chunk));
      request.on("end", () => {
        const path = request.url ?? "";
        this.requests.push({
          path,
          body: JSON.parse(raw || "{}") as Record<string, unknown>,
          auth: request.headers.authorization,
        });
        const reply = path.endsWith("/audio/speech")
          ? this.speech.shift()
          : path.endsWith("/images")
          ? this.images.shift()
          : path.endsWith("/audio/transcriptions")
            ? this.transcriptions.shift()
            : path.endsWith("/videos")
              ? this.videoSubmits.shift()
              : path.includes("/content")
                ? this.videoContent.shift()
                : path.includes("/videos/")
                  ? this.videoPolls.shift()
                  : this.chat.shift();
        const send = () => {
          response.statusCode = reply?.status ?? 200;
          if (reply?.bytes) {
            response.setHeader("Content-Type", "video/mp4");
            response.end(reply.bytes);
            return;
          }
          response.setHeader("Content-Type", "application/json");
          response.end(reply?.rawBody ?? JSON.stringify(reply?.body ?? {}));
        };
        if (reply?.delayMs) setTimeout(send, reply.delayMs);
        else send();
      });
    });
    await new Promise<void>((resolve) => this.server?.listen(0, "127.0.0.1", resolve));
  }

  async stop() {
    this.server?.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
  }

  reset() {
    this.requests.length = 0;
    this.chat = [];
    this.images = [];
    this.transcriptions = [];
    this.videoSubmits = [];
    this.videoPolls = [];
    this.videoContent = [];
    this.speech = [];
  }
}

export function transcriptReply(text: string, cost = 0.001): FakeReply {
  return { body: { text, usage: { input_tokens: 10, output_tokens: 20, cost } } };
}

export const VALID_PLAN = {
  brandName: "ร้านกาแฟบ้านสวน",
  slogan: "กาแฟดีจากสวนใกล้บ้าน",
  concept: "ร้านกาแฟเล็กๆ ที่ใช้เมล็ดจากเกษตรกรในท้องถิ่น เน้นบรรยากาศอบอุ่นสำหรับคนในชุมชน",
  salesChannels: [
    { name: "หน้าร้าน", reason: "ลูกค้าในชุมชนแวะมาได้ทุกวัน" },
    { name: "LINE Official", reason: "แจ้งเมนูใหม่และรับออเดอร์ล่วงหน้าได้สะดวก" },
  ],
  marketingSteps: ["ถ่ายรูปเมนูลงโซเชียล", "แจกบัตรสะสมแต้ม", "ร่วมออกบูธในงานชุมชน"],
  logoPrompt: "A simple coffee bean inside a leaf",
  adPrompt: "A cup of coffee on a wooden table in a garden",
};

export function chatReply(value: unknown, cost = 0.001): FakeReply {
  return {
    body: {
      choices: [{ message: { content: JSON.stringify(value) } }],
      usage: { prompt_tokens: 100, completion_tokens: 200, cost },
    },
  };
}

export function imageReply(cost = 0.07): FakeReply {
  return {
    body: {
      data: [{ b64_json: PNG_BASE64, media_type: "image/png" }],
      usage: { prompt_tokens: 0, completion_tokens: 1120, cost },
    },
  };
}
