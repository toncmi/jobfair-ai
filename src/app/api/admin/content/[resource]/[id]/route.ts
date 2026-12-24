import { handle, json, parseBody } from "@/lib/api";
import { requireAdmin } from "@/lib/admin/auth";
import {
  deleteContent,
  requireId,
  resourceSchema,
  updateContent,
  type ResourceName,
} from "@/lib/admin/content";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ resource: string; id: string }> };

export const PUT = handle(async (request, { params }: Context) => {
  const admin = await requireAdmin(request, "OPERATOR");
  const { resource, id: raw } = await params;
  const id = requireId(raw);
  const input = await parseBody(request, resourceSchema(resource));
  return json({ item: await updateContent(resource as ResourceName, id, input, admin) });
});

export const DELETE = handle(async (request, { params }: Context) => {
  const admin = await requireAdmin(request, "OPERATOR");
  const { resource, id: raw } = await params;
  const id = requireId(raw);
  resourceSchema(resource);
  await deleteContent(resource as ResourceName, id, admin);
  return json({ ok: true });
});
