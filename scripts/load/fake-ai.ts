/**
 * A stand-in for OpenRouter during load tests, so no real credit is spent.
 * It answers in OpenRouter's shapes with realistic delays, and copies any visitor
 * marker (LT followed by 8 hex digits) it finds in a request into its answer, so
 * the load test can prove that no visitor's content reaches another session.
 *
 * Usage: npx tsx scripts/load/fake-ai.ts   (listens on FAKE_AI_PORT, default 4790)
 */
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_AI_PORT ?? 4790);
const SCALE = Number(process.env.FAKE_AI_DELAY_SCALE ?? 1);
const DELAY = { chat: 2000, image: 4000, transcribe: 1000, video: 300, speech: 1500 };
const VIDEO_READY_MS = 15_000;
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==";

const videos = new Map<string, { markers: string[]; readyAt: number }>();
let requests = 0;

function markersIn(text: string) {
  return [...new Set(text.match(/LT[0-9a-f]{8}/g) ?? [])];
}

function tag(markers: string[]) {
  return markers.length ? ` ${markers.join(" ")}` : "";
}

function chatValue(schema: string, markers: string[]) {
  const m = tag(markers);
  switch (schema) {
    case "business_plan":
      return {
        brandName: `ร้านทดสอบ${m}`.slice(0, 40),
        slogan: `สโลแกนทดสอบ${m}`,
        concept: `แนวคิดร้านสำหรับทดสอบระบบ${m}`,
        salesChannels: [
          { name: "หน้าร้าน", reason: "ลูกค้าในชุมชนแวะมาได้" },
          { name: "LINE Official", reason: "รับออเดอร์ล่วงหน้า" },
        ],
        marketingSteps: ["ถ่ายรูปเมนูลงโซเชียล", "แจกบัตรสะสมแต้ม", "ร่วมออกบูธ"],
        logoPrompt: "A simple leaf",
        adPrompt: "A cup on a table",
      };
    case "interview_questions":
      return { questions: ["เล่าประสบการณ์ของคุณ", "คุณแก้ปัญหาลูกค้าอย่างไร", "ทำไมสนใจงานนี้", "จุดแข็งของคุณคืออะไร", "เป้าหมายในห้าปี"] };
    case "interview_evaluation":
      return {
        scores: { relevance: 70, clarity: 65, examples: 60, completeness: 55 },
        strengths: [`ตอบตรงคำถาม${m}`],
        improvements: ["ยกตัวอย่างให้ชัดขึ้น"],
        guidance: [{ question: "เล่าประสบการณ์ของคุณ", tip: "เล่าเป็นลำดับเหตุการณ์" }],
      };
    case "presenter_script":
      return { script: "สวัสดีครับ ยินดีต้อนรับสู่งานมหกรรมอาชีพ" };
    case "script_check":
      return { allowed: true, reason: "ok" };
    case "custom_career":
      return {
        allowed: true,
        reason: "ok",
        nameTh: `อาชีพทดสอบ${m}`.slice(0, 40),
        description: "อาชีพสำหรับทดสอบระบบ",
        skills: ["ทักษะหนึ่ง", "ทักษะสอง", "ทักษะสาม"],
        promptHint: "a test worker in a plain uniform, in a bright office",
      };
    default:
      return {};
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms * SCALE));

function send(response: import("node:http").ServerResponse, status: number, body: unknown) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => (raw += chunk));
  request.on("end", () => {
    requests += 1;
    void (async () => {
      const path = request.url ?? "";
      const markers = markersIn(raw);

      if (path.endsWith("/chat/completions")) {
        await sleep(DELAY.chat);
        const body = JSON.parse(raw) as { response_format?: { json_schema?: { name?: string } } };
        const schema = body.response_format?.json_schema?.name ?? "";
        send(response, 200, {
          choices: [{ message: { content: JSON.stringify(chatValue(schema, markers)) } }],
          usage: { prompt_tokens: 500, completion_tokens: 300, cost: 0.002 },
        });
      } else if (path.endsWith("/images")) {
        await sleep(DELAY.image);
        send(response, 200, {
          data: [{ b64_json: PNG_BASE64, media_type: "image/png" }],
          usage: { prompt_tokens: 0, completion_tokens: 1120, cost: 0.04 },
        });
      } else if (path.endsWith("/audio/speech")) {
        await sleep(DELAY.speech);
        response.statusCode = 200;
        response.setHeader("Content-Type", "audio/mpeg");
        response.end(Buffer.from("ID3fake-mp3".padEnd(4096, ".")));
      } else if (path.endsWith("/audio/transcriptions")) {
        await sleep(DELAY.transcribe);
        send(response, 200, { text: "คำตอบจากเสียงทดสอบ", usage: { cost: 0.001 } });
      } else if (path.endsWith("/videos") && request.method === "POST") {
        await sleep(DELAY.video);
        const id = `vid-${requests}-${Date.now()}`;
        videos.set(id, { markers, readyAt: Date.now() + VIDEO_READY_MS * SCALE });
        send(response, 200, { id, status: "pending" });
      } else if (path.includes("/videos/") && path.includes("/content")) {
        const id = decodeURIComponent(path.split("/videos/")[1]!.split("/")[0]!);
        const video = videos.get(id);
        response.statusCode = video ? 200 : 404;
        response.setHeader("Content-Type", "video/mp4");
        // Not a playable video; the bytes carry the markers so the test can check them.
        response.end(Buffer.from(`FAKEMP4${tag(video?.markers ?? [])}`.padEnd(2048, ".")));
      } else if (path.includes("/videos/")) {
        const id = decodeURIComponent(path.split("/videos/")[1]!);
        const video = videos.get(id);
        if (!video) return send(response, 404, {});
        const done = Date.now() >= video.readyAt;
        send(response, 200, done ? { status: "completed", usage: { cost: 0.5 } } : { status: "in_progress" });
      } else {
        send(response, 404, {});
      }
    })().catch((error: unknown) => {
      console.error(error);
      send(response, 500, {});
    });
  });
}).listen(PORT, "127.0.0.1", () => {
  console.log(`Fake AI listening on http://127.0.0.1:${PORT}/api/v1`);
});

setInterval(() => {
  const cutoff = Date.now() - 30 * 60_000;
  for (const [id, video] of videos) if (video.readyAt < cutoff) videos.delete(id);
}, 60_000).unref();
