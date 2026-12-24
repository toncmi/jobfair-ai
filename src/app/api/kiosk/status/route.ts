import {redis} from "@/lib/redis";
import { handle, json } from "@/lib/api";
import { db } from "@/lib/db";
import { requireKiosk } from "@/lib/kiosk-auth";
import { getPrivacySettings, privacyQrSvg } from "@/lib/privacy-settings";

export const dynamic = "force-dynamic";

/** Polled by each kiosk. Also the source of "last seen" for the admin dashboard. */
export const GET = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  await db.kiosk.update({ where: { id: kiosk.id }, data: { lastSeenAt: new Date() } });
  const privacy = await getPrivacySettings();

  return json({
    code: kiosk.code,
    resetId: await redis().get("ops:reset:"+kiosk.code),
    enabled: kiosk.config.enabled,
    idleSeconds: kiosk.config.idleSeconds,
    warningSeconds: kiosk.config.warningSeconds,
    retentionHours: kiosk.config.retentionHours,
    // Shown on the consent screen: who controls the data, and a QR to the full notice.
    privacy: { controller: privacy.controller, contact: privacy.contact, qrSvg: await privacyQrSvg() },
  });
});
