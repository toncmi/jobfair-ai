import { handle, json, parseBody } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { getPrivacySettings, privacySettingsSchema, privacyUrl, savePrivacySettings } from "@/lib/privacy-settings";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireAdmin(request);
  return json({ settings: await getPrivacySettings(), url: privacyUrl() });
});

export const PUT = handle(async (request) => {
  const admin = await requireAdmin(request, "OWNER");
  const input = await parseBody(request, privacySettingsSchema);
  return json({ settings: await savePrivacySettings(input, admin), url: privacyUrl() });
});
