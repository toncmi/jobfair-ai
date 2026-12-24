import type { ReactNode } from "react";
import { AdminBar } from "@/components/admin/AdminBar";
import { currentAdmin } from "@/lib/admin/current";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const admin = await currentAdmin();
  return (
    <>
      <AdminBar name={admin.name || admin.email} role={admin.role} />
      {children}
    </>
  );
}
