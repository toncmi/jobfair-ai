/**
 * Load and isolation test. Drives all four kiosks at once through their real
 * HTTP APIs, as visitors would, against a server whose AI calls go to
 * scripts/load/fake-ai.ts. Each visitor carries a unique marker; any answer that
 * contains another visitor's marker is counted as a cross-session leak.
 *
 * Usage (see claudedocs/phase-7-report.md for the full setup):
 *   LOAD_BASE=http://localhost:3910 LOAD_KEYS=keys.json LOAD_MINUTES=20 \
 *   LOAD_OUT=result.json DATABASE_URL=... npx tsx scripts/load/run.ts
 *
 * The phone side needs a download link. The QR is only an image, so the test
 * mints its own token for the same file in the load-test database.
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { CONSENT_POLICY_VERSION } from "../../src/lib/activities";
import { db } from "../../src/lib/db";

const BASE = process.env.LOAD_BASE ?? "http://localhost:3910";
const KEYS = JSON.parse(
  (await import("node:fs")).readFileSync(process.env.LOAD_KEYS ?? "keys.json", "utf8"),
) as Record<string, string>;
const MINUTES = Number(process.env.LOAD_MINUTES ?? 10);
const THINK_MS = Number(process.env.LOAD_THINK_MS ?? 1500);
const OUT = process.env.LOAD_OUT ?? "load-result.json";

if (!process.env.DATABASE_URL?.includes("jobfair_load")) {
  throw new Error("Refusing to run: DATABASE_URL must point at the jobfair_load database");
}

type Sample = { name: string; ms: number; status: number };
const samples: Sample[] = [];
const jobWaits: { type: string; ms: number; status: string }[] = [];
const problems: string[] = [];
const counters = { visitors: 0, completed: 0, leaks: 0, crossAccessBlocked: 0, crossAccessAllowed: 0 };
const lastJob: Record<string, { jobId: string; sessionId: string; artifactId?: string }> = {};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const think = () => sleep(THINK_MS * (0.5 + Math.random()));
const marker = () => `LT${randomBytes(4).toString("hex")}`;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${status}`);
  }
}

class Client {
  cookie = "";
  /** The open visit, kept alive like the real kiosk does while a visitor is active. */
  session: string | null = null;
  constructor(
    readonly label: string,
    /** Sent as the address the reverse proxy would set. */
    readonly ip: string,
  ) {}

  async call(name: string, path: string, init: { method?: string; json?: unknown; raw?: Buffer; type?: string } = {}) {
    const headers: Record<string, string> = { origin: BASE, "x-real-ip": this.ip };
    if (this.cookie) headers.cookie = this.cookie;
    let body: BodyInit | undefined;
    if (init.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(init.json);
    } else if (init.raw) {
      headers["content-type"] = init.type ?? "application/octet-stream";
      body = new Uint8Array(init.raw);
    }
    const started = performance.now();
    const response = await fetch(`${BASE}${path}`, {
      method: init.method ?? (body === undefined ? "GET" : "POST"),
      headers,
      body,
      redirect: "manual",
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    samples.push({ name, ms: performance.now() - started, status: response.status });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0]!;
    if (!response.ok) throw new HttpError(response.status, buffer.toString("utf8").slice(0, 200));
    return buffer;
  }

  async json<T>(name: string, path: string, init: Parameters<Client["call"]>[2] = {}) {
    return JSON.parse((await this.call(name, path, init)).toString("utf8")) as T;
  }
}

type Job = { id: string; type: string; status: string; output: unknown; artifacts: { id: string; label: string }[] };

async function waitJob(client: Client, jobId: string, timeoutMs = 120_000) {
  const started = Date.now();
  for (;;) {
    const job = await client.json<Job>("GET /api/jobs/:id", `/api/jobs/${jobId}`);
    if (job.status === "SUCCEEDED" || job.status === "FAILED" || job.status === "CANCELLED") {
      jobWaits.push({ type: job.type, ms: Date.now() - started, status: job.status });
      if (job.status !== "SUCCEEDED") throw new Error(`job ${job.type} ${job.status}`);
      return job;
    }
    if (Date.now() - started > timeoutMs) throw new Error(`job ${job.type} timed out`);
    await sleep(1000);
  }
}

/** Every marker in an answer must be this visitor's own. */
function checkMarkers(where: string, own: string, content: string) {
  const found = new Set(content.match(/LT[0-9a-f]{8}/g) ?? []);
  found.delete(own);
  if (found.size > 0) {
    counters.leaks += 1;
    problems.push(`LEAK in ${where}: saw ${[...found].join(",")} for ${own}`);
  }
  return found.size === 0;
}

