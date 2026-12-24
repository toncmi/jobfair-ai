import { handle, json, parseBody } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { stationUpdateSchema, updateStation } from "@/lib/admin/stations";

export const dynamic = "force-dynamic";

export const PUT = handle(async (request, { params }: { params: Promise<{ code: string }> }) => {
  const admin = await requireAdmin(request, "OPERATOR");
  const { code } = await params;
  const input = await parseBody(request, stationUpdateSchema);
  return json({ station: await updateStation(code, input, admin) });
});
