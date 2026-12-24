import { handle, json, parseBody } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { createUser, listUsers, userCreateSchema } from "@/lib/admin/users";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireAdmin(request, "OWNER");
  return json({ users: await listUsers() });
});

export const POST = handle(async (request) => {
  const admin = await requireAdmin(request, "OWNER");
  const input = await parseBody(request, userCreateSchema);
  return json(await createUser(input, admin), 201);
});
