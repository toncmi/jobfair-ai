import { handle, json } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => json({ admin: await requireAdmin(request) }));