/** Another kiosk's job and file must be invisible to this kiosk. */
async function probeCrossAccess(client: Client, code: string) {
  const others = Object.entries(lastJob).filter(([other]) => other !== code);
  const pick = others[Math.floor(Math.random() * others.length)];
  if (!pick) return;
  const [, target] = pick;
  for (const path of [
    `/api/jobs/${target.jobId}`,
    ...(target.artifactId ? [`/api/sessions/${target.sessionId}/artifacts/${target.artifactId}`] : []),
  ]) {
    try {
      await client.call("cross-access probe", path);
      counters.crossAccessAllowed += 1;
      problems.push(`CROSS ACCESS allowed: ${code} read ${path}`);
    } catch (error) {
      if (error instanceof HttpError && error.status >= 400 && error.status < 500) counters.crossAccessBlocked += 1;
      else throw error;
    }
  }
}

/** A phone opening the result page and downloading, with a token minted for the same file. */
async function phone(sessionId: string, video: boolean) {
  const token = randomBytes(32).toString("base64url");
  if (video) {
    await db.aiJob.updateMany({ where: { sessionId, type: "human_video" }, data: { downloadTokenHash: hash(token) } });
  } else {
    const main = await db.artifact.findFirst({ where: { sessionId, downloadTokenHash: { not: null } } });
    if (!main) throw new Error("no download link was issued");
    await db.artifact.update({ where: { id: main.id }, data: { downloadTokenHash: hash(token) } });
  }
  const browser = new Client("phone", `100.64.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`);
  await browser.call("GET /r/:token", `/r/${token}`);
  await browser.call("GET /api/artifacts/:token", `/api/artifacts/${token}`);
}

async function startVisit(client: Client) {
  const { id } = await client.json<{ id: string }>("POST /api/sessions", "/api/sessions", { json: {} });
  await think();
  await client.call("POST /api/sessions/:id/consent", `/api/sessions/${id}/consent`, {
    json: { accepted: true, policyVersion: CONSENT_POLICY_VERSION },
  });
  client.session = id;
  return id;
}

async function finishVisit(client: Client, id: string) {
  client.session = null;
  await client.call("POST /api/sessions/:id/end", `/api/sessions/${id}/end`, { json: { reason: "COMPLETED" } });
}

function jpeg(size = 180_000) {
  const data = randomBytes(size);
  data[0] = 0xff;
  data[1] = 0xd8;
  data[2] = 0xff;
  return data;
}

function wav(seconds = 4) {
  const bytes = 16_000 * 2 * seconds;
  const data = Buffer.alloc(44 + bytes);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + bytes, 4);
  data.write("WAVE", 8);
  return data;
}

