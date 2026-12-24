import { COOKIE_PATH } from "@/lib/base-path";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { ApiError } from "./api";
import { db } from "./db";
import { env } from "./env";
import { enforceRateLimit } from "./rate-limit";

/** Cookies issued before each station had its own; still accepted until they expire. */
const LEGACY_COOKIE_NAME = "kiosk_auth";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
/** The kiosk page sends its station code here, so one browser can hold all four logins. */
export const KIOSK_HEADER = "x-kiosk";
const CODE_PATTERN = /^[a-z]{1,32}$/;

/** One cookie per station, so testing several stations in one browser does not log the others out. */
export function kioskCookieName(code: string) {
  return `kiosk_auth_${code}`;
}

export function generateKioskKey() {
  return `jfk_${randomBytes(32).toString("base64url")}`;
}

/** Keys are 256-bit random values, so a plain fast hash is sufficient. */
export function hashKioskKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

function sign(payload: string) {
  return createHmac("sha256", env().KIOSK_COOKIE_SECRET).update(payload).digest("base64url");
}

/** Ties a cookie to the key it was issued for, so issuing a new key revokes old cookies. */
function keyTag(keyHash: string) {
  return keyHash.slice(0, 16);
}

export function createKioskToken(kioskId: string, keyHash: string, now = Date.now()) {
  const payload = `${kioskId}.${keyTag(keyHash)}.${now + COOKIE_MAX_AGE_SECONDS * 1000}`;
  return `${payload}.${sign(payload)}`;
}

/** Returns the kiosk id and key tag, or null if the token is forged, malformed or expired. */
export function verifyKioskToken(token: string, now = Date.now()) {
  const [kioskId, tag, expiresAt, signature, ...rest] = token.split(".");
  if (!kioskId || !tag || !expiresAt || !signature || rest.length > 0) return null;

  const expected = Buffer.from(sign(`${kioskId}.${tag}.${expiresAt}`));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  return Number(expiresAt) > now ? { kioskId, tag } : null;
}

export function setKioskCookie(response: NextResponse, kiosk: { id: string; code: string; keyHash: string }) {
  response.cookies.set(kioskCookieName(kiosk.code), createKioskToken(kiosk.id, kiosk.keyHash), {
    httpOnly: true,
    sameSite: "strict",
    secure: env().PUBLIC_BASE_URL.startsWith("https://"),
    path: COOKIE_PATH,
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

/** Authenticates the calling kiosk and applies its per-kiosk rate limit. */
export async function requireKiosk(request: NextRequest) {
  // Image sources cannot send a header, so they name the station in the query.
  const claimed = request.headers.get(KIOSK_HEADER) ?? request.nextUrl.searchParams.get("kiosk");
  const code = claimed && CODE_PATTERN.test(claimed) ? claimed : null;
  const settings = env();
  const localDevelopment =
    settings.NODE_ENV === "development" &&
    settings.KIOSK_DEV_AUTH_BYPASS &&
    ["localhost", "127.0.0.1", "::1"].includes(request.nextUrl.hostname);
  if (localDevelopment) {
    if (!code) throw new ApiError(401, "KIOSK_UNAUTHORIZED", "ไม่พบรหัสบูธสำหรับโหมดพัฒนา");
    const kiosk = await db.kiosk.findUnique({ where: { code }, include: { config: true } });
    if (!kiosk?.config) throw new ApiError(401, "KIOSK_UNAUTHORIZED", "ไม่พบบูธที่ตั้งค่าไว้ในฐานข้อมูลทดสอบ");
    await enforceRateLimit(`kiosk:${kiosk.id}`, 240, 60_000);
    return { ...kiosk, config: kiosk.config };
  }

  const token =
    (code ? request.cookies.get(kioskCookieName(code))?.value : undefined) ??
    request.cookies.get(LEGACY_COOKIE_NAME)?.value;
  const verified = token ? verifyKioskToken(token) : null;
  const unauthorized = new ApiError(401, "KIOSK_UNAUTHORIZED", "เครื่องนี้ยังไม่ได้ลงทะเบียน");
  if (!verified) throw unauthorized;

  const kiosk = await db.kiosk.findUnique({
    where: { id: verified.kioskId },
    include: { config: true },
  });
  // A revoked key, or a cookie issued for an earlier key, no longer works.
  if (!kiosk?.config || !kiosk.keyHash || keyTag(kiosk.keyHash) !== verified.tag) throw unauthorized;
  // A page for one station never acts as another station's login.
  if (code && kiosk.code !== code) throw unauthorized;

  await enforceRateLimit(`kiosk:${kiosk.id}`, 240, 60_000);
  return { ...kiosk, config: kiosk.config };
}

export type AuthenticatedKiosk = Awaited<ReturnType<typeof requireKiosk>>;
