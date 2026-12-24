import { withBase } from "@/lib/base-path";
/** Thrown for any response the server rejected. Network failures throw TypeError. */
export class KioskApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** The server's own Thai message, written for the visitor. */
    readonly userMessage: string | null = null,
  ) {
    super(code);
  }
}

export interface KioskStatus {
  resetId?: string|null;
  code: string;
  enabled: boolean;
  idleSeconds: number;
  warningSeconds: number;
  retentionHours: number;
  privacy: { controller: string; contact: string; qrSvg: string };
}

/** The station this page is, from its address (/kiosk/<code>). Picks that station's login cookie. */
function stationHeader(): Record<string, string> {
  const match = /\/kiosk\/([a-z]+)/.exec(window.location.pathname);
  return match ? { "X-Kiosk": match[1]! } : {};
}

/** For an image source, which cannot carry a header: the station goes in the query instead. */
export function kioskFileUrl(path: string, station: string) {
  return withBase(`${path}${path.includes("?") ? "&" : "?"}kiosk=${station}`);
}

async function request<T>(path: string, body?: unknown, keepalive = false, signal?: AbortSignal): Promise<T> {
  const response = await fetch(withBase(path), {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? stationHeader() : { "Content-Type": "application/json", ...stationHeader() },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
    keepalive,
    signal,
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new KioskApiError(
      response.status,
      data?.error?.code ?? "UNKNOWN",
      data?.error?.message ?? null,
    );
  }
  return (await response.json()) as T;
}

export interface HumanOptions {
  avatars: { id: string; name: string; imagePath: string }[];
  topics: readonly { id: string; label: string; hint: string; example?: string }[];
}

export interface CareerOption {
  id: string;
  nameTh: string;
  tagline: string | null;
  imagePath: string | null;
  emerging: boolean;
}

/** A career the visitor named themselves, checked and written up by the server. */
export interface CustomCareer {
  customCareerId: string;
  nameTh: string;
  description: string;
}

export interface Interviewer {
  name: string;
  imagePath: string;
  role: string;
}

export type SpeechLine =
  | { kind: "question"; index: number }
  | { kind: "phrase"; id: "intro" | "ack0" | "ack1" | "ack2" | "closing" };

export interface BusinessOptions {
  categories: { id: string; nameTh: string }[];
  audiences: readonly { id: string; label: string }[];
  styles: readonly { id: string; label: string }[];
}

export interface JobStatus {
  id: string;
  type: string;
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  errorCode: string | null;
  output: unknown;
  artifacts: { id: string; label: string; mimeType: string }[];
}

async function upload<T>(path: string, file: Blob): Promise<T> {
  const response = await fetch(withBase(path), {
    method: "POST",
    headers: { "Content-Type": file.type, ...stationHeader() },
    body: file,
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    throw new KioskApiError(response.status, data?.error?.code ?? "UNKNOWN");
  }
  return (await response.json()) as T;
}

export const kioskApi = {
  humanOptions: () => request<HumanOptions>("/api/human/options"),
  startScript: (sessionId: string, input: { avatarId: string; topic: string }) =>
    request<{ jobId: string }>("/api/human/script", { sessionId, ...input }),
  startVideo: (sessionId: string, input: { avatarId: string; topic: string; script: string }) =>
    request<{ jobId: string; svg: string }>("/api/human/generate", { sessionId, ...input }),
  startInterview: (
    sessionId: string,
    setup: { position: string; level: string; mode: "short" | "full" | "challenge";style?:string;language?:string },
  ) => request<{ jobId: string; interviewer: Interviewer }>("/api/interview/start", { sessionId, setup }),
  /** The interviewer's voice for one line, and the words to show while it plays. */
  speech: async (sessionId: string, line: SpeechLine) => {
    const response = await fetch(withBase("/api/interview/speech"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...stationHeader() },
      body: JSON.stringify({ sessionId, line }),
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) throw new KioskApiError(response.status, "SPEECH_FAILED");
    const caption = decodeURIComponent(response.headers.get("X-Caption") ?? "");
    return { audio: await response.blob(), caption };
  },
  uploadVoice: (sessionId: string, position: number, wav: Blob) =>
    upload<{ jobId: string }>(
      `/api/interview/voice?sessionId=${sessionId}&position=${position}`,
      wav,
    ),
  saveAnswer: (
    sessionId: string,
    input: { position: number; transcript?: string; skipped: boolean },
  ) => request<{ ok: true }>("/api/interview/answer", { sessionId, ...input }),
  finishInterview: (sessionId: string) =>
    request<{ jobId: string }>("/api/interview/finish", { sessionId }),
  careers: () => request<{ careers: CareerOption[] }>("/api/photo/options"),
  transcribeCareer: (sessionId: string, wav: Blob) =>
    upload<{ text: string }>(`/api/photo/career-voice?sessionId=${sessionId}`, wav),
  checkCareer: (sessionId: string, text: string) =>
    request<CustomCareer>("/api/photo/career-check", { sessionId, text }),
  startCustomPortrait: (sessionId: string, customCareerId: string) =>
    request<{ jobId: string }>("/api/photo/generate", { sessionId, customCareerId }),
  uploadPhoto: (sessionId: string, photo: Blob) =>
    upload<{ photoId: string }>(`/api/photo/capture?sessionId=${sessionId}`, photo),
  startPortrait: (sessionId: string, careerId: string) =>
    request<{ jobId: string }>("/api/photo/generate", { sessionId, careerId }),
  businessOptions: () => request<BusinessOptions>("/api/business/options"),
  startPlan: (
    sessionId: string,
    brief: { categoryId: string; shopName?: string; audience: string; style: string },
  ) => request<{ jobId: string }>("/api/business/generate", { step: "plan", sessionId, brief }),
  startAssets: (sessionId: string, review: { brandName: string; slogan: string }) =>
    request<{ jobId: string }>("/api/business/generate", { step: "assets", sessionId, review }),
  job: (id: string, signal?: AbortSignal) => request<JobStatus>(`/api/jobs/${id}`, undefined, false, signal),
  issueQr: (sessionId: string) =>
    request<{ svg: string; expiresAt: string }>(`/api/sessions/${sessionId}/qr`, {}),
  authenticate: (code: string, key: string) =>
    request<{ ok: true }>("/api/kiosk/auth", { code, key }),
  signIn: (email: string, password: string) =>
    request<{ ok: true; stations: string[] }>("/api/kiosk/login", { email, password }),
  status: () => request<KioskStatus>("/api/kiosk/status"),
  startSession: () => request<{ id: string }>("/api/sessions", {}),
  consent: (id: string, accepted: boolean, policyVersion: string) =>
    request<{ stage: string | null }>(`/api/sessions/${id}/consent`, {
      accepted,
      policyVersion,
    }),
  keepAlive: (id: string) => request<{ expiresAt: string }>(`/api/sessions/${id}/keepalive`, {}),
  endSession: (id: string, reason: "COMPLETED" | "CANCELLED" | "TIMEOUT") =>
    // keepalive lets the request finish even if the page reloads right after.
    request<{ ok: true }>(`/api/sessions/${id}/end`, { reason }, true),
};
