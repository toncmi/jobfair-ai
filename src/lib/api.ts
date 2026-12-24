import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { env } from "./env";

const MAX_BODY_BYTES = 16 * 1024;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function errorResponse(status: number, code: string, message: string) {
  return json({ error: { code, message } }, status);
}

/** Turns thrown errors into safe JSON. Details stay in the server log only. */
export function handle<Context>(
  handler: (request: NextRequest, context: Context) => Promise<Response>,
) {
  return async (request: NextRequest, context: Context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof ApiError) {
        return errorResponse(error.status, error.code, error.message);
      }
      console.error(`${request.method} ${request.nextUrl.pathname} failed:`, error);
      return errorResponse(500, "INTERNAL_ERROR", "ระบบขัดข้อง ลองใหม่อีกครั้ง");
    }
  };
}

/**
 * Reads a request body but stops as soon as it passes the limit, so an oversized or
 * endless upload is refused without being held in memory.
 */
export async function readBody(request: Request, maxBytes: number, tooLarge: ApiError) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw tooLarge;
  if (!request.body) return Buffer.alloc(0);

  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

export async function parseBody<Schema extends z.ZodType>(
  request: NextRequest,
  schema: Schema,
): Promise<z.infer<Schema>> {
  const text = (
    await readBody(request, MAX_BODY_BYTES, new ApiError(413, "BODY_TOO_LARGE", "ข้อมูลที่ส่งมีขนาดใหญ่เกินไป"))
  ).toString("utf8");

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "รูปแบบข้อมูลไม่ถูกต้อง");
  }

  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, "INVALID_INPUT", "ข้อมูลไม่ครบหรือไม่ถูกต้อง");
  }
  return parsed.data;
}

/**
 * The caller's address, from the single header the reverse proxy overwrites
 * (Caddy: header_up X-Real-IP {remote_host}). Forwarded-for chains and CDN headers
 * are ignored because a client can send them itself.
 */
export function clientIpFrom(headers: Headers) {
  return headers.get(env().CLIENT_IP_HEADER)?.trim() || "unknown";
}

export function clientIp(request: NextRequest) {
  return clientIpFrom(request.headers);
}
