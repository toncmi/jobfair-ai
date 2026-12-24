import QRCode from "qrcode";
import { z } from "zod";
import { audit, type Admin } from "./admin/auth";
import { MODELS_BY_ACTIVITY } from "./admin/labels";
import { resolveModels } from "./ai";
import { ACTIVITIES, type ActivityCode } from "./activities";
import { db } from "./db";
import { env } from "./env";
import { providerName, STATION_DATA, type StationPrivacy } from "./privacy";

const KEYS = { controller: "privacy.controller", contact: "privacy.contact", dpo: "privacy.dpo" } as const;

export const privacySettingsSchema = z.object({
  controller: z.string().trim().max(160),
  contact: z.string().trim().max(200),
  dpo: z.string().trim().max(160),
});
export type PrivacySettings = z.infer<typeof privacySettingsSchema>;

export async function getPrivacySettings(): Promise<PrivacySettings> {
  const rows = await db.siteSetting.findMany({ where: { key: { in: Object.values(KEYS) } } });
  const value = (key: string) => rows.find((row) => row.key === key)?.value ?? "";
  return { controller: value(KEYS.controller), contact: value(KEYS.contact), dpo: value(KEYS.dpo) };
}

export async function savePrivacySettings(input: PrivacySettings, admin: Admin) {
  const before = await getPrivacySettings();
  await db.$transaction(
    (Object.keys(KEYS) as (keyof typeof KEYS)[]).map((name) =>
      db.siteSetting.upsert({
        where: { key: KEYS[name] },
        create: { key: KEYS[name], value: input[name] },
        update: { value: input[name] },
      }),
    ),
  );
  await audit(admin.id, "privacy.update", "site_setting", "privacy", { before, after: input });
  return getPrivacySettings();
}

export function privacyUrl() {
  return `${env().PUBLIC_BASE_URL}/privacy`;
}

let qrCache: { url: string; svg: string } | undefined;

/** The QR on the kiosk consent screen, opening the full notice on the visitor's phone. */
export async function privacyQrSvg() {
  const url = privacyUrl();
  if (qrCache?.url !== url) {
    qrCache = { url, svg: await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1 }) };
  }
  return qrCache.svg;
}

/** Each station's data, with the companies its current model settings send to. */
export async function stationPrivacy(): Promise<StationPrivacy[]> {
  const kiosks = await db.kiosk.findMany({ include: { config: true } });
  return (Object.keys(ACTIVITIES) as ActivityCode[]).map((code) => {
    const activity = ACTIVITIES[code];
    const kiosk = kiosks.find((item) => item.code === code);
    const models = resolveModels(kiosk?.config?.modelConfig) as Record<string, string>;
    const used = MODELS_BY_ACTIVITY[activity.dbActivity] ?? [];
    const providers = [...new Set(used.map((key) => providerName(models[key] ?? "")).filter(Boolean))];
    return {
      code,
      name: `สถานี ${activity.stationNumber} ${activity.stationName}`,
      ...STATION_DATA[code],
      providers,
      retentionHours: kiosk?.config?.retentionHours ?? 24,
    };
  });
}
