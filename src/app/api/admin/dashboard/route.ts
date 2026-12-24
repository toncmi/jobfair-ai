import { handle, json } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { dashboard } from "@/lib/admin/dashboard";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireAdmin(request);
  const range = request.nextUrl.searchParams.get("range") === "all" ? "all" : "today";
  return json(await dashboard(range));
});
