import { z } from "zod";
import { ApiError, clientIp, handle, json, parseBody } from "@/lib/api";
import { assertSameOrigin, audit, checkCredentials, hasRole, limitLoginAttempts } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { setKioskCookie } from "@/lib/kiosk-auth";

export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().trim().min(3).max(120),
  password: z.string().min(1).max(200),
});

/**
 * Opens the stations in this browser with an Admin account, instead of a launch
 * link. One sign-in opens every station that is switched on, so a tester can move
 * between the four pages. Viewers can look at Admin but cannot run the stations,
 * because a station spends AI credit.
 */
export const POST = handle(async (request) => {
  assertSameOrigin(request);
  const ip = clientIp(request);
  await limitLoginAttempts(ip);
  const { email, password } = await parseBody(request, schema);
  const user = await checkCredentials(email, password, ip);
  if (!hasRole(user.role, "OPERATOR")) {
    throw new ApiError(403, "FORBIDDEN", "บัญชีนี้ดูข้อมูลได้อย่างเดียว เปิดสถานีไม่ได้");
  }

  // A station whose key was revoked in Admin stays closed.
  const kiosks = await db.kiosk.findMany({ where: { keyHash: { not: null } } });
  if (kiosks.length === 0) throw new ApiError(409, "NO_KIOSKS", "ยังไม่มีสถานีที่เปิดใช้");

  const response = json({ ok: true, stations: kiosks.map((kiosk) => kiosk.code) });
  for (const kiosk of kiosks) {
    setKioskCookie(response, { id: kiosk.id, code: kiosk.code, keyHash: kiosk.keyHash! });
  }
  await audit(user.id, "kiosk.login", "kiosk", null, { ip, stations: kiosks.map((kiosk) => kiosk.code) });
  return response;
});
