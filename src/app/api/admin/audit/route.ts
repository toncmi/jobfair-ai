import { handle, json } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { listAudit } from "@/lib/admin/users";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireAdmin(request);
  const before = request.nextUrl.searchParams.get("before");
  const date = before ? new Date(before) : undefined;
  return json({ entries: await listAudit(date && !Number.isNaN(date.getTime()) ? date : undefined) });
});
