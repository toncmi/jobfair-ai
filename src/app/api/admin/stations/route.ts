import { handle, json } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { listStations } from "@/lib/admin/stations";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireAdmin(request);
  return json({ stations: await listStations() });
});
