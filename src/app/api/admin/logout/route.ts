import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { ADMIN_COOKIE, adminForToken, audit, clearAdminCookie, logout } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const token = request.cookies.get(ADMIN_COOKIE)?.value;
  const admin = await adminForToken(token);
  await logout(token);
  if (admin) await audit(admin.id, "admin.logout", "admin_user", admin.id);
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  clearAdminCookie(response);
  return response;
});
