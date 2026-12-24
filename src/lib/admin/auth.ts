import { COOKIE_PATH } from "@/lib/base-path";
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import type { AdminRole } from "../../generated/prisma/client";
import { ApiError } from "../api";
import { db } from "../db";
import { env } from "../env";
import { enforceRateLimit } from "../rate-limit";
import { redis } from "../redis";
import { burnPasswordCheck, verifyPassword } from "./password";

export const ADMIN_COOKIE = "admin_session";
const SESSION_HOURS = 12;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

const RANK: Record<AdminRole, number> = { VIEWER: 0, OPERATOR: 1, OWNER: 2 };

export function hasRole(role: AdminRole, needed: AdminRole) {
  return RANK[role] >= RANK[needed];
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const wrongLogin = () => new ApiError(401, "LOGIN_FAILED", "อีเมลหรือรหัสผ่านไม่ถูกต้อง");

/** Each check costs about 32 MB and a thread; only a few run at once. */
const MAX_PASSWORD_CHECKS = 2;
let passwordChecks = 0;

async function limitedCheck<T>(check: () => Promise<T>) {
  if (passwordChecks >= MAX_PASSWORD_CHECKS) {
    throw new ApiError(429, "RATE_LIMITED", "มีการเข้าสู่ระบบพร้อมกันมาก รอสักครู่แล้วลองใหม่");
  }
  passwordChecks += 1;
  try {
    return await check();
  } finally {
    passwordChecks -= 1;
  }
}

/** Limits by the caller's address. Called before the request body is read. */
export async function limitLoginAttempts(ip: string) {
  await enforceRateLimit(`admin-login-ip:${ip}`, 20, 15 * 60_000);
}

/**
 * Checks a password and opens a session. The caller applies limitLoginAttempts first. Every failure gives the same answer, so
 * the response does not tell an attacker which accounts exist.
 *
 * Repeated failures lock that account only for the address they came from, so
 * someone guessing from elsewhere cannot lock the real owner out during the event.
 * Passwords are 16 random characters, so guessing from many addresses is not a risk.
 */
export async function login(email: string, password: string, ip: string) {
  const user = await checkCredentials(email, password, ip);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000);
  await db.$transaction([
    db.adminSession.create({ data: { adminUserId: user.id, tokenHash: hashToken(token), expiresAt } }),
    db.adminUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
    db.adminSession.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
  ]);
  await audit(user.id, "admin.login", "admin_user", user.id, { ip });
  return { token, expiresAt };
}

/**
 * The password check behind every sign-in: the same lock and the same answer for
 * any failure. Used by the Admin login and by signing a station in from its page.
 */
export async function checkCredentials(email: string, password: string, ip: string) {
  const normalized = email.trim().toLowerCase();
  const failKey = `admin-login-fail:${normalized}:${ip}`;
  if (Number((await redis().get(failKey)) ?? 0) >= MAX_FAILED_LOGINS) {
    throw new ApiError(423, "ACCOUNT_LOCKED", `ใส่รหัสผิดหลายครั้ง ลองใหม่หลัง ${LOCK_MINUTES} นาที`);
  }

  const user = await db.adminUser.findUnique({ where: { email: normalized } });
  const valid = await limitedCheck(async () => {
    if (!user || user.disabled) {
      await burnPasswordCheck(password);
      return false;
    }
    return verifyPassword(password, user.passwordHash);
  });

  if (!user || !valid) {
    const failed = await redis().incr(failKey);
    if (failed === 1) await redis().pexpire(failKey, LOCK_MINUTES * 60_000);
    if (user && failed === MAX_FAILED_LOGINS) {
      await audit(user.id, "admin.locked", "admin_user", user.id, { ip, email: normalized });
    }
    throw wrongLogin();
  }
  await redis().del(failKey);
  return user;
}

export async function logout(token: string | undefined) {
  if (!token) return;
  await db.adminSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export function setAdminCookie(response: NextResponse, token: string, expiresAt: Date) {
  response.cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: env().PUBLIC_BASE_URL.startsWith("https://"),
    path: COOKIE_PATH,
    expires: expiresAt,
  });
}

export function clearAdminCookie(response: NextResponse) {
  response.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, sameSite: "strict", path: COOKIE_PATH, maxAge: 0 });
}

/** The signed-in admin for a cookie value, or null. Used by pages and API routes. */
export async function adminForToken(token: string | undefined) {
  if (!token) return null;
  const session = await db.adminSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { adminUser: true },
  });
  if (!session || session.expiresAt <= new Date() || session.adminUser.disabled) return null;
  const { id, email, name, role } = session.adminUser;
  return { id, email, name, role };
}

export type Admin = NonNullable<Awaited<ReturnType<typeof adminForToken>>>;

/** A change must come from this site's own pages. */
export function assertSameOrigin(request: NextRequest) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin) return;
  const allowed = [request.nextUrl.origin, new URL(env().PUBLIC_BASE_URL).origin];
  if (!allowed.includes(origin)) {
    throw new ApiError(403, "FORBIDDEN", "ไม่อนุญาตให้ทำรายการนี้");
  }
}

export async function requireAdmin(request: NextRequest, needed: AdminRole = "VIEWER") {
  assertSameOrigin(request);
  const admin = await adminForToken(request.cookies.get(ADMIN_COOKIE)?.value);
  if (!admin) throw new ApiError(401, "ADMIN_UNAUTHORIZED", "กรุณาเข้าสู่ระบบ");
  await enforceRateLimit(`admin:${admin.id}`, 300, 60_000);
  if (!hasRole(admin.role, needed)) {
    throw new ApiError(403, "FORBIDDEN", "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้");
  }
  return admin;
}

export async function audit(
  adminUserId: string | null,
  action: string,
  targetType: string | null,
  targetId: string | null,
  metadata?: Record<string, unknown>,
) {
  await db.auditLog.create({
    data: {
      adminUserId,
      action,
      targetType,
      targetId,
      metadata: metadata === undefined ? undefined : JSON.parse(JSON.stringify(metadata)),
    },
  });
}
