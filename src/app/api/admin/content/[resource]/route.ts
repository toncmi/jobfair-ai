import { handle, json, parseBody } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import { createContent, listContent, resourceSchema, type ResourceName } from "@/lib/admin/content";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ resource: string }> };

export const GET = handle(async (request, { params }: Context) => {
  await requireAdmin(request);
  const { resource } = await params;
  resourceSchema(resource);
  return json({ items: await listContent(resource as ResourceName) });
});

export const POST = handle(async (request, { params }: Context) => {
  const admin = await requireAdmin(request, "OPERATOR");
  const { resource } = await params;
  const input = await parseBody(request, resourceSchema(resource));
  return json({ item: await createContent(resource as ResourceName, input, admin) }, 201);
});
