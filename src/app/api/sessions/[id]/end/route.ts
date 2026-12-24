import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { endSession } from "@/lib/sessions";

const body = z.object({
  reason: z.enum(["COMPLETED", "CANCELLED", "TIMEOUT"]),
});

export const POST = handle(
  async (request, { params }: { params: Promise<{ id: string }> }) => {
    const kiosk = await requireKiosk(request);
    const { id } = await params;
    const { reason } = await parseBody(request, body);
    await endSession(id, kiosk, reason);
    return json({ ok: true });
  },
);
