import { StationsView } from "@/components/admin/StationsView";
import { currentAdmin } from "@/lib/admin/current";
import { hasRole } from "@/lib/admin/auth";

export default async function StationsPage() {
  const admin = await currentAdmin();
  return <StationsView canEdit={hasRole(admin.role, "OPERATOR")} />;
}
