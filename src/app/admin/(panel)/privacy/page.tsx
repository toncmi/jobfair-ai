import { PrivacyView } from "@/components/admin/PrivacyView";
import { currentAdmin } from "@/lib/admin/current";

export default async function PrivacySettingsPage() {
  await currentAdmin("OWNER");
  return <PrivacyView />;
}