const flows: Record<string, (client: Client, own: string) => Promise<void>> = {
  async photo(client, own) {
    const { careers } = await client.json<{ careers: { id: string }[] }>("GET /api/photo/options", "/api/photo/options");
    const id = await startVisit(client);
    await think();
    // Half the visitors say a career that is not on the list.
    let choice: { careerId: string } | { customCareerId: string } = {
      careerId: careers[Math.floor(Math.random() * careers.length)]!.id,
    };
    if (Math.random() < 0.5) {
      await client.json("POST /api/photo/career-voice", `/api/photo/career-voice?sessionId=${id}`, {
        raw: wav(2),
        type: "audio/wav",
      });
      const custom = await client.json<{ customCareerId: string; nameTh: string }>(
        "POST /api/photo/career-check",
        "/api/photo/career-check",
        { json: { sessionId: id, text: `นักบินอวกาศ ${own}` } },
      );
      checkMarkers("custom career", own, custom.nameTh);
      if (!custom.nameTh.includes(own)) problems.push(`custom career for ${own} did not carry its own marker`);
      choice = { customCareerId: custom.customCareerId };
      await think();
    }
    await client.call("POST /api/photo/capture", `/api/photo/capture?sessionId=${id}`, { raw: jpeg(), type: "image/jpeg" });
    await think();
    const { jobId } = await client.json<{ jobId: string }>("POST /api/photo/generate", "/api/photo/generate", {
      json: { sessionId: id, ...choice },
    });
    const job = await waitJob(client, jobId);
    checkMarkers("photo output", own, JSON.stringify(job.output));
    const artifact = job.artifacts[0];
    if (artifact) await client.call("GET session artifact", `/api/sessions/${id}/artifacts/${artifact.id}`);
    lastJob.photo = { jobId, sessionId: id, artifactId: artifact?.id };
    await think();
    await client.call("POST /api/sessions/:id/qr", `/api/sessions/${id}/qr`, { json: {} });
    await probeCrossAccess(client, "photo");
    await finishVisit(client, id);
    await phone(id, false);
  },

  async business(client, own) {
    const options = await client.json<{ categories: { id: string }[] }>("GET /api/business/options", "/api/business/options");
    const id = await startVisit(client);
    await think();
    const plan = await client.json<{ jobId: string }>("POST /api/business/generate (plan)", "/api/business/generate", {
      json: {
        step: "plan",
        sessionId: id,
        brief: { categoryId: options.categories[0]!.id, shopName: `ร้าน ${own}`, audience: "students", style: "friendly" },
      },
    });
    const planJob = await waitJob(client, plan.jobId);
    if (!checkMarkers("business plan", own, JSON.stringify(planJob.output)) || !JSON.stringify(planJob.output).includes(own)) {
      problems.push(`business plan for ${own} did not carry its own marker`);
    }
    await think();
    const assets = await client.json<{ jobId: string }>("POST /api/business/generate (assets)", "/api/business/generate", {
      json: { step: "assets", sessionId: id, review: { brandName: `ร้าน ${own}`, slogan: "สโลแกนทดสอบ" } },
    });
    const assetJob = await waitJob(client, assets.jobId);
    for (const artifact of assetJob.artifacts) {
      await client.call("GET session artifact", `/api/sessions/${id}/artifacts/${artifact.id}`);
    }
    lastJob.business = { jobId: assets.jobId, sessionId: id, artifactId: assetJob.artifacts[0]?.id };
    await client.call("POST /api/sessions/:id/qr", `/api/sessions/${id}/qr`, { json: {} });
    await probeCrossAccess(client, "business");
    await finishVisit(client, id);
    await phone(id, false);
  },

  async interview(client, own) {
    const id = await startVisit(client);
    await think();
    const start = await client.json<{ jobId: string }>("POST /api/interview/start", "/api/interview/start", {
      json: { sessionId: id, setup: { position: "sales", level: "new-graduate", mode: "short" } },
    });
    await waitJob(client, start.jobId);
    // The interviewer speaks every line, as on the real kiosk.
    const speak = (line: unknown) =>
      client.call("POST /api/interview/speech", "/api/interview/speech", { json: { sessionId: id, line } });
    await speak({ kind: "phrase", id: "intro" });
    for (let position = 0; position < 3; position += 1) {
      if (position > 0) await speak({ kind: "phrase", id: `ack${(position - 1) % 3}` });
      await speak({ kind: "question", index: position });
      await think();
      if (position === 0) {
        const voice = await client.json<{ jobId: string }>(
          "POST /api/interview/voice",
          `/api/interview/voice?sessionId=${id}&position=0`,
          { raw: wav(), type: "audio/wav" },
        );
        await waitJob(client, voice.jobId);
      }
      await client.call("POST /api/interview/answer", "/api/interview/answer", {
        json: { sessionId: id, position, transcript: `ผมเคยช่วยลูกค้าเลือกสินค้า ${own}`, skipped: false },
      });
    }
    await speak({ kind: "phrase", id: "closing" });
    const finish = await client.json<{ jobId: string }>("POST /api/interview/finish", "/api/interview/finish", {
      json: { sessionId: id },
    });
    const report = await waitJob(client, finish.jobId);
    checkMarkers("interview report", own, JSON.stringify(report.output));
    lastJob.interview = { jobId: finish.jobId, sessionId: id, artifactId: report.artifacts[0]?.id };
    await client.call("POST /api/sessions/:id/qr", `/api/sessions/${id}/qr`, { json: {} });
    await probeCrossAccess(client, "interview");
    await finishVisit(client, id);
    await phone(id, false);
  },

  async human(client, own) {
    const options = await client.json<{ avatars: { id: string }[] }>("GET /api/human/options", "/api/human/options");
    const avatarId = options.avatars[0]?.id;
    if (!avatarId) throw new Error("no usable presenter in the load database");
    const id = await startVisit(client);
    await think();
    const script = await client.json<{ jobId: string }>("POST /api/human/script", "/api/human/script", {
      json: { sessionId: id, avatarId, topic: "self-intro" },
    });
    await waitJob(client, script.jobId);
    await think();
    const video = await client.json<{ jobId: string }>("POST /api/human/generate", "/api/human/generate", {
      json: { sessionId: id, avatarId, topic: "self-intro", script: `สวัสดีครับ ${own}` },
    });
    // The visitor leaves at once; the kiosk keeps the session only long enough to check the file.
    const done = await waitJob(client, video.jobId, 180_000);
    const file = done.artifacts.find((item) => item.label === "video");
    if (file) {
      const bytes = await client.call("GET session artifact", `/api/sessions/${id}/artifacts/${file.id}`);
      checkMarkers("human video", own, bytes.toString("latin1"));
      if (!bytes.toString("latin1").includes(own)) problems.push(`video for ${own} did not carry its own marker`);
    }
    lastJob.human = { jobId: video.jobId, sessionId: id, artifactId: file?.id };
    await probeCrossAccess(client, "human");
    await finishVisit(client, id);
    await phone(id, true);
  },
};

