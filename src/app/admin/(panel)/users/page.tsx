import { UsersView } from "@/components/admin/UsersView";
import { currentAdmin } from "@/lib/admin/current";

export default async function UsersPage() {
  const admin = await currentAdmin("OWNER");
  return <UsersView selfId={admin.id} />;
}
