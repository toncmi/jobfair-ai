import { z } from "zod";
import { ApiError, handle, json } from "@/lib/api";
import { getJobForKiosk } from "@/lib/ai-jobs";
import { requireKiosk } from "@/lib/kiosk-auth";

export const dynamic = "force-dynamic";

export const GET = handle(
  async (request, { params }: { params: Promise<{ id: string }> }) => {
    const kiosk = await requireKiosk(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new ApiError(404, "JOB_NOT_FOUND", "ไม่พบงานนี้");
    return json(await getJobForKiosk(id, kiosk));
  },
);
