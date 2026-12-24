import { ContentView } from "@/components/admin/ContentView";
import { hasRole } from "@/lib/admin/auth";
import { currentAdmin } from "@/lib/admin/current";

export default async function ContentPage() {
  const admin = await currentAdmin();
  return <ContentView canEdit={hasRole(admin.role, "OPERATOR")} />;
}