async function kioskLoop(code: string, until: number) {
  const client = new Client(code, `10.0.0.${Object.keys(flows).indexOf(code) + 10}`);
  await client.call("POST /api/kiosk/auth", "/api/kiosk/auth", { json: { code, key: KEYS[code] } });
  const status = setInterval(() => {
    client.call("GET /api/kiosk/status", "/api/kiosk/status").catch((error: unknown) => {
      problems.push(`${code} status: ${String(error)}`);
    });
  }, 15_000);
  const keepAlive = setInterval(() => {
    if (!client.session) return;
    client.call("POST /api/sessions/:id/keepalive", `/api/sessions/${client.session}/keepalive`, { json: {} }).catch(() => undefined);
  }, 20_000);
  try {
    while (Date.now() < until) {
      const own = marker();
      counters.visitors += 1;
      try {
        await flows[code]!(client, own);
        counters.completed += 1;
      } catch (error) {
        if (client.session) await finishVisit(client, client.session).catch(() => undefined);
        const detail = error instanceof HttpError ? `${error.status} ${error.body}` : String(error);
        problems.push(`${code} visitor ${own}: ${detail}`);
      }
      await sleep(THINK_MS * 2);
    }
  } finally {
    clearInterval(status);
    clearInterval(keepAlive);
  }
}

function percentile(values: number[], p: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function summarise() {
  const byName = new Map<string, Sample[]>();
  for (const sample of samples) byName.set(sample.name, [...(byName.get(sample.name) ?? []), sample]);
  const endpoints = [...byName.entries()]
    .map(([name, list]) => {
      const ms = list.map((item) => item.ms);
      return {
        name,
        count: list.length,
        errors: list.filter((item) => item.status >= 500 || item.status === 429).length,
        p50: Math.round(percentile(ms, 50)),
        p95: Math.round(percentile(ms, 95)),
        p99: Math.round(percentile(ms, 99)),
        max: Math.round(Math.max(...ms)),
      };
    })
    .sort((a, b) => b.p95 - a.p95);

  const jobs = [...new Set(jobWaits.map((item) => item.type))].map((type) => {
    const list = jobWaits.filter((item) => item.type === type);
    const ms = list.map((item) => item.ms);
    return {
      type,
      count: list.length,
      failed: list.filter((item) => item.status !== "SUCCEEDED").length,
      p50: Math.round(percentile(ms, 50)),
      p95: Math.round(percentile(ms, 95)),
    };
  });

  const all = samples.filter((item) => item.name !== "cross-access probe");
  return {
    minutes: MINUTES,
    counters,
    requests: all.length,
    serverErrors: all.filter((item) => item.status >= 500).length,
    rateLimited: all.filter((item) => item.status === 429).length,
    p95AllMs: Math.round(percentile(all.map((item) => item.ms), 95)),
    endpoints,
    jobs,
    problems: problems.slice(0, 50),
    problemCount: problems.length,
  };
}

async function main() {
  const until = Date.now() + MINUTES * 60_000;
  console.log(`Load test: 4 kiosks for ${MINUTES} min against ${BASE}`);
  const progress = setInterval(() => {
    console.log(
      `${new Date().toISOString()} visitors=${counters.visitors} done=${counters.completed} requests=${samples.length} problems=${problems.length} leaks=${counters.leaks}`,
    );
  }, 60_000);
  await Promise.all(Object.keys(flows).map((code) => kioskLoop(code, until)));
  clearInterval(progress);

  // Duplicate jobs were seen once in Phase 4; count them here.
  const duplicates = await db.$queryRaw<{ session_id: string; type: string; n: number }[]>`
    SELECT session_id, type, COUNT(*)::int AS n FROM ai_jobs
    WHERE type IN ('interview_questions', 'interview_report', 'human_video', 'photo_portrait')
    GROUP BY session_id, type HAVING COUNT(*) > 1`;

  const result = { ...summarise(), duplicateJobs: duplicates.length };
  writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ ...result, endpoints: result.endpoints.slice(0, 8), problems: result.problems.slice(0, 10) }, null, 2));
  await db.$disconnect();
}

await main();
