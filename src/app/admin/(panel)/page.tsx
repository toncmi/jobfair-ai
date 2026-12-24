import { DashboardView } from "@/components/admin/DashboardView";
import { getPrivacySettings } from "@/lib/privacy-settings";

export default async function AdminHome() {
  const privacy = await getPrivacySettings();
  return <DashboardView privacyMissing={!privacy.controller || !privacy.contact} />;
}
