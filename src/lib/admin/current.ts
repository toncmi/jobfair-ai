import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AdminRole } from "../../generated/prisma/client";
import { ADMIN_COOKIE, adminForToken, hasRole } from "./auth";

/** For admin pages: the signed-in admin, or a redirect to sign-in or to the overview. */
export async function currentAdmin(needed: AdminRole = "VIEWER") {
  const admin = await adminForToken((await cookies()).get(ADMIN_COOKIE)?.value);
  if (!admin) redirect("/admin/login");
  if (!hasRole(admin.role, needed)) redirect("/admin");
  return admin;
}
