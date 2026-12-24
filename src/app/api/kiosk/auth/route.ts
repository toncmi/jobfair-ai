import { z } from "zod";
import { ApiError, clientIp, handle, json, parseBody } from "@/lib/api";
import { db } from "@/lib/db";
import { hashKioskKey, setKioskCookie } from "@/lib/kiosk-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

const body = z.object({
  code: z.string().min(1).max(32),
  key: z.string().min(1).max(128),
});

/** Exchanges a kiosk's launch key for its login cookie. */
export const POST = handle(async (request) => {
  await enforceRateLimit(`kiosk-auth:${clientIp(request)}`, 10, 60_000);
  const { code, key } = await parseBody(request, body);

  // The stored hash is looked up directly, so timing reveals nothing about the key.
  const kiosk = await db.kiosk.findUnique({ where: { keyHash: hashKioskKey(key) } });
  if (!kiosk?.keyHash || kiosk.code !== code) {
    throw new ApiError(401, "KIOSK_UNAUTHORIZED", "รหัสเครื่องไม่ถูกต้อง");
  }

  const response = json({ ok: true });
  setKioskCookie(response, { id: kiosk.id, code: kiosk.code, keyHash: kiosk.keyHash });
  return response;
});
