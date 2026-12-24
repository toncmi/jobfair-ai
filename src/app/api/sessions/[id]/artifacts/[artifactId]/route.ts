import { z } from "zod";
import { ApiError, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { requireKiosk } from "@/lib/kiosk-auth";
import { requireLiveSession } from "@/lib/sessions";
import { readStoredFile } from "@/lib/storage";

/** Preview on the kiosk screen. Works only while the owning session is open. */
export const GET = handle(
  async (
    request,
    { params }: { params: Promise<{ id: string; artifactId: string }> },
  ) => {
    const kiosk = await requireKiosk(request);
    const { id, artifactId } = await params;
    await requireLiveSession(id, kiosk);

    const notFound = new ApiError(404, "ARTIFACT_NOT_FOUND", "ไม่พบไฟล์นี้");
    if (!z.uuid().safeParse(artifactId).success) throw notFound;
    const artifact = await db.artifact.findFirst({
      where: { id: artifactId, sessionId: id, deletedAt: null },
    });
    if (!artifact) throw notFound;

    return new Response(new Uint8Array(await readStoredFile(artifact.storagePath)), {
      headers: { "Content-Type": artifact.mimeType, "Cache-Control": "no-store" },
    });
  },
);
