import { ApiError } from "./api";
import { redis } from "./redis";

const INCREMENT_WITH_EXPIRY = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count`;

/**
 * Fixed-window limit shared by every web process.
 * Fails closed: if Redis is down the request is refused, not left unlimited.
 */
export async function enforceRateLimit(key: string, limit: number, windowMs: number) {
  let count: number;
  try {
    count = (await redis().eval(INCREMENT_WITH_EXPIRY, 1, `rate:${key}`, windowMs)) as number;
  } catch (error) {
    console.error("Rate limiter unavailable:", error instanceof Error ? error.message : error);
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "ระบบไม่พร้อมใช้งานชั่วคราว ลองใหม่อีกครั้ง");
  }
  if (count > limit) {
    throw new ApiError(429, "RATE_LIMITED", "มีการใช้งานถี่เกินไป รอสักครู่แล้วลองใหม่");
  }
}
