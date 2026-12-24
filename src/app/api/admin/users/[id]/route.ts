import { handle, json, parseBody } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { requireId } from "@/lib/admin/content";
import { updateUser, userUpdateSchema } from "@/lib/admin/users";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdmin(request, "OWNER");
  const id = requireId((await params).id);
  const input = await parseBody(request, userUpdateSchema);
  return json(await updateUser(id, input, admin));
});
