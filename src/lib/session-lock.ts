import { randomBytes } from "node:crypto";
import { ApiError } from "./api";
import { redis } from "./redis";

const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

/**
 * Runs one paid request per session at a time, so two requests sent together cannot
 * both pass a "how many so far" check. The kiosk never sends them together; a second
 * one is refused rather than queued. The lock expires on its own if a process dies.
 */
export async function withSessionLock<T>(sessionId: string, work: () => Promise<T>) {
  const key = `session-lock:${sessionId}`;
  const owner = randomBytes(12).toString("hex");
  let acquired: string | null;
  try {
    acquired = await redis().set(key, owner, "PX", 30_000, "NX");
  } catch (error) {
    console.error("Session lock unavailable:", error instanceof Error ? error.message : error);
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "ระบบไม่พร้อมใช้งานชั่วคราว ลองใหม่อีกครั้ง");
  }
  if (!acquired) throw new ApiError(409, "BUSY", "กำลังทำรายการก่อนหน้าอยู่ รอสักครู่แล้วลองใหม่");
  try {
    return await work();
  } finally {
    await redis().eval(RELEASE, 1, key, owner).catch(() => undefined);
  }
}
