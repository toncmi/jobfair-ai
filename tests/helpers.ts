import { NextRequest } from "next/server";
import { ACTIVITIES } from "@/lib/activities";
import { db } from "@/lib/db";
import { createKioskToken, hashKioskKey } from "@/lib/kiosk-auth";
import { redis } from "@/lib/redis";

if (!process.env.DATABASE_URL?.endsWith("/jobfair_test")) {
  throw new Error("Refusing to reset a database that is not jobfair_test");
}

/** Empties the test database and creates the four kiosks with known keys. */
export async function resetAll() {
  await db.$executeRawUnsafe(
    "TRUNCATE kiosks, sessions, consent_records, ai_jobs, ai_usage, artifacts, interview_answers, interview_reports, business_categories RESTART IDENTITY CASCADE",
  );
  await redis().flushdb();

  for (const activity of Object.values(ACTIVITIES)) {
    await db.kiosk.create({
      data: {
        code: activity.code,
        name: activity.stationName,
        stationNumber: activity.stationNumber,
        activity: activity.dbActivity,
        keyHash: hashKioskKey(testKey(activity.code)),
        config: { create: {} },
      },
    });
  }
}

export function testKey(code: string) {
  return `test-key-${code}`;
}

export async function kioskByCode(code: string) {
  return db.kiosk.findUniqueOrThrow({ where: { code } });
}

export async function kioskCookie(code: string) {
  const kiosk = await kioskByCode(code);
  return `kiosk_auth=${createKioskToken(kiosk.id, kiosk.keyHash ?? "")}`;
}

export function call(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
    rawBody?: string;
    ip?: string;
    origin?: string;
  } = {},
) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.ip) headers.set("x-real-ip", options.ip);
  if (options.origin) headers.set("origin", options.origin);
  const body = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  return new NextRequest(`http://localhost${path}`, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
    headers,
    body,
  });
}

export function params(id: string) {
  return { params: Promise.resolve({ id }) };
}
